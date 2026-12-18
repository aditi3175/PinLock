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
import type { ChainReader } from './reader.ts';
import { resolve, type Resolution } from './resolve.ts';
import { roles, type RoleWatch } from './roles.ts';

export type AdminExec = { kind: 'wasm'; hash: string } | { kind: 'account' } | { kind: 'missing' };

export type PlannedPin =
  | { dep: string; pin: 'Code'; hash: string }
  | { dep: string; pin: 'Sac'; asset: string | null; admin: string; adminExec: AdminExec };

export interface PinPlan {
  input: string;
  network: string;
  ledger: number;
  pins: PlannedPin[];
  notPinnable: { address: string; reason: string }[];
  /** Roles inside pinned dependencies (or their admins) that the pins can't see. */
  notCovered: RoleWatch[];
  notes: string[];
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
  plan.ledger = reader.ledger();
  return plan;
}
