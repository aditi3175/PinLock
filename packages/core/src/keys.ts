// keys: how many keys stand behind each account that can act.
//
// The rule matches soroban-env-host 30 (builtin_contracts/account_contract.rs,
// check_account_authentication), which is how a Soroban `require_auth` on a
// classic account is checked:
//   - only ed25519 signatures count (master key + ed25519 signers);
//   - the master key's weight is the account's master weight;
//   - the summed weight must reach the account's MEDIUM threshold;
//   - at least one signature is always required, even if the threshold is 0.
// Other signer types (pre-auth tx, hash-x, signed payload) do not count here.
//
// This covers authorization through Soroban address credentials, which is how
// the prove step's simulations recorded every signer. If the account itself
// is the transaction source, classic transaction-level checks apply instead.
//
// Issuer powers are classic operations, not Soroban calls. Per Stellar's
// operation thresholds, AllowTrust / SetTrustLineFlags (freezing a trustline)
// check the LOW threshold, and Payment (issuing = minting) checks MEDIUM. So
// KeyInfo.low is reported separately for the issuer row.

import type { ChainReader, AccountInfo } from './reader.ts';
import type { Proof } from './prove.ts';
import type { Resolution } from './resolve.ts';

export interface KeyInfo {
  address: string;
  exists: boolean;
  /** Medium threshold: the weight a Soroban require_auth needs. */
  threshold: number;
  /** ed25519 keys with weight > 0, master first if it can sign. */
  keys: { key: string; weight: number; master: boolean }[];
  /** Signers of other types, which can't authorize Soroban calls. */
  otherSigners: number;
  /** Fewest keys that can authorize; null if no combination reaches the threshold. */
  minKeys: number | null;
  locked: boolean;
  /** Plain-language summary, e.g. "1 key", "2 of 4 keys". */
  label: string;
  /**
   * Classic operations checked at the LOW threshold (AllowTrust /
   * SetTrustLineFlags, i.e. an issuer freezing a trustline). Only differs from
   * `label` when the low threshold is lower than the medium one.
   */
  low: { threshold: number; minKeys: number | null; label: string };
}

function fewest(weights: number[], threshold: number): number | null {
  const w = [...weights].sort((a, b) => b - a);
  let sum = 0;
  for (let i = 0; i < w.length; i++) {
    sum += w[i];
    if (sum >= threshold) return i + 1; // >= 1 key always required
  }
  return null;
}

function describe(keys: { weight: number }[], minKeys: number | null, threshold: number): string {
  const n = keys.length;
  const equal = keys.every((k) => k.weight === keys[0]?.weight);
  if (minKeys === null) return n ? `locked: ${n} key${n > 1 ? 's' : ''} can't reach threshold ${threshold}` : 'locked: no key can sign';
  if (n === 1) return '1 key';
  if (minKeys === 1) return `any 1 of ${n} keys`;
  if (equal) return `${minKeys} of ${n} keys`;
  return `at least ${minKeys} of ${n} keys (weighted)`;
}

const isG = (a: string) => a.length === 56 && a.startsWith('G');

export function keyInfo(address: string, acct: AccountInfo | null): KeyInfo {
  if (!acct) {
    const label = 'account not found';
    return { address, exists: false, threshold: 0, keys: [], otherSigners: 0, minKeys: null, locked: true, label, low: { threshold: 0, minKeys: null, label } };
  }
  const keys: KeyInfo['keys'] = [];
  if (acct.thresholds.master > 0) keys.push({ key: address, weight: acct.thresholds.master, master: true });
  let otherSigners = 0;
  for (const s of acct.signers) {
    if (s.weight <= 0) continue;
    if (isG(s.key)) keys.push({ key: s.key, weight: s.weight, master: false });
    else otherSigners++;
  }
  const threshold = acct.thresholds.med;
  const weights = keys.map((k) => k.weight);
  const minKeys = fewest(weights, threshold);
  const locked = minKeys === null;
  let label = describe(keys, minKeys, threshold);
  const lowMin = fewest(weights, acct.thresholds.low);
  const low = { threshold: acct.thresholds.low, minKeys: lowMin, label: describe(keys, lowMin, acct.thresholds.low) };
  if (otherSigners) label += ` (+${otherSigners} non-key signer${otherSigners > 1 ? 's' : ''})`;
  return { address, exists: true, threshold, keys, otherSigners, minKeys, locked, label, low };
}

/**
 * Key info for every account that holds a role or had to sign in a proof.
 * Uses accounts resolve() already read; fetches any others.
 */
export async function keys(res: Resolution, proofs: Proof[] = [], reader?: ChainReader): Promise<Record<string, KeyInfo>> {
  const addrs = new Set<string>();
  for (const r of res.roles) if (isG(r.holder)) addrs.add(r.holder);
  for (const p of proofs) for (const s of p.signers) if (isG(s)) addrs.add(s);
  const out: Record<string, KeyInfo> = {};
  for (const a of addrs) {
    let acct = res.nodes[a]?.account ?? null;
    if (!acct && !res.nodes[a] && reader) acct = await reader.account(a);
    out[a] = keyInfo(a, acct);
  }
  return out;
}
