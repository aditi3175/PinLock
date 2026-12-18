// The one table a reader needs: for each power over an asset,
//   power · who must sign · keys needed · proven/unproven · covered by a Pinlock pin · ledger
//
// "Covered by a Pinlock pin" means: if this power is used, a protocol holding
// a Sac pin on the asset (admin address + admin code) refuses further calls.
// Only two powers qualify: replacing the SAC admin (AdminChanged) and
// upgrading the admin contract (AdminCodeChanged). Every other power can be
// used without the pin noticing, and the row says why.

import { short } from './adapters.ts';
import type { KeyInfo } from './keys.ts';
import { UNPROVEN_NO_AUTH, type Proof } from './prove.ts';
import type { Resolution } from './resolve.ts';
import { ROLE_NOTE } from './roles.ts';

export type RowStatus = 'proven' | 'proven: anyone can call' | 'protocol rule (issuer flags)' | string; // 'unproven: …'

export interface PowerRow {
  power: string;
  at: string;
  fn: string;
  /** Addresses that must sign. Empty for unproven rows. */
  signers: string[];
  /** Key count per signer, e.g. "1 key", "2 of 4 keys", "contract". */
  keys: string;
  status: RowStatus;
  proven: boolean;
  covered: boolean;
  coverNote: string;
  ledger: number;
}

const COVER = {
  adminChanged: 'yes: a Sac pin refuses after this (AdminChanged)',
  adminCode: 'yes: a Sac pin refuses after this (AdminCodeChanged)',
  sacUse: 'no: using it leaves the pinned admin unchanged',
  role: `no: ${ROLE_NOTE}`,
  unpinned: 'no: only the SAC and its admin are pinned, not this contract',
  maybe: 'depends: a Sac pin refuses only if this also replaces the SAC admin (not proven either way)',
  issuer: 'no: classic issuer power, no contract pin can see it',
};

function where(res: Resolution, at: string): string {
  if (at === res.sac?.address) return 'SAC';
  if (at === res.sac?.admin) return 'admin contract';
  if (res.asset && at === res.asset.issuer) return 'issuer';
  return short(at);
}

function coverage(res: Resolution, at: string, fn: string): { covered: boolean; note: string } {
  if (at === res.sac?.address) return fn === 'set_admin' ? { covered: true, note: COVER.adminChanged } : { covered: false, note: COVER.sacUse };
  if (at === res.sac?.admin) {
    if (fn === 'upgrade') return { covered: true, note: COVER.adminCode };
    if (/^(set_admin|transfer_admin.*)$/.test(fn)) return { covered: false, note: COVER.maybe };
    return { covered: false, note: COVER.role };
  }
  if (/^(upgrade|migrate)$/.test(fn)) return { covered: false, note: COVER.unpinned };
  return { covered: false, note: res.roles.some((r) => r.at === at) ? COVER.role : COVER.unpinned };
}

function keyLabel(res: Resolution, keys: Record<string, KeyInfo>, a: string, low = false): string {
  const k = keys[a];
  if (k) return low ? k.low.label : k.label;
  if (a === 'source') return 'tx source';
  const n = res.nodes[a];
  return n?.kind === 'contract' ? `contract ${short(a)}` : n?.kind ?? '?';
}

function statusOf(p: Proof): { status: RowStatus; proven: boolean } {
  switch (p.status) {
    case 'needs-signers': return { status: 'proven', proven: true };
    case 'open': return { status: 'proven: anyone can call', proven: true };
    case 'unproven-no-auth': return { status: UNPROVEN_NO_AUTH, proven: false };
    case 'skipped': return { status: `unproven: not tried (${p.skipped})`, proven: false };
    default: return { status: `unproven: simulation failed (${(p.attempts.at(-1)?.error ?? '').replace(/^HostError: /, '').split('\n')[0]})`, proven: false };
  }
}

export function powerTable(res: Resolution, proofs: Proof[], keys: Record<string, KeyInfo>): PowerRow[] {
  const rows: PowerRow[] = [];

  // Classic issuer powers: from the issuer account's flags, a protocol rule.
  const issuer = res.roles.find((r) => r.role === 'issuer');
  if (issuer && res.asset) {
    for (const power of issuer.powers) {
      const low = /freeze|approve/.test(power); // AllowTrust / SetTrustLineFlags: LOW threshold
      rows.push({
        power: `issuer: ${power}`, at: issuer.at, fn: power, signers: [issuer.holder],
        keys: keyLabel(res, keys, issuer.holder, low), status: 'protocol rule (issuer flags)', proven: true,
        covered: false, coverNote: COVER.issuer, ledger: res.ledger,
      });
    }
  }

  for (const p of proofs) {
    const { status, proven } = statusOf(p);
    const signers = proven ? p.signers : [];
    const c = coverage(res, p.at, p.fn);
    rows.push({
      power: `${where(res, p.at)}: ${p.fn}`, at: p.at, fn: p.fn, signers,
      keys: signers.length ? signers.map((s) => keyLabel(res, keys, s)).join(' + ') : p.status === 'open' ? 'none' : '-',
      status, proven, covered: c.covered, coverNote: c.note, ledger: p.ledger,
    });
  }
  return rows;
}
