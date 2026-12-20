// pinplan: for a contract you integrate (or call), the Pinlock pins to set,
// and what those pins will NOT cover.
//
//   Wasm dependency        -> Code(wasm_hash)
//   Stellar Asset Contract -> Sac(admin, admin_executable)
//   account / missing      -> not pinnable (Pinlock refuses these at pin time)
//
// Dependencies are the contract addresses found in the integrating contract's
// instance storage. Pinlock's own `pin(dep)` reads the live state on-chain;
// this plan shows the values ahead of time, so governance can compare them
// with `get_pin` afterwards or pass them to `queue_repin(dep, expected)`.

import { StrKey } from '@stellar/stellar-sdk';
import type { CallResult, ChainReader } from './reader.ts';
import { resolve, type Resolution } from './resolve.ts';
import { roles, type RoleWatch } from './roles.ts';

export type AdminExec = { kind: 'wasm'; hash: string } | { kind: 'account' } | { kind: 'missing' };

export type PinValue = { pin: 'Code'; hash: string } | { pin: 'Sac'; admin: string; adminExec: AdminExec };

/** The pin the input contract has stored for a dependency (from its `get_pin`), compared with the live value. */
export type StoredPin =
  | { found: false }
  | { found: true; value: PinValue; active: boolean; queued: boolean; matches: boolean };

/** The input contract's own `check(dep)` result, simulated (read-only). */
export type CheckResult = { ok: true } | { ok: false; code: number | null; name: string | null; error: string };

export type PlannedPin = (
  | { dep: string; pin: 'Code'; hash: string }
  | { dep: string; pin: 'Sac'; asset: string | null; admin: string; adminExec: AdminExec }
) & { stored?: StoredPin; check?: CheckResult };

/** Pinlock error codes (contracts/pinlock/src/lib.rs). */
export const PINLOCK_ERRORS: Record<number, string> = {
  7001: 'NotInitialized', 7002: 'AlreadyInitialized', 7003: 'NotPinned', 7004: 'AlreadyPinned',
  7005: 'Missing', 7006: 'NotAContract', 7007: 'CodeChanged', 7008: 'AdminChanged',
  7009: 'AdminCodeChanged', 7010: 'RepinPending', 7011: 'NoRepinQueued', 7012: 'PreviouslyPinned', 7013: 'TooManyPins',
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
}

/** Every C…/G… address anywhere in a JSON value. */
export function addressesIn(v: unknown, out = new Set<string>()): Set<string> {
  if (typeof v === 'string') {
    if (StrKey.isValidContract(v) || StrKey.isValidEd25519PublicKey(v)) out.add(v);
  } else if (Array.isArray(v)) v.forEach((x) => addressesIn(x, out));
  else if (v && typeof v === 'object') Object.values(v).forEach((x) => addressesIn(x, out));
  return out;
}

export interface PinPlanOptions {
  /** Max dependencies to plan. Default 8. */
  maxDeps?: number;
}

export async function pinplan(input: string, reader: ChainReader, opts: PinPlanOptions = {}): Promise<PinPlan> {
  const maxDeps = opts.maxDeps ?? 8;
  const plan: PinPlan = { input, network: reader.net, ledger: 0, pins: [], notPinnable: [], notCovered: [], notes: [] };

  // Which addresses to plan for: the dependencies of a Wasm contract, or the
  // contract itself when it is a SAC (the "I call this token" case).
  let deps: string[];
  const self = StrKey.isValidContract(input) ? await reader.instance(input) : null;
  if (StrKey.isValidContract(input) && self?.executable.kind === 'wasm') {
    const found = new Set<string>();
    for (const e of self.storage) { addressesIn(e.key, found); addressesIn(e.val, found); }
    found.delete(input);
    deps = [...found].filter((a) => a.startsWith('C'));
    for (const a of found) if (a.startsWith('G')) plan.notPinnable.push({ address: a, reason: 'account (role holder or recipient, not a callable dependency)' });
    if (deps.length > maxDeps) { plan.notes.push(`${deps.length} contract addresses in storage; planned the first ${maxDeps}.`); deps = deps.slice(0, maxDeps); }
    plan.notes.push('Dependencies = contract addresses in instance storage. Check that this matches the contracts you actually call.');
  } else {
    // An asset alias, CODE:ISSUER or a SAC id: plan the SAC pin for it.
    const r = await resolve(input, reader, { maxDepth: 0 });
    if (!r.sac?.deployed) { plan.notes.push('No deployed contract to pin.'); plan.ledger = reader.ledger(); return plan; }
    deps = [r.sac.address];
  }

  for (const dep of deps) {
    const inst = await reader.instance(dep);
    if (!inst) { plan.notPinnable.push({ address: dep, reason: 'missing (no contract instance)' }); continue; }
    if (inst.executable.kind === 'wasm') {
      plan.pins.push({ dep, pin: 'Code', hash: inst.executable.hash });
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
    plan.pins.push({ dep, pin: 'Sac', asset: meta?.name ?? null, admin, adminExec });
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
      for (const p of plan.pins) {
        const g = await reader.call(input, 'get_pin', [{ t: 'address', v: p.dep }]);
        const v = g.ok ? g.value as { current?: unknown; next?: unknown; status?: unknown } | null : null;
        const cur = v ? pinStateFrom(v.current) : null;
        p.stored = cur && v
          ? { found: true, value: cur, active: Array.isArray(v.status) && v.status[0] === 'Active',
              queued: Array.isArray(v.next) && v.next[0] === 'Queued', matches: samePin(cur, p) }
          : { found: false };
        if (names.has('check')) p.check = checkFrom(await reader.call(input, 'check', [{ t: 'address', v: p.dep }]));
      }
    }
  }
  plan.ledger = reader.ledger();
  return plan;
}
