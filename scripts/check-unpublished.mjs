// node scripts/check-unpublished.mjs   (part of npm run verify)
// Mainnet findings about named issuers live behind one gate: apps/web/lib/findings-published.json.
// For every issuer not marked published, this fails if
//   - a public doc or site source names it on a line with key/signer/upgrade/clawback/balance-style words,
//   - a docs/CLAIMS.md row names it with those words, or is a findings-flag row naming it.
// The issuer notes (apps/web/lib) are covered by the site-source scan.
// Raw chain data (test fixtures, research/*.json, research scripts, test files) is out of scope.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const GATE = JSON.parse(read('apps/web/lib/findings-published.json')).issuers;
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const held = Object.entries(GATE).filter(([, v]) => !v.published);
const nameRe = (names) => new RegExp(names.map((n) => (/^[A-Z0-9]{8}$/.test(n) ? esc(n) : `\\b${esc(n)}\\b`)).join('|'), 'i');
const FINDING = /\bkeys?\b|signer|signature|upgrade|clawback|balance|\bmint|grant|operator|multisig|blocklist|denylist|rescue|freeze|\d+-of-\d+|\b\d+ of \d+\b|\balone\b|single|weak|risk|locked/i;
const bad = [];
const hit = (line) => held.filter(([, v]) => nameRe(v.names).test(line)).map(([k]) => k);

// 1. Claims (findings-flag rows ship when the flag is on).
for (const line of read('docs/CLAIMS.md').split(/\r?\n/)) {
  const m = line.match(/^\| ([A-Z]+\d+) \|/);
  const where = line.split(' | ')[2] ?? '';
  if (m && hit(line).length && (FINDING.test(line) || /findings flag/i.test(where))) bad.push(`docs/CLAIMS.md ${m[1]}: about ${hit(line).join(', ')}`);
}
// 2. Public prose and site source.
const walk = (d) => readdirSync(join(ROOT, d), { withFileTypes: true })
  .filter((e) => e.name !== 'node_modules' && !e.name.startsWith('.'))
  .flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : [`${d}/${e.name}`]));
const docs = [
  ...readdirSync(ROOT).filter((f) => f.endsWith('.md')),
  ...['docs', 'research', 'spikes', 'contracts', 'examples', 'packages/core'].flatMap((d) => { try { return walk(d); } catch { return []; } }).filter((f) => f.endsWith('.md')),
  ...['app', 'components', 'lib'].flatMap((d) => walk(`apps/web/${d}`)).filter((f) => /\.tsx?$/.test(f)),
];
for (const f of docs) {
  read(f).split(/\r?\n/).forEach((l, i) => {
    const who = hit(l);
    if (who.length && FINDING.test(l)) bad.push(`${f}:${i + 1} (${who.join(', ')}): ${l.trim().slice(0, 110)}`);
  });
}
if (bad.length) { console.error(`check-unpublished: ${bad.length} problem(s)\n  ${bad.join('\n  ')}`); process.exit(1); }
console.log(`check-unpublished: ${held.length} unpublished issuers (${held.map(([k]) => k).join(', ')}); none in CLAIMS or the issuer notes, and ${docs.length} public files hold no finding-style line about them`);
