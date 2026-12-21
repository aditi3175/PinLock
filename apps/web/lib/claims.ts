// Build-time parse of docs/CLAIMS.md, the same row rule as scripts/verify-claims.mjs.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export type Claim = { id: string; group: string; claim: string; where: string; evidence: string[]; recheck: string };

export const ROOT = join(process.cwd(), '..', '..');
export const readRepo = (p: string) => readFileSync(join(ROOT, p), 'utf8');

// Grouped by ID prefix (the ledger's sections, with the Blend rows split out).
const GROUPS: Record<string, string> = {
  L: 'Library', K: 'Cost', T: 'Testnet proof', B: 'Blend v2 fork', S: 'Pinlock Scan', M: 'Mainnet research', P: 'Process, feedback and prior art',
};
export const GROUP_ORDER = Object.values(GROUPS);

export function claims(): Claim[] {
  const out: Claim[] = [];
  for (const line of readRepo('docs/CLAIMS.md').split(/\r?\n/)) {
    const m = /^\|\s*([A-Z]\d+)\s*\|(.*)\|\s*$/.exec(line);
    if (!m) continue;
    const cells = m[2].split(/(?<!\\)\|/).map((c) => c.trim());
    if (cells.length < 4) continue;
    const [claim, where, evidence, recheck = ''] = cells;
    out.push({
      id: m[1], group: GROUPS[m[1][0]] ?? 'Other', claim, where,
      evidence: [...evidence.matchAll(/`([^`]+)`/g)].map((x) => x[1]), recheck,
    });
  }
  return out.sort((x, y) => x.id[0] === y.id[0] ? Number(x.id.slice(1)) - Number(y.id.slice(1)) : 0);
}

/** Rows about named issuers' mainnet findings ("findings flag" in Where) stay off the site until findings are published. */
export function siteClaims(showFindings: boolean): { shown: Claim[]; held: number } {
  const all = claims();
  const shown = showFindings ? all : all.filter((c) => !/findings flag/i.test(c.where));
  return { shown, held: all.length - shown.length };
}

/** A number shown on the site, taken from a claim's own text; the build fails if the ledger no longer says it. */
export function fromClaim(all: Claim[], id: string, text: string): string {
  const c = all.find((x) => x.id === id);
  if (!c) throw new Error(`CLAIMS.md has no ${id}`);
  if (!c.claim.includes(text)) throw new Error(`CLAIMS.md ${id} no longer says "${text}"`);
  return text;
}
