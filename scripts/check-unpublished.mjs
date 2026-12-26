// npm run check:issuers   (CI step with the UNPUBLISHED_ISSUERS secret, and before every deploy:site; NOT part of
// npm run verify, which needs no private file: its name-free checks are in scripts/check-structure.mjs)
// Mainnet findings about named issuers live behind one gate: apps/web/lib/findings-published.json.
// For every issuer not marked published, this fails if
//   - a public doc or site source names it on a line with key/signer/upgrade/clawback/balance-style words,
//   - a docs/CLAIMS.md row names it with those words, or is a findings-flag row naming it.
// The issuer notes (apps/web/lib) are covered by the site-source scan.
// 3. The built site (apps/web/out, when present): EVERY file (HTML, JS chunks, RSC .txt, JSON, CSS, maps) is
//    scanned; an issuer-note text or link, or findings output, may appear only for an issuer the gate allows
//    (NEXT_PUBLIC_SHOW_FINDINGS=true and published). lib/issuer-notes.generated.json is held to the same rule.
// 2b. Research scripts and data, test titles/comments, prose strings in test fixtures, src/scripts comments.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const GATE = JSON.parse(read('apps/web/lib/findings-published.json')).issuers;
// Issuers that have not agreed to be named are not in the tracked gate. CI reads them from the UNPUBLISHED_ISSUERS
// secret, local runs from outreach/private/unpublished-issuers.json (gitignored). Neither present: fail, never pass.
const PRIVATE_LIST = join(ROOT, 'outreach/private/unpublished-issuers.json');
const privateRaw = process.env.UNPUBLISHED_ISSUERS?.trim() || (existsSync(PRIVATE_LIST) ? readFileSync(PRIVATE_LIST, 'utf8') : null);
if (!privateRaw) {
  console.error('check-unpublished: FAILED: no list of unpublished issuers. Set the UNPUBLISHED_ISSUERS secret (CI) or add outreach/private/unpublished-issuers.json (local).');
  process.exit(1);
}
let PRIVATE;
try { PRIVATE = JSON.parse(privateRaw).issuers; if (!PRIVATE || typeof PRIVATE !== 'object') throw new Error('no "issuers" object'); }
catch (e) { console.error(`check-unpublished: FAILED: unpublished-issuer list is not valid JSON {"issuers": {...}} (parser message not printed: it can quote the list)`); process.exit(1); }
Object.keys(PRIVATE).forEach((k, i) => { if (GATE[k]) { console.error(`check-unpublished: FAILED: unpublished-list entry #${i + 1} is also in the gate`); process.exit(1); } });
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const held = [...Object.entries(GATE).filter(([, v]) => !v.published), ...Object.entries(PRIVATE).map(([k, v]) => [k, { ...v, published: false }])];
// Output never names a held issuer: CI logs are public once the repo is, and GitHub masks the secret only as a whole
// string, not one name from it. Keys and names of held issuers print as "held issuer #n".
const redact = (s) => held.reduce((t, [k, v], i) => t.replace(new RegExp([k, ...(v.names ?? [])].filter(Boolean).sort((a, b) => b.length - a.length).map(esc).join('|'), 'gi'), `held issuer #${i + 1}`), s);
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
// 2c. Findings targets: the generated file names only published issuers (flag-OFF builds: nothing).
{ const tg = read('apps/web/lib/findings-targets.generated.json'); const who = hit(tg);
  if (who.length) bad.push(`apps/web/lib/findings-targets.generated.json names unpublished issuer(s): ${who.join(', ')}`); }
// 2b. Before the repo goes public: research scripts and data, test sources and fixtures, and comments in
//     packages/core/src and scripts. Research files: every line. Tests, src and scripts: only prose (test titles,
//     comments). Fixtures: only string values that read as prose (contain a space). Blend's vendored code is out of scope.
const FINDING2 = new RegExp(`${FINDING.source}|owner|threshold|controller`, 'i');
const files2b = (d, re) => { try { return walk(d).filter((f) => re.test(f)); } catch { return []; } };
const PROSE = /^\s*(it|describe|test)\(|^\s*(\/\/|\/\*\*?|\*)/;
const scan2b = [];
for (const f of files2b('research', /\.(mts|ts|mjs|cjs|js|json)$/)) scan2b.push([f, (l) => true]);
for (const f of [...files2b('packages/core/test', /\.ts$/), ...files2b('packages/core/src', /\.ts$/), ...files2b('scripts', /\.m?[jt]s$/)])
  if (f !== 'scripts/check-unpublished.mjs') scan2b.push([f, (l) => PROSE.test(l)]);
for (const [f, take] of scan2b) {
  read(f).split(/\r?\n/).forEach((l, i) => {
    if (!take(l)) return;
    const who = hit(l);
    if (who.length && FINDING2.test(l)) bad.push(`${f}:${i + 1} (${who.join(', ')}): ${l.trim().slice(0, 110)}`);
  });
}
for (const f of files2b('packages/core/test/fixtures', /\.json$/)) {
  const walkJson = (v, p) => {
    if (typeof v === 'string') { if (/\s/.test(v) && hit(v).length && FINDING2.test(v)) bad.push(`${f} ${p} (${hit(v).join(', ')}): prose about an unpublished issuer`); }
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walkJson(x, `${p}.${k}`);
  };
  walkJson(JSON.parse(read(f)), '$');
}
// 3. Built site and generated notes: issuer-note text exists only where the gate allows it (build-time exclusion).
const FLAG = process.env.NEXT_PUBLIC_SHOW_FINDINGS === 'true';
const allowed = (g) => FLAG && GATE[g]?.published === true;
const src = read('apps/web/lib/issuer-notes.source.ts');
const NOTES = [...src.matchAll(/gate: '([^']+)'[\s\S]*?text: "([^"]+)"[\s\S]*?linkText: '([^']+)'/g)].map(([, gate, text, linkText]) => ({
  gate, needles: [linkText, text.split("'").sort((a, b) => b.length - a.length)[0].trim()].filter((x) => x.length >= 16),
}));
if (!NOTES.length) bad.push('apps/web/lib/issuer-notes.source.ts: no notes parsed (check the format)');
const gen = JSON.parse(read('apps/web/lib/issuer-notes.generated.json'));
for (const n of NOTES) if (!allowed(n.gate) && Object.values(gen).some((g) => n.needles.some((x) => JSON.stringify(g).includes(x)))) bad.push(`apps/web/lib/issuer-notes.generated.json: holds the ${n.gate} note but the gate does not allow it`);
let outFiles = 0; const noteHits = new Map();
const OUT = join(ROOT, 'apps/web/out');
if (existsSync(OUT)) {
  const walkAll = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walkAll(join(d, e.name)) : [join(d, e.name)]));
  for (const f of walkAll(OUT)) {
    outFiles++;
    const body = readFileSync(f, 'latin1').replace(/&#x27;|\\u0027/g, "'");
    const rel = relative(ROOT, f).replace(/\\/g, '/');
    for (const n of NOTES) if (n.needles.some((x) => body.includes(x))) { noteHits.set(n.gate, (noteHits.get(n.gate) ?? 0) + 1); if (!allowed(n.gate)) bad.push(`${rel}: ${n.gate} issuer-note text in the build, but the gate does not allow it`); }
    if (!FLAG && /Findings from mainnet/.test(body)) bad.push(`${rel}: findings section in a flag-OFF build`);
    if (!FLAG && /data\/index\.json$/.test(rel)) { try { if (JSON.parse(body).assets?.length) bad.push(`${rel}: findings assets in a flag-OFF build`); } catch {} }
  }
}
const outMsg = existsSync(OUT) ? `; apps/web/out: ${outFiles} files scanned, issuer-note text in ${[...noteHits.values()].reduce((a, b) => a + b, 0)} (${[...noteHits].map(([g, c]) => `${g}: ${c}`).join(', ') || 'none'}; allowed: ${NOTES.filter((n) => allowed(n.gate)).map((n) => n.gate).join(', ') || 'none'})` : '; apps/web/out: no build to scan';

if (bad.length) { console.error(redact(`check-unpublished: ${bad.length} problem(s)\n  ${bad.join('\n  ')}`)); process.exit(1); }
console.log(redact(`check-unpublished: ${held.length} unpublished issuers (names not printed); none in CLAIMS or the issuer notes, and ${docs.length} public files hold no finding-style line about them; ${scan2b.length} research/test/script files clean${outMsg}`));
