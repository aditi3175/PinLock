// Publish one named issuer's mainnet findings, after disclosure with it is complete.
//   npm run findings:restore -- --issuer <name> [--dry-run] [--bundle <file>] [--allow-published]
// Reads the restore blocks for <name> from the private bundle (default
// outreach/private/FINDINGS.full.md, gitignored), inserts each into its tracked
// file, and marks the issuer published in apps/web/lib/findings-published.json.
// Nothing else changes. Afterwards: npm run verify, review `git diff`, commit.
//
// Block format (in the bundle):
//   <!-- restore issuer=NAME file=PATH after="ANCHOR" -->
//   ...text...
//   <!-- /restore -->
// ANCHOR is the start of exactly one line in PATH; the text goes after the
// contiguous lines that follow it (end of that list or table), or at the end
// of the file when ANCHOR is EOF.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const GATE_FILE = join(ROOT, 'apps/web/lib/findings-published.json');
const argv = process.argv.slice(2);
const opt = (f) => (argv.includes(f) ? argv[argv.indexOf(f) + 1] : null);

export function parseBlocks(text) {
  const re = /<!-- restore issuer=(\S+) file=(\S+) after="([^"]*)" -->\n([\s\S]*?)\n<!-- \/restore -->/g;
  return [...text.replace(/\r\n/g, '\n').matchAll(re)].map((m) => ({ issuer: m[1], file: m[2], after: m[3], body: m[4] }));
}

/** Returns the file text with `body` inserted, or throws. Idempotent: refuses text that is already there. */
export function insert(text, after, body) {
  const nl = text.includes('\r\n') ? '\r\n' : '\n';
  const b = body.replace(/\r?\n/g, nl);
  if (text.includes(b.trim())) throw new Error('already present');
  if (after === 'EOF') return text.replace(/(\r?\n)*$/, nl) + b + nl;
  const lines = text.split(/\r?\n/);
  const hits = lines.flatMap((l, i) => (l.startsWith(after) ? [i] : []));
  if (hits.length !== 1) throw new Error(`anchor "${after}" matches ${hits.length} lines (need 1)`);
  let end = hits[0];
  while (end + 1 < lines.length && lines[end + 1].trim() !== '') end++;
  lines.splice(end + 1, 0, ...b.split(nl));
  return lines.join(nl);
}

function main() {
  const issuer = opt('--issuer');
  const dry = argv.includes('--dry-run');
  const bundle = opt('--bundle') ?? join(ROOT, 'outreach/private/FINDINGS.full.md');
  const gate = JSON.parse(readFileSync(GATE_FILE, 'utf8'));
  // Issuers not yet agreed are kept out of the tracked gate (outreach/private/unpublished-issuers.json, gitignored).
  const PRIV = join(ROOT, 'outreach/private/unpublished-issuers.json');
  const priv = existsSync(PRIV) ? JSON.parse(readFileSync(PRIV, 'utf8')) : { issuers: {} };
  if (issuer && !gate.issuers[issuer] && priv.issuers[issuer]) gate.issuers[issuer] = { ...priv.issuers[issuer], published: false };
  const names = [...Object.keys(gate.issuers), ...Object.keys(priv.issuers)];
  if (!issuer || !gate.issuers[issuer]) throw new Error(`--issuer is required: one of ${names.join(', ')}`);
  // --allow-published: the gate may already say published (the Dec 26 rewrite sets it in the same commit as the
  // public-repo guard); restore the text blocks and targets anyway. Without it, an already-published issuer is refused.
  if (gate.issuers[issuer].published && !argv.includes('--allow-published')) throw new Error(`${issuer} is already published (add --allow-published to restore its blocks anyway)`);
  if (!existsSync(bundle)) throw new Error(`bundle not found: ${bundle}`);
  const blocks = parseBlocks(readFileSync(bundle, 'utf8')).filter((b) => b.issuer === issuer);
  if (!blocks.length) throw new Error(`no restore blocks for ${issuer} in ${bundle}`);
  // Build every change in memory first: nothing is written unless all blocks apply.
  const files = new Map();
  for (const b of blocks) {
    const cur = files.get(b.file) ?? readFileSync(join(ROOT, b.file), 'utf8');
    try { files.set(b.file, insert(cur, b.after, b.body)); }
    catch (e) { throw new Error(`${b.file}: ${e.message}`); }
  }
  gate.issuers[issuer].published = true;
  for (const [f, t] of files) {
    console.log(`${dry ? 'would update' : 'updated'} ${f} (${blocks.filter((b) => b.file === f).length} block(s))`);
    if (!dry) writeFileSync(join(ROOT, f), t);
  }
  console.log(`${dry ? 'would mark' : 'marked'} ${issuer} published in apps/web/lib/findings-published.json`);
  if (!dry) writeFileSync(GATE_FILE, JSON.stringify(gate, null, 2) + '\n');
  // Findings targets (recorded scans, pins, examples) whose issuers are now all published move to the tracked source.
  const TP = join(ROOT, 'outreach/private/findings-targets.private.json'), TS = join(ROOT, 'apps/web/lib/findings-targets.source.json');
  if (existsSync(TP)) {
    const tp = JSON.parse(readFileSync(TP, 'utf8')), ts = JSON.parse(readFileSync(TS, 'utf8'));
    const pub = (e) => e.at(-2).every((w) => gate.issuers[w]?.published);
    let moved = 0;
    for (const k of Object.keys(tp)) { const go = tp[k].filter(pub); moved += go.length; ts[k] = [...(ts[k] ?? []), ...go]; tp[k] = tp[k].filter((e) => !pub(e)); }
    console.log(`${dry ? 'would move' : 'moved'} ${moved} findings target(s) to apps/web/lib/findings-targets.source.json`);
    if (!dry && moved) { writeFileSync(TS, JSON.stringify(ts, null, 1) + '\n'); writeFileSync(TP, JSON.stringify(tp, null, 1) + '\n'); }
  }
  if (!dry && priv.issuers[issuer]) {
    delete priv.issuers[issuer]; writeFileSync(PRIV, JSON.stringify(priv, null, 2) + '\n');
    console.log(`removed ${issuer} from outreach/private/unpublished-issuers.json: update the UNPUBLISHED_ISSUERS secret from that file`);
  }
  if (!dry) console.log('Next: npm run verify, then review git diff before committing.');
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/').replace(/^\//, '')}` || process.argv[1]?.endsWith('findings-restore.mjs')) {
  try { main(); } catch (e) { console.error(`findings:restore: ${e.message}`); process.exitCode = 1; }
}
