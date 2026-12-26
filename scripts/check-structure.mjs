// node scripts/check-structure.mjs   (part of npm run verify; needs no private file and no secret)
// Name-free checks of the findings gate. The issuer-name check is separate: npm run check:issuers
// (scripts/check-unpublished.mjs), which runs in CI and before every deploy and needs the private list.
//   1. Flag OFF (NEXT_PUBLIC_SHOW_FINDINGS not "true"): the generated issuer-notes and findings-targets files are {}.
//   2. Every issuer marked published in the gate has names and an issuer note; every issuer a tracked findings
//      target or issuer note refers to is in the gate.
//   3. apps/web/out, when present and built with the flag OFF: no findings section, no findings assets, no data file
//      besides the testnet ones, and no issuer-note text.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const json = (p) => JSON.parse(read(p));
const FLAG = process.env.NEXT_PUBLIC_SHOW_FINDINGS === 'true';
const bad = [];
const GATE = json('apps/web/lib/findings-published.json').issuers ?? {};

// 1. Generated files
const GEN = ['apps/web/lib/issuer-notes.generated.json', 'apps/web/lib/findings-targets.generated.json'];
if (!FLAG) for (const f of GEN) if (Object.keys(json(f)).length) bad.push(`${f}: must be {} with the findings flag OFF (run the build with the flag OFF, or restore the file)`);

// 2. Gate consistency
const src = read('apps/web/lib/issuer-notes.source.ts');
const noteGates = [...src.matchAll(/gate: '([^']+)'/g)].map((m) => m[1]);
if (!noteGates.length) bad.push('apps/web/lib/issuer-notes.source.ts: no notes parsed (check the format)');
for (const [k, v] of Object.entries(GATE)) {
  if (v.published !== true) continue;
  if (!Array.isArray(v.names) || !v.names.length) bad.push(`findings-published.json: published issuer ${k} has no names`);
  if (!noteGates.includes(k)) bad.push(`findings-published.json: published issuer ${k} has no issuer note in issuer-notes.source.ts`);
}
for (const g of noteGates) if (!GATE[g]) bad.push(`issuer-notes.source.ts: note for ${g}, which is not in the gate`);
const TS = 'apps/web/lib/findings-targets.source.json';
if (existsSync(join(ROOT, TS))) {
  const ts = json(TS);
  for (const [k, list] of Object.entries(ts)) if (Array.isArray(list)) for (const e of list) for (const w of e.at(-2) ?? []) if (!GATE[w]) bad.push(`${TS} ${k}: refers to ${w}, which is not in the gate`);
}

// 3. Built site (flag OFF)
const OUT = join(ROOT, 'apps/web/out');
let outFiles = 0;
if (existsSync(OUT) && !FLAG) {
  const needles = [...src.matchAll(/text: "([^"]+)"[\s\S]*?linkText: '([^']+)'/g)]
    .flatMap(([, text, linkText]) => [linkText, text.split("'").sort((a, b) => b.length - a.length)[0].trim()]).filter((x) => x.length >= 16);
  const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));
  for (const f of walk(OUT)) {
    outFiles++;
    const rel = relative(ROOT, f).replace(/\\/g, '/');
    const body = readFileSync(f, 'latin1').replace(/&#x27;|\\u0027/g, "'");
    if (/Findings from mainnet/.test(body)) bad.push(`${rel}: findings section in a flag-OFF build`);
    if (needles.some((x) => body.includes(x))) bad.push(`${rel}: issuer-note text in a flag-OFF build`);
    if (/apps\/web\/out\/data\//.test(rel) && !/\/data\/(index|testnet|pins-testnet-[a-z]+)\.json$/.test(rel)) bad.push(`${rel}: findings data file in a flag-OFF build`);
    if (/data\/index\.json$/.test(rel)) { try { if (JSON.parse(body).assets?.length) bad.push(`${rel}: findings assets in a flag-OFF build`); } catch {} }
  }
}

if (bad.length) { console.error(`check-structure: ${bad.length} problem(s)\n  ${bad.join('\n  ')}`); process.exit(1); }
const pub = Object.entries(GATE).filter(([, v]) => v.published).map(([k]) => k);
console.log(`check-structure: findings flag ${FLAG ? 'ON' : 'OFF'}; ${FLAG ? 'generated files not checked (flag ON)' : 'generated issuer-notes and targets files are {}'}; gate: ${Object.keys(GATE).length} issuer(s), published [${pub.join(', ')}], each with names and a note; ${existsSync(OUT) ? (FLAG ? 'apps/web/out not checked (flag ON)' : `apps/web/out: ${outFiles} files, no findings output`) : 'apps/web/out: no build to scan'}`);
