// roles: powers that live in a contract's role storage (minter, blocklister,
// pauser, operator, owner, ...). Changing who holds them changes neither the
// contract's code nor the SAC's admin, so Pinlock's on-chain pins can't see
// it. Pinlock Scan reads them off-chain and says so on every row.

import type { Resolution, RoleRow } from './resolve.ts';

export const ROLE_NOTE = "Pinlock pins can't see this; Pinlock Scan shows it (re-run it to see changes)";

export type RoleKind = 'minter' | 'blocklister' | 'pauser' | 'operator' | 'upgrader' | 'admin/owner' | 'clawback' | 'other';

export interface RoleWatch extends RoleRow {
  kind: RoleKind;
  note: typeof ROLE_NOTE;
}

export function roleKind(role: string): RoleKind {
  const r = role.toLowerCase();
  if (/mint|supply|sc_address/.test(r)) return 'minter';
  if (/block|black|deny/.test(r)) return 'blocklister';
  if (/paus/.test(r)) return 'pauser';
  if (/upgrad/.test(r)) return 'upgrader';
  if (/clawback/.test(r)) return 'clawback';
  if (/operator|manager|controller|authori[sz]er/.test(r)) return 'operator';
  if (/admin|owner/.test(r)) return 'admin/owner';
  return 'other';
}

/**
 * Every role held in contract storage (depth >= 1). Asset-level rows (issuer,
 * SAC admin) are excluded: the SAC admin is what a Sac pin covers, and the
 * issuer is an account with classic powers.
 */
export function roles(res: Resolution): RoleWatch[] {
  return res.roles
    .filter((r) => r.depth >= 1 && r.pinlock === 'not-visible')
    .map((r) => ({ ...r, kind: roleKind(r.role), note: ROLE_NOTE }));
}
