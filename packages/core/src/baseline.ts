// Pin-plan baseline: what a reviewer accepted, as a small committed JSON, and
// a readable diff against the live plan. Used by `npm run scan -- --pins
// --baseline <file>` and the Pinlock check GitHub Action.
//
// Compared: each dependency's code hash (Wasm) or SAC admin + admin code,
// the contract addresses each contract in the tree stores (so a middle
// contract that re-points to a different child shows up even though its code
// didn't change), and each role holder Scan found inside those dependencies.
// Not compared: ledger numbers, stored-pin status, notes (they change without
// a change of trust).
import type { AdminExec, PinPlan } from './pinplan.ts';

export interface Baseline {
  kind: 'pinlock-baseline';
  version: 1;
  contract: string;
  network: string;
  /** dep address -> "code <hash>" or "sac admin <G/C…> admin_code <…>" */
  dependencies: Record<string, string>;
  /** "<role> at <contract>" -> holder */
  roles: Record<string, string>;
  /**
   * contract in the tree -> the contract addresses in its instance storage,
   * sorted and comma-separated. Absent in baselines taken before re-point
   * detection; then links are not compared.
   */
  links?: Record<string, string>;
  /** When and at which ledger it was taken (informational, not compared). */
  taken?: { date: string; ledger: number };
}

const exec = (e: AdminExec) => (e.kind === 'wasm' ? `wasm ${e.hash}` : e.kind);

export function baselineFrom(p: PinPlan, date = new Date().toISOString()): Baseline {
  const dependencies: Record<string, string> = {};
  for (const x of p.pins) dependencies[x.dep] = x.pin === 'Code' ? `code ${x.hash}` : `sac admin ${x.admin} admin_code ${exec(x.adminExec)}`;
  const roles: Record<string, string> = {};
  for (const r of p.notCovered) roles[`${r.role} at ${r.at}`] = r.holder;
  const links: Record<string, string> = {};
  for (const n of p.tree?.nodes ?? []) if (n.kind === 'wasm' && n.children.length) links[n.address] = [...n.children].sort().join(', ');
  return { kind: 'pinlock-baseline', version: 1, contract: p.input, network: p.network, dependencies: sortKeys(dependencies), links: sortKeys(links), roles: sortKeys(roles), taken: { date, ledger: p.ledger } };
}

function sortKeys<T>(o: Record<string, T>): Record<string, T> {
  return Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));
}

export interface BaselineChange { kind: 'dependency' | 'link' | 'role'; key: string; before: string | null; after: string | null }

/** Every difference between two baselines (same contract): dependencies, then links (only if both have them), then roles. */
export function diffBaseline(before: Baseline, after: Baseline): BaselineChange[] {
  const out: BaselineChange[] = [];
  const cmp = (kind: BaselineChange['kind'], a: Record<string, string>, b: Record<string, string>) => {
    for (const key of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
      const x = a[key] ?? null, y = b[key] ?? null;
      if (x !== y) out.push({ kind, key, before: x, after: y });
    }
  };
  cmp('dependency', before.dependencies, after.dependencies);
  if (before.links && after.links) {
    cmp('link', before.links, after.links);
    // A contract address stored under a role-like key ("Source at <relay>")
    // is also a link; report its change once, as the re-point.
    const linked = (b: Baseline, key: string, holder: string | null) =>
      holder === null || (holder.startsWith('C') && (b.links![key.slice(key.lastIndexOf(' at ') + 4)] ?? '').split(', ').includes(holder));
    const roles = out.length;
    cmp('role', before.roles, after.roles);
    for (let i = out.length - 1; i >= roles; i--) {
      const c = out[i];
      if (linked(before, c.key, c.before) && linked(after, c.key, c.after)) out.splice(i, 1);
    }
  } else cmp('role', before.roles, after.roles);
  return out;
}

export function renderChanges(before: Baseline, after: Baseline, changes: BaselineChange[]): string {
  if (before.contract !== after.contract || before.network !== after.network) {
    return `baseline is for ${before.contract} on ${before.network}, but the plan is for ${after.contract} on ${after.network}`;
  }
  const noLinks = before.links ? [] : ['', 'This baseline predates re-point detection, so stored addresses were not compared. Re-take it with --update after a review to include them.'];
  if (!changes.length) {
    const what = before.links
      ? `${Object.keys(after.dependencies).length} dependencies, ${Object.keys(after.links ?? {}).length} contracts' stored addresses and ${Object.keys(after.roles).length} role holders`
      : `${Object.keys(after.dependencies).length} dependencies and ${Object.keys(after.roles).length} role holders`;
    return [`No change since the baseline: ${what} match (ledger ${after.taken?.ledger ?? '?'}).`, ...noLinks].join('\n');
  }
  const lines = [`${changes.length} change${changes.length > 1 ? 's' : ''} since the baseline (ledger ${before.taken?.ledger ?? '?'} -> ${after.taken?.ledger ?? '?'}):`];
  for (const c of changes) {
    if (c.kind === 'link') {
      if (c.before === null) lines.push(`  + ${c.key} now stores contract addresses: ${c.after}`);
      else if (c.after === null) lines.push(`  - ${c.key} no longer stores contract addresses (was ${c.before})`);
      else lines.push(`  ~ re-point: ${c.key} stores different contract addresses (its code may be unchanged; on-chain pins don't see this):`, `      baseline: ${c.before}`, `      now:      ${c.after}`);
      continue;
    }
    const what = c.kind === 'dependency' ? `dependency ${c.key}` : `role ${c.key}`;
    if (c.before === null) lines.push(`  + ${what}: new: ${c.after}`);
    else if (c.after === null) lines.push(`  - ${what}: gone (was ${c.before})`);
    else lines.push(`  ~ ${what}:`, `      baseline: ${c.before}`, `      now:      ${c.after}`);
  }
  lines.push(...noLinks);
  lines.push('', 'If these changes were reviewed, update the baseline (npm run scan -- --pins --baseline <file> --update <contract>) and commit it.');
  return lines.join('\n');
}
