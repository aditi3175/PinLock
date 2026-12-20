// Pin-plan baseline: what a reviewer accepted, as a small committed JSON, and
// a readable diff against the live plan. Used by `npm run scan -- --pins
// --baseline <file>` and the Pinlock check GitHub Action.
//
// Compared: each dependency's code hash (Wasm) or SAC admin + admin code,
// and each role holder Scan found inside those dependencies. Not compared:
// ledger numbers, stored-pin status, notes (they change without a change of
// trust).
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
  /** When and at which ledger it was taken (informational, not compared). */
  taken?: { date: string; ledger: number };
}

const exec = (e: AdminExec) => (e.kind === 'wasm' ? `wasm ${e.hash}` : e.kind);

export function baselineFrom(p: PinPlan, date = new Date().toISOString()): Baseline {
  const dependencies: Record<string, string> = {};
  for (const x of p.pins) dependencies[x.dep] = x.pin === 'Code' ? `code ${x.hash}` : `sac admin ${x.admin} admin_code ${exec(x.adminExec)}`;
  const roles: Record<string, string> = {};
  for (const r of p.notCovered) roles[`${r.role} at ${r.at}`] = r.holder;
  return { kind: 'pinlock-baseline', version: 1, contract: p.input, network: p.network, dependencies: sortKeys(dependencies), roles: sortKeys(roles), taken: { date, ledger: p.ledger } };
}

function sortKeys<T>(o: Record<string, T>): Record<string, T> {
  return Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));
}

export interface BaselineChange { kind: 'dependency' | 'role'; key: string; before: string | null; after: string | null }

/** Every difference between two baselines (same contract), dependencies first. */
export function diffBaseline(before: Baseline, after: Baseline): BaselineChange[] {
  const out: BaselineChange[] = [];
  const cmp = (kind: BaselineChange['kind'], a: Record<string, string>, b: Record<string, string>) => {
    for (const key of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
      const x = a[key] ?? null, y = b[key] ?? null;
      if (x !== y) out.push({ kind, key, before: x, after: y });
    }
  };
  cmp('dependency', before.dependencies, after.dependencies);
  cmp('role', before.roles, after.roles);
  return out;
}

export function renderChanges(before: Baseline, after: Baseline, changes: BaselineChange[]): string {
  if (before.contract !== after.contract || before.network !== after.network) {
    return `baseline is for ${before.contract} on ${before.network}, but the plan is for ${after.contract} on ${after.network}`;
  }
  if (!changes.length) return `No change since the baseline: ${Object.keys(after.dependencies).length} dependencies and ${Object.keys(after.roles).length} role holders match (ledger ${after.taken?.ledger ?? '?'}).`;
  const lines = [`${changes.length} change${changes.length > 1 ? 's' : ''} since the baseline (ledger ${before.taken?.ledger ?? '?'} -> ${after.taken?.ledger ?? '?'}):`];
  for (const c of changes) {
    const what = c.kind === 'dependency' ? `dependency ${c.key}` : `role ${c.key}`;
    if (c.before === null) lines.push(`  + ${what}: new: ${c.after}`);
    else if (c.after === null) lines.push(`  - ${what}: gone (was ${c.before})`);
    else lines.push(`  ~ ${what}:`, `      baseline: ${c.before}`, `      now:      ${c.after}`);
  }
  lines.push('', 'If these changes were reviewed, update the baseline (npm run scan -- --pins --baseline <file> --update <contract>) and commit it.');
  return lines.join('\n');
}
