// prove: confirm who can actually call each sensitive function, by simulation.
//
// For every contract resolve() inspected (and the SAC), pick the functions
// that move or freeze funds or change control, build placeholder arguments
// from the contract spec, and simulate with recording auth. A successful
// simulation plus the list of addresses whose signature it needs is the proof.
//
// Rules:
// - Simulation only. Nothing is signed or submitted.
// - A failed simulation is "not proven", never "safe".
// - A success with ZERO signers is not trusted on its own: placeholder
//   arguments (tiny amounts, empty lists) can make a function return before it
//   reaches require_auth. Such a function is re-simulated with realistic,
//   non-trivial arguments. Only if that also succeeds with zero signers is it
//   labelled "open" (anyone can call). Otherwise it is "unproven".
// - Arguments are placeholders chosen to be no-ops where possible (an upgrade
//   to the contract's own current hash, set_admin to the current admin,
//   amounts of 1 stroop). The proof is about who must sign, not the effect.

import { short } from './adapters.ts';
import type { CallArg, ChainReader, FnSpec } from './reader.ts';
import type { Resolution, RoleRow } from './resolve.ts';

export interface Attempt {
  args: string;
  /** 'placeholder' (default) or the 'realistic' re-check of a zero-signer success. */
  phase?: 'placeholder' | 'realistic';
  ok: boolean;
  signers: string[];
  error?: string;
}

/**
 * - needs-signers: a simulation succeeded and named who must sign (proven)
 * - open: zero signers with placeholder AND realistic args (proven: anyone can call)
 * - unproven-no-auth: zero signers on placeholders, but the realistic re-check
 *   failed, needed signers, or couldn't be built; check manually
 * - not-proven: every simulation failed
 * - skipped: arguments couldn't be built
 */
export type ProofStatus = 'needs-signers' | 'open' | 'unproven-no-auth' | 'not-proven' | 'skipped';

export const UNPROVEN_NO_AUTH = 'unproven: succeeded without auth on placeholder args, check manually';

export interface Proof {
  at: string;
  fn: string;
  /** Latest ledger the reader had seen when this proof finished. */
  ledger: number;
  status: ProofStatus;
  /** status is needs-signers or open. */
  proven: boolean;
  /** Union of signers over successful attempts (for display). */
  signers: string[];
  /**
   * Each successful simulation is one way to authorise the call: its signers
   * are all required (AND), and any one of the ways is enough (OR). Key counts
   * use the cheapest way, never the union.
   */
  alternatives: string[][];
  attempts: Attempt[];
  /** Why no attempt could be built, if so. */
  skipped?: string;
}

export interface ProveOptions {
  /** Max attempts per function (caller candidates x role candidates). Default 6. */
  maxAttempts?: number;
  /** Max functions per contract. Default 16. */
  maxFns?: number;
}

/** Functions worth proving: they move/freeze funds or change who controls what. */
const SENSITIVE = /^(upgrade|migrate|mint|swap_mint|burn|clawback|set_admin|transfer_admin.*|set_authorized|pause|unpause|blocklist|unblocklist|blacklist|unblacklist|freeze|unfreeze|grant_role|revoke_role|set_role_admin|transfer_ownership|begin_ownership_transfer|add_supply_controller|remove_supply_controller|update_limit_config|configure_minter|remove_minter|update_blocklister|update_pauser|update_minter_asset_controller|redistribute.*|set_.*operator|deposit_to_subaccount)$/;

/** Parameters that name who is acting (checked with require_auth + role check). */
/** Second tier, simulated after SENSITIVE while the per-contract cap allows:
 *  names that often hide powers (deny lists, rescue/sweep, setters, updaters). */
const SENSITIVE_MORE = /^(denylist|un_denylist|rescue.*|sweep.*|set_.*|update_.*)$/;
/** Names that look like a power, for the "not checked" split (not simulated ≠ harmless). */
const POWERISH = /(rescue|sweep|denylist|blocklist|blacklist|allowlist|whitelist|^set_|^update_|withdraw|transfer|mint|burn|pause|upgrade|admin|owner|role|freeze|clawback|authori[sz]|migrate|configure|^remove_|^add_|grant|revoke|redistribute|seize|recover|^link_|^unlink_|handle_)/;
const READONLY = /^(get_|is_|has_|__constructor$|paused$|balance|allowance|decimals$|name$|symbol$|version$)/;
/** Split not-simulated function names into ones that look like powers and the rest. */
export function splitNotChecked(names: string[]): { power: string[]; other: string[] } {
  const power = names.filter((n) => !READONLY.test(n) && POWERISH.test(n));
  return { power, other: names.filter((n) => !power.includes(n)) };
}

const ACTOR = /^_?(operator|caller|sender|invoker|signer|pauser|.*_manager)$/;

const SAC_PROOFS: { fn: string; args: (admin: string, sac: string) => CallArg[] }[] = [
  // set_admin(current admin): a no-op that still needs the admin's signature.
  { fn: 'set_admin', args: (admin) => [{ t: 'address', v: admin }] },
  // mint 1 stroop to the SAC's own address (contract balances need no trustline).
  { fn: 'mint', args: (_admin, sac) => [{ t: 'address', v: sac }, { t: 'i128', v: '1' }] },
];

function describeArgs(fn: FnSpec, args: CallArg[]): string {
  return args.map((a, i) => `${fn.inputs[i]?.name ?? i}=${a.t === 'address' ? short(String(a.v)) : a.t === 'bytes' ? `${String(a.v).slice(0, 8)}…` : String(a.v) || a.t}`).join(', ');
}

type Slot = CallArg[] | { unbuildable: string };

interface Ctx { holders: string[]; roles: string[]; wasmHash: string; neutral: string; admin: string | null }

/**
 * Realistic, non-trivial values for the zero-signer re-check: a real amount,
 * a real holder address, non-zero integers. Lists and optionals can't be made
 * non-trivial without knowing their element type, so they are unbuildable here
 * (and the function stays unproven).
 */
const REAL_AMOUNT = '10000000000'; // 1,000 units at 7 decimals
function realistic(p: { name: string; type: string }, ctx: Ctx): CallArg | { unbuildable: string } {
  const n = p.name.toLowerCase();
  const realHolder = ctx.holders.find((h) => h.startsWith('G')) ?? ctx.holders[0] ?? ctx.neutral;
  switch (p.type) {
    case 'scSpecTypeAddress':
      if (ACTOR.test(n)) return { t: 'address', v: ctx.holders[0] ?? ctx.neutral };
      if (/^new_admin$/.test(n) && ctx.admin) return { t: 'address', v: ctx.admin };
      return { t: 'address', v: realHolder };
    case 'scSpecTypeI128': return { t: 'i128', v: REAL_AMOUNT };
    case 'scSpecTypeU64': return { t: 'u64', v: '86400' };
    case 'scSpecTypeU32': return { t: 'u32', v: 100 };
    case 'scSpecTypeVec': return { unbuildable: `${p.name}: non-empty list of unknown type` };
    case 'scSpecTypeOption': return { unbuildable: `${p.name}: optional value of unknown type` };
    default: {
      const c = candidates(p, ctx);
      return Array.isArray(c) ? c[0] : c;
    }
  }
}

/** Candidate values for one parameter. */
function candidates(p: { name: string; type: string }, ctx: Ctx): Slot {
  const n = p.name.toLowerCase();
  switch (p.type) {
    case 'scSpecTypeAddress':
      if (ACTOR.test(n)) return (ctx.holders.length ? ctx.holders : [ctx.neutral]).map((v) => ({ t: 'address', v }));
      if (/^new_admin$/.test(n) && ctx.admin) return [{ t: 'address', v: ctx.admin }];
      return [{ t: 'address', v: ctx.neutral }];
    case 'scSpecTypeBytesN':
      return /hash/.test(n) ? [{ t: 'bytes', v: ctx.wasmHash }] : { unbuildable: `${p.name}: BytesN of unknown length` };
    case 'scSpecTypeSymbol':
      if (/role/.test(n)) return ctx.roles.length ? ctx.roles.map((v) => ({ t: 'symbol', v })) : { unbuildable: `${p.name}: no role names known` };
      return [{ t: 'symbol', v: 'pinlock' }];
    case 'scSpecTypeString': return [{ t: 'string', v: 'pinlock-probe' }];
    case 'scSpecTypeI128': return [{ t: 'i128', v: '1' }];
    case 'scSpecTypeU64': return [{ t: 'u64', v: '0' }];
    case 'scSpecTypeU32': return [{ t: 'u32', v: /ledger|expir/.test(n) ? 100 : 0 }];
    case 'scSpecTypeBool': return [{ t: 'bool', v: true }];
    case 'scSpecTypeOption': return [{ t: 'void', v: '' }];
    case 'scSpecTypeVec': return [{ t: 'vec', v: '' }];
    default: return { unbuildable: `${p.name}: ${p.type.replace('scSpecType', '')}` };
  }
}

/** Cartesian product, capped. */
function combos(slots: CallArg[][], cap: number): CallArg[][] {
  let acc: CallArg[][] = [[]];
  for (const s of slots) {
    const next: CallArg[][] = [];
    for (const a of acc) for (const v of s) { next.push([...a, v]); if (next.length >= cap) break; }
    acc = next.slice(0, cap);
  }
  return acc;
}

export async function prove(res: Resolution, reader: ChainReader, opts: ProveOptions = {}): Promise<Proof[]> {
  const maxAttempts = opts.maxAttempts ?? 6;
  const maxFns = opts.maxFns ?? 16;
  const proofs: Proof[] = [];

  async function attempt(at: string, fn: string, args: CallArg[], label: string): Promise<Attempt> {
    const r = await reader.call(at, fn, args);
    return r.ok ? { args: label, ok: true, signers: r.signers ?? [] } : { args: label, ok: false, signers: [], error: r.error };
  }

  function finish(at: string, fn: string, attempts: Attempt[], skipped?: string, status?: ProofStatus): Proof {
    const ok = attempts.filter((a) => a.ok);
    const signers = [...new Set(ok.flatMap((a) => a.signers))];
    const st: ProofStatus = status
      ?? (skipped ? 'skipped' : ok.length === 0 ? 'not-proven' : signers.length ? 'needs-signers' : 'unproven-no-auth');
    const alts = new Map<string, string[]>();
    for (const a of ok) if (a.signers.length) { const s = [...new Set(a.signers)].sort(); alts.set(s.join(','), s); }
    return {
      at, fn, ledger: reader.ledger(), status: st, proven: st === 'needs-signers' || st === 'open',
      signers: st === 'needs-signers' ? signers : [],
      alternatives: st === 'needs-signers' ? [...alts.values()] : [],
      attempts, ...(skipped ? { skipped } : {}),
    };
  }

  /** Zero-signer success on placeholders: re-check with realistic args. */
  async function recheck(at: string, f: FnSpec, ctx: Ctx, attempts: Attempt[]): Promise<Proof> {
    const args: CallArg[] = [];
    for (const p of f.inputs) {
      const v = realistic(p, ctx);
      if ('unbuildable' in v) {
        attempts.push({ args: `realistic re-check not built: ${v.unbuildable}`, phase: 'realistic', ok: false, signers: [], error: 'not built' });
        return finish(at, f.name, attempts, undefined, 'unproven-no-auth');
      }
      args.push(v);
    }
    const a = { ...(await attempt(at, f.name, args, describeArgs(f, args))), phase: 'realistic' as const };
    attempts.push(a);
    if (a.ok && a.signers.length === 0) return finish(at, f.name, attempts, undefined, 'open');
    // Realistic args needed a signature (or failed): the placeholder success
    // was an early return. Report the signers only if the re-check named them.
    if (a.ok) return finish(at, f.name, attempts, undefined, 'needs-signers');
    return finish(at, f.name, attempts, undefined, 'unproven-no-auth');
  }

  // 1. The SAC: protocol-defined admin powers.
  if (res.sac?.deployed && res.sac.admin) {
    for (const p of SAC_PROOFS) {
      const args = p.args(res.sac.admin, res.sac.address);
      const a = await attempt(res.sac.address, p.fn, args, args.map((x) => (x.t === 'address' ? short(String(x.v)) : String(x.v))).join(', '));
      proofs.push(finish(res.sac.address, p.fn, [a]));
    }
  }

  // 2. Every Wasm contract resolve() inspected.
  const neutral = res.sac?.address ?? res.target;
  for (const node of Object.values(res.nodes)) {
    if (node.kind !== 'contract' || !node.adapters || !node.wasmHash) continue;
    const spec = await reader.spec(node.wasmHash);
    const rowsHere = res.roles.filter((r) => r.at === node.address);
    const holders = [...new Set(rowsHere.map((r) => r.holder))].slice(0, 4);
    const roles = [...new Set(rowsHere.map((r) => r.role).filter((r) => /^[A-Z0-9_]+_ROLE$/.test(r)))].slice(0, 4);
    const admin = rowsHere.find((r) => /admin/i.test(r.role))?.holder ?? null;
    const ctx: Ctx = { holders, roles, wasmHash: node.wasmHash, neutral, admin };

    const fns = [...spec.filter((f) => SENSITIVE.test(f.name)), ...spec.filter((f) => !SENSITIVE.test(f.name) && SENSITIVE_MORE.test(f.name))].slice(0, maxFns);
    for (const f of fns) {
      const slots: CallArg[][] = [];
      let skipped: string | undefined;
      for (const p of f.inputs) {
        const c = candidates(p, ctx);
        if (!Array.isArray(c)) { skipped = c.unbuildable; break; }
        slots.push(c);
      }
      if (skipped) { proofs.push(finish(node.address, f.name, [], skipped)); continue; }
      const attempts: Attempt[] = [];
      for (const args of combos(slots, maxAttempts)) {
        attempts.push(await attempt(node.address, f.name, args, describeArgs(f, args)));
      }
      const ok = attempts.filter((a) => a.ok);
      if (ok.length && ok.every((a) => a.signers.length === 0)) proofs.push(await recheck(node.address, f, ctx, attempts));
      else proofs.push(finish(node.address, f.name, attempts));
    }
  }
  return proofs;
}

/** Which functions Scan simulated on one contract, and which it didn't. */
export interface FnCoverage {
  at: string;
  kind: 'sac' | 'contract';
  checked: string[];
  notChecked: string[];
  /** Of notChecked: names that look like a power (rescue, denylist, set_, update_, transfer, mint, …). */
  notCheckedPower: string[];
  /** Of notChecked: read-only getters and other names. */
  notCheckedOther: string[];
  note: string;
}

export const NOT_CHECKED_NOTE = 'Scan simulates only functions whose names look like admin powers (upgrade, mint, set_admin, roles, pause, blocklist, then denylist, rescue, set_*, update_*; up to 16 per contract). The others were not simulated, so a power under another name would not appear in the table: read the contract to be sure.';
export const SAC_NOT_CHECKED = ['clawback', 'set_authorized'];
export const SAC_NOTE = 'The asset contract\'s admin functions are fixed by the protocol. clawback and set_authorized need the same admin as set_admin and mint but were not simulated.';

/** For every contract prove() looked at: the functions simulated and the ones that weren't. */
export async function checkedFunctions(res: Resolution, proofs: Proof[], reader: ChainReader): Promise<FnCoverage[]> {
  const out: FnCoverage[] = [];
  const done = (at: string) => [...new Set(proofs.filter((p) => p.at === at).map((p) => p.fn))];
  if (res.sac?.deployed && res.sac.admin) {
    out.push({ at: res.sac.address, kind: 'sac', checked: done(res.sac.address), notChecked: SAC_NOT_CHECKED, notCheckedPower: SAC_NOT_CHECKED, notCheckedOther: [], note: SAC_NOTE });
  }
  for (const node of Object.values(res.nodes)) {
    if (node.kind !== 'contract' || !node.adapters || !node.wasmHash) continue;
    const checked = done(node.address);
    const all = (await reader.spec(node.wasmHash)).map((f) => f.name);
    const notChecked = all.filter((n) => !checked.includes(n));
    const { power, other } = splitNotChecked(notChecked);
    out.push({ at: node.address, kind: 'contract', checked, notChecked, notCheckedPower: power, notCheckedOther: other, note: NOT_CHECKED_NOTE });
  }
  return out;
}

export interface SignerSummary {
  signer: string;
  /** Roles this address holds, as "role@contract". */
  roles: string[];
  /** Functions whose successful simulation needed this signer, as "contract.fn". */
  canCall: { at: string; fn: string }[];
}

/**
 * Group proofs by signer. Proofs belong to the address that must sign, not to
 * a role name: one key often holds several roles, and the simulation can't
 * tell which role granted the call.
 */
export function bySigner(res: Resolution, proofs: Proof[]): SignerSummary[] {
  const m = new Map<string, SignerSummary>();
  const get = (signer: string) => {
    let s = m.get(signer);
    if (!s) m.set(signer, (s = { signer, roles: [], canCall: [] }));
    return s;
  };
  for (const p of proofs) {
    if (!p.proven) continue;
    for (const sg of p.signers) get(sg).canCall.push({ at: p.at, fn: p.fn });
  }
  for (const r of res.roles) {
    const s = m.get(r.holder);
    if (s) s.roles.push(`${r.role}@${short(r.at)}`);
  }
  return [...m.values()].sort((a, b) => b.canCall.length - a.canCall.length);
}
