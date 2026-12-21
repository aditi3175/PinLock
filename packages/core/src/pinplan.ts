// pinplan: for a contract you integrate (or call), the Pinlock pins to set,
// and what those pins will NOT cover.
//
//   Wasm dependency        -> Code(wasm_hash)
//   Stellar Asset Contract -> Sac(admin, admin_executable)
//   account / missing      -> not pinnable (Pinlock refuses these at pin time)
//
// Dependencies are found by following contract addresses through instance
// storage (deptree.ts): direct ones (stored by the input) and indirect ones
// (stored by a dependency, up to 4 levels). Pinlock's own `pin(dep)` reads the live state on-chain;
// this plan shows the values ahead of time, so governance can compare them
// with `get_pin` afterwards or pass them to `queue_repin(dep, expected)`.

import { StrKey } from '@stellar/stellar-sdk';
import type { CallResult, ChainReader } from './reader.ts';
import { deptree, type DepTree, type DepTreeOptions } from './deptree.ts';
import { resolve, type Resolution } from './resolve.ts';
import { roles, type RoleWatch } from './roles.ts';

export type AdminExec = { kind: 'wasm'; hash: string } | { kind: 'account' } | { kind: 'missing' };

export type PinValue = { pin: 'Code'; hash: string } | { pin: 'Sac'; admin: string; adminExec: AdminExec };

/** The pin the input contract has stored for a dependency (from its `get_pin`), compared with the live value. */
export type StoredPin =
  | { found: false }
  | {
      found: true; value: PinValue; active: boolean; queued: boolean; matches: boolean;
      /** 'active', 'unpinned' or 'retired' (absent in snapshots from before retire existed). */
      status?: 'active' | 'unpinned' | 'retired';
      /** The queued change, if any: a re-pin (with its value) or a retire, due at `eta` (ledger timestamp, seconds). */
      next?: { kind: 'repin'; eta: number; value: PinValue | null } | { kind: 'retire'; eta: number } | null;
      /** What a guarded call does on a mismatch: refuse ('enforce'), report and let it through ('warn'), or enforce until a queued switch to warn at `eta`. Absent for libraries from before warn mode existed (which always enforce). */
      mode?: { kind: 'enforce' } | { kind: 'warn' } | { kind: 'warn-queued'; eta: number };
    };

/** The input contract's Pinlock configuration (fixed at init). */
export interface PinlockConfig {
  governance: string;
  /** Re-pin / retire notice period, seconds. */
  delay: number;
  /** How it was read: the contract's own `config()` or its Pinlock storage entry. */
  source: 'config' | 'storage';
}

/** The input contract's own `check(dep)` result, simulated (read-only). */
export type CheckResult = { ok: true } | { ok: false; code: number | null; name: string | null; error: string };

export type PlannedPin = (
  | { dep: string; pin: 'Code'; hash: string }
  | { dep: string; pin: 'Sac'; asset: string | null; admin: string; adminExec: AdminExec }
) & {
  /** direct: the input stores its address. indirect: a dependency does (A -> B -> C). */
  via: 'direct' | 'indirect';
  depth: number;
  /** Input … dep. */
  path: string[];
  stored?: StoredPin;
  check?: CheckResult;
};

/** Pinlock error codes (contracts/pinlock/src/lib.rs). */
export const PINLOCK_ERRORS: Record<number, string> = {
  7001: 'NotInitialized', 7002: 'AlreadyInitialized', 7003: 'NotPinned', 7004: 'AlreadyPinned',
  7005: 'Missing', 7006: 'NotAContract', 7007: 'CodeChanged', 7008: 'AdminChanged',
  7009: 'AdminCodeChanged', 7010: 'RepinPending', 7011: 'NoRepinQueued', 7012: 'PreviouslyPinned', 7013: 'TooManyPins',
  7014: 'RetirePending', 7015: 'NoRetireQueued', 7016: 'DelayTooShort',
  7017: 'NotThatVersion', 7018: 'NotPublished', 7019: 'NotNamed',
};

/** Decode a `PinState` as returned by simulation: ["Code", hex] or ["Sac", admin, ["Wasm", hex] | ["Account"] | ...]. */
export function pinStateFrom(v: unknown): PinValue | null {
  if (!Array.isArray(v)) return null;
  if (v[0] === 'Code' && typeof v[1] === 'string') return { pin: 'Code', hash: v[1] };
  if (v[0] === 'Sac' && typeof v[1] === 'string') {
    const e = v[2];
    const adminExec: AdminExec = Array.isArray(e) && e[0] === 'Wasm' && typeof e[1] === 'string' ? { kind: 'wasm', hash: e[1] }
      : Array.isArray(e) && e[0] === 'Account' ? { kind: 'account' } : { kind: 'missing' };
    return { pin: 'Sac', admin: v[1], adminExec };
  }
  return null;
}

export function samePin(a: PinValue, b: PinValue): boolean {
  if (a.pin === 'Code' || b.pin === 'Code') return a.pin === 'Code' && b.pin === 'Code' && a.hash === b.hash;
  return a.admin === b.admin && a.adminExec.kind === b.adminExec.kind
    && (a.adminExec.kind !== 'wasm' || (b.adminExec.kind === 'wasm' && a.adminExec.hash === b.adminExec.hash));
}

function checkFrom(r: CallResult): CheckResult {
  if (r.ok) return { ok: true };
  const m = /#(\d+)/.exec(r.error);
  const code = m ? Number(m[1]) : null;
  return { ok: false, code, name: code ? PINLOCK_ERRORS[code] ?? null : null, error: r.error };
}

export interface PinPlan {
  input: string;
  network: string;
  ledger: number;
  pins: PlannedPin[];
  notPinnable: { address: string; reason: string }[];
  /** Roles inside pinned dependencies (or their admins) that the pins can't see. */
  notCovered: RoleWatch[];
  notes: string[];
  /** True when the input contract exposes Pinlock's `get_pin` (stored pins were read). */
  storedPins?: boolean;
  /** The input contract's Pinlock governance and delay, when it uses Pinlock. */
  config?: PinlockConfig | null;
  /** The dependency tree the pins came from (contract inputs only). */
  tree?: DepTree;
  /**
   * In the contract's pinned set but not reached through storage any more
   * (for example the old child after a re-point). require_pinned still checks
   * them. Read from `pinned()` or Pinlock's PinlockSet entry; absent when the
   * set couldn't be read.
   */
  unreached?: UnreachedPin[];
}

/** A pin in the pinned set that the dependency tree no longer reaches. */
export interface UnreachedPin {
  dep: string;
  /** Its stored pin (get_pin), if readable. */
  value: PinValue | null;
  status?: 'active' | 'unpinned' | 'retired';
  /** The contract's own check(dep), if it has one. */
  check?: CheckResult;
}

/** Every C…/G… address anywhere in a JSON value. */
export function addressesIn(v: unknown, out = new Set<string>()): Set<string> {
  if (typeof v === 'string') {
    if (StrKey.isValidContract(v) || StrKey.isValidEd25519PublicKey(v)) out.add(v);
  } else if (Array.isArray(v)) v.forEach((x) => addressesIn(x, out));
  else if (v && typeof v === 'object') Object.values(v).forEach((x) => addressesIn(x, out));
  return out;
}

export type PinPlanOptions = DepTreeOptions;

/** Decode a stored `Pin` (from get_pin) into a StoredPin. */
export function storedFrom(cur: PinValue, v: { next?: unknown; status?: unknown; mode?: unknown }, live: PinValue): StoredPin {
  const st = Array.isArray(v.status) ? v.status[0] : null;
  const status = st === 'Active' ? 'active' : st === 'Unpinned' ? 'unpinned' : st === 'Retired' ? 'retired' : undefined;
  const n = Array.isArray(v.next) ? v.next : null;
  let next: Extract<StoredPin, { found: true }>['next'] = null;
  if (n?.[0] === 'Queued' && n[1] && typeof n[1] === 'object') {
    const q = n[1] as { state?: unknown; eta?: unknown };
    next = { kind: 'repin', eta: Number(q.eta), value: pinStateFrom(q.state) };
  } else if (n?.[0] === 'Retire') next = { kind: 'retire', eta: Number(n[1]) };
  const m = Array.isArray(v.mode) ? v.mode : null;
  const mode: Extract<StoredPin, { found: true }>['mode'] = m?.[0] === 'Enforce' ? { kind: 'enforce' } : m?.[0] === 'Warn' ? { kind: 'warn' }
    : m?.[0] === 'EnforceUntil' ? { kind: 'warn-queued', eta: Number(m[1]) } : undefined;
  return { found: true, value: cur, active: status === 'active', queued: next?.kind === 'repin', matches: samePin(cur, live), status, next, ...(mode ? { mode } : {}) };
}

/** Governance and delay: from the contract's `config()` if it has one, else Pinlock's own storage entry. */
async function readConfig(input: string, names: Set<string>, reader: ChainReader): Promise<PinlockConfig | null> {
  const from = (v: unknown, source: PinlockConfig['source']): PinlockConfig | null => {
    const c = v as { governance?: unknown; delay?: unknown } | null;
    return c && typeof c.governance === 'string' && c.delay !== undefined
      ? { governance: c.governance, delay: Number(c.delay), source } : null;
  };
  if (names.has('config')) {
    const r = await reader.call(input, 'config');
    if (r.ok && from(r.value, 'config')) return from(r.value, 'config');
  }
  if (!reader.persistent) return null;
  try { return from(await reader.persistent(input, [{ t: 'symbol', v: 'PinlockCfg' }]), 'storage'); }
  catch { return null; }
}

const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

/** The contract's pinned set: its `pinned()` if it has one, else Pinlock's PinlockSet entry; null if neither reads. */
async function readPinnedSet(input: string, names: Set<string>, reader: ChainReader): Promise<string[] | null> {
  const ok = (v: unknown) => (Array.isArray(v) && v.every((a) => typeof a === 'string') ? v as string[] : null);
  if (names.has('pinned')) {
    const r = await reader.call(input, 'pinned');
    if (r.ok && ok(r.value)) return ok(r.value);
  }
  if (!reader.persistent) return null;
  try { return ok(await reader.persistent(input, [{ t: 'symbol', v: 'PinlockSet' }])); }
  catch { return null; }
}

export async function pinplan(input: string, reader: ChainReader, opts: PinPlanOptions = {}): Promise<PinPlan> {
  const plan: PinPlan = { input, network: reader.net, ledger: 0, pins: [], notPinnable: [], notCovered: [], notes: [] };

  // Which addresses to plan for: the dependencies of a Wasm contract, or the
  // contract itself when it is a SAC (the "I call this token" case).
  type Dep = { address: string; depth: number; path: string[]; error?: string };
  let deps: Dep[];
  const self = StrKey.isValidContract(input) ? await reader.instance(input) : null;
  if (StrKey.isValidContract(input) && self?.executable.kind === 'wasm') {
    const tree = await deptree(input, reader, opts);
    plan.tree = tree;
    for (const a of tree.nodes[0].accounts) plan.notPinnable.push({ address: a, reason: 'account (role holder or recipient, not a callable dependency)' });
    deps = tree.nodes.slice(1);
    const indirect = deps.filter((d) => d.depth > 1).length;
    plan.notes.push('Dependencies = contract addresses in instance storage, followed through each dependency\'s own storage'
      + ` (up to ${tree.maxDepth} levels). Check that this matches the contracts you actually call.`);
    if (indirect) {
      plan.notes.push(`${indirect} indirect pin(s): contracts your dependencies call. An upgrade there changes your calls even when the`
        + ' dependency you call is unchanged. Pin them too and guard with require_pinned (or require_all).');
    }
    plan.notes.push('Not found: dependencies passed as call arguments, computed at runtime, or kept outside instance storage.'
      + ' An address in storage may also never be called; pinning it then only adds cost.');
    for (const n of tree.nodes) {
      if (n.setters?.length) {
        plan.notes.push(`${short(n.address)} has ${n.setters.join(', ')}: it may switch to a different contract without a code change.`
          + ' On-chain pins don\'t see that; the baseline check (--baseline, or the Pinlock check Action) catches it when it runs.');
      }
    }
    const cycles = tree.revisits.filter((r) => r.cycle);
    if (cycles.length) plan.notes.push(`Cycle(s) in storage references: ${cycles.map((c) => `${short(c.from)} -> ${short(c.to)}`).join(', ')}. Each contract is listed once.`);
    if (tree.depthLimited.length) plan.notes.push(`Stopped at depth ${tree.maxDepth}: ${tree.depthLimited.map(short).join(', ')} store(s) more contract addresses that were not followed.`);
    if (tree.skipped) plan.notes.push(`Stopped at ${tree.maxNodes} contracts: ${tree.skipped} more address(es) were not read.`);
  } else {
    // An asset alias, CODE:ISSUER or a SAC id: plan the SAC pin for it.
    const r = await resolve(input, reader, { maxDepth: 0 });
    if (!r.sac?.deployed) { plan.notes.push('No deployed contract to pin.'); plan.ledger = reader.ledger(); return plan; }
    deps = [{ address: r.sac.address, depth: 1, path: [r.sac.address] }];
  }

  for (const { address: dep, depth, path, error } of deps) {
    const at = { via: depth > 1 ? 'indirect' as const : 'direct' as const, depth, path };
    if (error) { plan.notPinnable.push({ address: dep, reason: `could not be read: ${error}` }); continue; }
    const inst = await reader.instance(dep);
    if (!inst) { plan.notPinnable.push({ address: dep, reason: 'missing (no contract instance)' }); continue; }
    if (inst.executable.kind === 'wasm') {
      plan.pins.push({ dep, pin: 'Code', hash: inst.executable.hash, ...at });
      const r = await resolve(dep, reader, { maxDepth: 0 });
      plan.notCovered.push(...roles(r).filter((x) => x.at === dep));
      continue;
    }
    // SAC: pin the admin address and the admin's executable.
    const meta = inst.storage.find((e) => e.key === 'METADATA')?.val as { name?: string } | undefined;
    const admin = inst.storage.find((e) => Array.isArray(e.key) && e.key[0] === 'Admin')?.val;
    if (typeof admin !== 'string') { plan.notPinnable.push({ address: dep, reason: 'asset contract without an admin (e.g. native XLM): nothing can change it' }); continue; }
    let adminExec: AdminExec;
    if (admin.startsWith('G')) adminExec = (await reader.account(admin)) ? { kind: 'account' } : { kind: 'missing' };
    else {
      const ai = await reader.instance(admin);
      adminExec = ai?.executable.kind === 'wasm' ? { kind: 'wasm', hash: ai.executable.hash } : { kind: 'missing' };
    }
    plan.pins.push({ dep, pin: 'Sac', asset: meta?.name ?? null, admin, adminExec, ...at });
    if (adminExec.kind === 'account') {
      plan.notes.push(`${dep.slice(0, 4)}…: the SAC admin is an account. The pin catches a new admin, but not a change of that account's signers.`);
    }
    const r: Resolution = await resolve(dep, reader, { maxDepth: 1 });
    plan.notCovered.push(...roles(r));
  }
  // If the input contract uses Pinlock and exposes get_pin / check, read its
  // stored pins and compare them with the live values planned above.
  if (self?.executable.kind === 'wasm') {
    let names = new Set<string>();
    try { names = new Set((await reader.spec(self.executable.hash)).map((f) => f.name)); }
    catch { plan.notes.push("Couldn't read the contract's interface, so stored pins (get_pin) were not checked."); }
    if (names.has('get_pin')) {
      plan.storedPins = true;
      plan.config = await readConfig(input, names, reader);
      for (const p of plan.pins) {
        const g = await reader.call(input, 'get_pin', [{ t: 'address', v: p.dep }]);
        const v = g.ok ? g.value as { current?: unknown; next?: unknown; status?: unknown; mode?: unknown } | null : null;
        const cur = v ? pinStateFrom(v.current) : null;
        p.stored = cur && v ? storedFrom(cur, v, p) : { found: false };
        if (names.has('check')) p.check = checkFrom(await reader.call(input, 'check', [{ t: 'address', v: p.dep }]));
      }
      const set = await readPinnedSet(input, names, reader);
      if (set) {
        const reached = new Set(plan.pins.map((x) => x.dep));
        plan.unreached = [];
        for (const dep of set.filter((a) => !reached.has(a) && a !== input)) {
          const g = await reader.call(input, 'get_pin', [{ t: 'address', v: dep }]);
          const v = g.ok ? g.value as { current?: unknown; status?: unknown } | null : null;
          const st = Array.isArray(v?.status) ? v!.status[0] : v?.status;
          const u: UnreachedPin = { dep, value: v ? pinStateFrom(v.current) : null };
          if (st === 'Active' || st === 'Unpinned' || st === 'Retired') u.status = st.toLowerCase() as UnreachedPin['status'];
          if (names.has('check')) u.check = checkFrom(await reader.call(input, 'check', [{ t: 'address', v: dep }]));
          plan.unreached.push(u);
        }
      }
    }
  }
  plan.ledger = reader.ledger();
  return plan;
}
