// node scripts/check-unpublished.mjs   (part of npm run verify)
// asset G and asset G (asset G) are not part of the published findings. This fails if
// turning NEXT_PUBLIC_SHOW_FINDINGS on would publish anything about them, or if
// a public doc states a key count / role finding next to them. Raw chain data in
// test fixtures and research/*.json is out of scope (it is data, not a finding).
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const NAMES = /\b(asset G|asset G|asset G)\b|C…|C…|C…/i;
const FINDING = /\bkeys?\b|multisig|signer|blocklist|denylist|rescue|\d+-of-\d+|\d+ of \d+|on-chain key|single|alone|weak|risk/i;
const bad = [];

// 1. What the findings flag ships: recorded scans and their asset lists.
const lists = { 'apps/web/scripts/snapshot.mts': /const ASSETS = .*$/m, 'apps/web/app/scan/page.tsx': /snap=\{\[[^\]]*\]\}/ };
for (const [f, re] of Object.entries(lists)) {
  const m = read(f).match(re);
  if (!m) bad.push(`${f}: asset list not found (update this check)`);
  else if (NAMES.test(m[0])) bad.push(`${f}: findings asset list includes an unpublished issuer: ${m[0]}`);
}
// 2. Issuer notes.
if (NAMES.test(read('apps/web/lib/issuer-notes.ts'))) bad.push('apps/web/lib/issuer-notes.ts mentions asset G/asset G/asset G');
// 3. Claims held back until findings are published (shown when the flag is on).
for (const line of read('docs/CLAIMS.md').split('\n')) {
  const cells = line.split(' | ');
  if (/^\| [A-Z]\d+ \|/.test(line) && /findings flag/i.test(cells[2] ?? '') && NAMES.test(line)) bad.push(`docs/CLAIMS.md ${cells[0].slice(2)}: findings-flag row mentions asset G/asset G/asset G`);
}
// 4. Public prose: no finding-style line about them.
const walk = (d) => readdirSync(join(ROOT, d), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : [`${d}/${e.name}`]));
const docs = ['README.md', 'PLAN.md', 'ARCHITECTURE.md', 'research/FINDINGS.md', ...walk('docs'),
  ...['app', 'components', 'lib'].flatMap((d) => walk(`apps/web/${d}`))].filter((f) => /\.(md|tsx?)$/.test(f));
for (const f of docs) {
  read(f).split('\n').forEach((l, i) => {
    if (NAMES.test(l) && FINDING.test(l) && !/^\s*(import|\/\/ asset G\/asset G are not part)/.test(l)) bad.push(`${f}:${i + 1}: ${l.trim().slice(0, 120)}`);
  });
}

if (bad.length) { console.error(`check-unpublished: ${bad.length} problem(s)\n  ${bad.join('\n  ')}`); process.exit(1); }
console.log(`check-unpublished: findings lists, issuer notes, findings-flag claims and ${docs.length} public files have nothing about asset G/asset G`);
