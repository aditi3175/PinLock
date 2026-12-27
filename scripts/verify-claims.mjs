// verify:claims: every row of docs/CLAIMS.md must have evidence, and every
// piece of evidence must exist (tests, proofs, files, numbers).
//
//   npm run verify:claims            offline (part of `npm run verify`)
//   npm run verify:claims -- --live  also fetch each url: (HTTP 200)
//
// Exit 1 on any failure, naming the claim and the missing evidence.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const LIVE = process.argv.includes('--live');
// Some evidence (commits, diffs, the tested Blend tree, tracked-file greps) needs
// the repo's full git history. From a ZIP download or a shallow clone it is
// skipped and reported, not failed.
const gitOut = (args) => spawnSync('git', args, { cwd: ROOT, encoding: 'utf8' });
const HISTORY = (() => {
  const w = gitOut(['rev-parse', '--is-inside-work-tree']);
  if (w.status !== 0 || w.stdout.trim() !== 'true') return 'no git repository (ZIP download?)';
  return gitOut(['rev-parse', '--is-shallow-repository']).stdout.trim() === 'true' ? 'shallow clone' : null;
})();
const GIT_KINDS = new Set(['absentgit', 'blendtree', 'gitdiff', 'commit']);
const SKIP = Symbol('skip');
const skipped = new Map(); // claim id -> count
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const json = (p) => JSON.parse(read(p));

// ------------------------------------------------------------ parse the ledger
const rows = [];
for (const line of read('docs/CLAIMS.md').split(/\r?\n/)) {
  const m = /^\|\s*([A-Z]\d+)\s*\|(.*)\|\s*$/.exec(line);
  if (!m) continue;
  const cells = m[2].split(/(?<!\\)\|/).map((c) => c.trim());
  if (cells.length < 4) continue;
  // An unescaped | inside a cell shifts the columns, so later evidence would go unchecked: refuse such rows.
  if (cells.length !== 4) { console.error(`verify:claims: ${m[1]} has ${cells.length} columns after the ID, expected 4 (escape | as \\|)`); process.exit(1); }
  const [claim, where, evidence] = cells;
  const tokens = [...evidence.matchAll(/`([^`]+)`/g)].map((x) => x[1]);
  rows.push({ id: m[1], claim, where, tokens });
}

// ------------------------------------------------------------ helpers
const proofs = json('proofs/testnet.json');
const agg = existsSync(join(ROOT, 'proofs/mainnet-pins.json')) ? json('proofs/mainnet-pins.json') : null;
const pkg = json('package.json');

function at(obj, path) {
  let v = obj;
  for (const part of path.match(/[^.[\]]+/g) ?? []) {
    if (v === null || typeof v !== 'object' || !(part in v)) return { found: false };
    v = v[part];
  }
  return { found: true, v };
}
const eq = (v, want) => String(v) === want;

const rustTests = (crate) => read(`contracts/${crate}/src/test.rs`);
function rustTestExists(crate, name) {
  return new RegExp(`#\\[test\\][\\s\\S]{0,200}?fn ${name}\\s*\\(`).test(rustTests(crate));
}
function walk(dir) {
  if (!statSync(join(ROOT, dir)).isDirectory()) return [dir]; // a single file
  const out = [];
  for (const f of readdirSync(join(ROOT, dir))) {
    const p = join(dir, f);
    if (statSync(join(ROOT, p)).isDirectory()) out.push(...walk(p)); else out.push(p);
  }
  return out;
}

let scanCount = null;
function scanTests() {
  if (scanCount === null) {
    const files = readdirSync(join(ROOT, 'packages/core/test')).filter((f) => f.endsWith('.test.ts')).map((f) => `test/${f}`);
    let out;
    try {
      out = execFileSync('node', ['--import', 'tsx', '--test', '--test-reporter=tap', ...files],
        { cwd: join(ROOT, 'packages/core'), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (e) { out = String(e.stdout ?? ''); }
    scanCount = Number(/^# pass (\d+)/m.exec(out)?.[1] ?? NaN);
  }
  return scanCount;
}

const CALC = {
  sac_assets: () => json('research/sac.json').length,
  sac_deployed: () => json('research/sac.json').filter((a) => a.deployed).length,
  archive_failed: () => Object.values(json('proofs/tx-archive.json').txs).filter((t) => t.status === 'FAILED').length,
  sac_admin_contract: () => json('research/sac.json').filter((a) => a.deployed && typeof a.admin === 'string' && a.admin.startsWith('C') && a.admin !== a.issuer).length,
};

async function check(tok) {
  if (tok === 'unproven') return null;
  const i = tok.indexOf(':');
  const kind = tok.slice(0, i), arg = tok.slice(i + 1);
  switch (kind) {
    case 'test': {
      const [crate, name] = arg.split('::');
      return rustTestExists(crate, name) ? null : `no #[test] fn ${name} in contracts/${crate}`;
    }
    case 'ts': {
      const j = arg.indexOf(':');
      const file = arg.slice(0, j), title = arg.slice(j + 1);
      const src = read(`packages/core/test/${file}`);
      return src.includes(`it('${title}`) || src.includes(`it("${title}`) ? null : `no test "${title}" in packages/core/test/${file}`;
    }
    case 'count': {
      const [suite, n] = arg.split('=');
      const got = suite === 'scan' ? scanTests() : (rustTests(suite).match(/#\[test\]/g) ?? []).length;
      return got === Number(n) ? null : `${suite} has ${got} tests, ledger says ${n}`;
    }
    case 'proof': case 'agg': {
      const src = kind === 'proof' ? proofs : agg;
      if (!src) return 'proofs/mainnet-pins.json missing';
      const [path, want] = arg.split('=');
      const r = at(src, path);
      if (!r.found) return `${kind === 'proof' ? 'proofs/testnet.json' : 'proofs/mainnet-pins.json'} has no ${path}`;
      return want === undefined || eq(r.v, want) ? null : `${path} is ${JSON.stringify(r.v)}, ledger says ${want}`;
    }
    case 'calc': {
      const [name, want] = arg.split('=');
      if (!CALC[name]) return `unknown calc ${name}`;
      const got = CALC[name]();
      return eq(got, want) ? null : `${name} recomputes to ${got}, ledger says ${want}`;
    }
    case 'file': return existsSync(join(ROOT, arg)) ? null : `missing file ${arg}`;
    case 'grep': {
      const j = arg.indexOf(':');
      const file = arg.slice(0, j), text = arg.slice(j + 1);
      if (!existsSync(join(ROOT, file))) return `missing file ${file}`;
      return read(file).includes(text) ? null : `${file} doesn't contain "${text}"`;
    }
    case 'absent': {
      const j = arg.indexOf(':');
      const dir = arg.slice(0, j), text = arg.slice(j + 1);
      const hit = walk(dir).find((f) => read(f).includes(text));
      return hit ? `${hit} contains "${text}"` : null;
    }
    case 'absentgit': { // <dir>:<text>, case-insensitive, over git-tracked files only (skips build output)
      const j = arg.indexOf(':');
      const dir = arg.slice(0, j), text = arg.slice(j + 1);
      const r = spawnSync('git', ['grep', '-I', '-i', '-l', '-F', text, '--', dir], { cwd: ROOT, encoding: 'utf8' });
      if (r.status === 0) return `tracked files in ${dir} contain "${text}": ${r.stdout.trim().split('\n').join(', ')}`;
      return r.status === 1 ? null : `git grep failed: ${r.stderr}`;
    }
    case 'npm': return pkg.scripts?.[arg] ? null : `no npm script ${arg}`;
    case 'blend': { // proofs/blend-v2-tests.json (npm run test:blend)
      if (!existsSync(join(ROOT, 'proofs/blend-v2-tests.json'))) return 'proofs/blend-v2-tests.json missing';
      const [path, want] = arg.split('=');
      const r = at(json('proofs/blend-v2-tests.json'), path);
      if (!r.found) return `proofs/blend-v2-tests.json has no ${path}`;
      return want === undefined || eq(r.v, want) ? null : `${path} is ${JSON.stringify(r.v)}, ledger says ${want}`;
    }
    case 'blendtree': { // <label>@<commit>: the tested tree is that commit's integrations/blend-v2
      const [label, commit] = arg.split('@');
      const tested = at(json('proofs/blend-v2-tests.json'), `${label}.tree`);
      let tree;
      try { tree = execFileSync('git', ['rev-parse', `${commit}:integrations/blend-v2`], { cwd: ROOT, encoding: 'utf8' }).trim(); }
      catch { return `no commit ${commit} with integrations/blend-v2`; }
      return tested.found && tested.v === tree ? null : `${label} was tested on tree ${tested.v}, ${commit} has ${tree}`;
    }
    case 'gitdiff': { // <from>..<to> <pathspec...>=+A -D (git diff --shortstat)
      const [spec, want] = arg.split('=');
      const [range, ...paths] = spec.trim().split(/\s+/);
      let out;
      try { out = execFileSync('git', ['diff', '--shortstat', range, '--', ...paths], { cwd: ROOT, encoding: 'utf8' }); }
      catch { return `git diff ${range} failed`; }
      const ins = +(/(\d+) insertion/.exec(out)?.[1] ?? 0), del = +(/(\d+) deletion/.exec(out)?.[1] ?? 0);
      return `+${ins} -${del}` === want.trim() ? null : `git diff ${spec.trim()} is +${ins} -${del}, ledger says ${want}`;
    }
    case 'commit':
      try { execFileSync('git', ['cat-file', '-e', `${arg}^{commit}`], { cwd: ROOT, stdio: 'ignore' }); return null; }
      catch { return `no commit ${arg}`; }
    case 'url': {
      if (!LIVE) return null;
      try {
        const r = await fetch(arg, { redirect: 'follow', signal: AbortSignal.timeout(20_000) });
        if (r.status === 404 && /^https:\/\/github\.com\/aditi3175\/PinLock\b/.test(arg)) { pending.push(arg); return null; }
        return r.ok ? null : `${arg} returned ${r.status}`;
      } catch (e) { return `${arg}: ${e.message}`; }
    }
    default: return `unknown evidence kind "${kind}"`;
  }
}

// ------------------------------------------------------------ run
let failures = 0;
const pending = [];
const ids = new Set();
for (const r of rows) {
  const problems = [];
  if (ids.has(r.id)) problems.push('duplicate id');
  ids.add(r.id);
  if (!r.tokens.length) problems.push('no evidence');
  if (r.tokens.includes('unproven') && !/unproven/i.test(r.claim)) problems.push('evidence says unproven but the claim isn\'t labelled "unproven"');
  for (const t of r.tokens) {
    if (HISTORY && GIT_KINDS.has(t.slice(0, t.indexOf(':')))) { skipped.set(r.id, (skipped.get(r.id) ?? 0) + 1); continue; }
    const p = await check(t); if (p) problems.push(p);
  }
  if (problems.length) { failures++; console.log(`FAIL ${r.id}  ${r.claim.slice(0, 90)}`); for (const p of problems) console.log(`       - ${p}`); }
}
// Release notes cite claim rows as [L1, L2] or [L8–L12]: every cited ID must exist.
for (const f of readdirSync(join(ROOT, 'docs')).filter((n) => /^RELEASE_.*\.md$/.test(n))) {
  const cited = new Set();
  for (const [, inner] of read(`docs/${f}`).matchAll(/\[([A-Z]\d+(?:\s*[,–-]\s*[A-Z]\d+)*)\]/g)) {
    for (const part of inner.split(/\s*,\s*/)) {
      const r = part.match(/^([A-Z])(\d+)(?:\s*[–-]\s*\1(\d+))?$/);
      if (!r) { cited.add(part); continue; }
      for (let n = +r[2]; n <= +(r[3] ?? r[2]); n++) cited.add(`${r[1]}${n}`);
    }
  }
  const missing = [...cited].filter((x) => !ids.has(x));
  if (missing.length) { failures++; console.log(`FAIL docs/${f} cites claim IDs not in CLAIMS.md: ${missing.join(', ')}`); }
}
// README: every claim it links (/proof/#ID) exists and lists README in its Where column, and every number in
// its evidence table (between <!-- evidence:start --> and <!-- evidence:end -->) appears in a claim that row
// cites, the way the site takes its numbers from claim rows. A row that cites no claim and counts claims
// must equal the number of rows in this ledger.
{
  const readme = read('README.md');
  const byId = new Map(rows.map((r) => [r.id, r]));
  const bad = [];
  const linked = [...new Set([...readme.matchAll(/\/proof\/#([A-Z]\d+)\b/g)].map((m) => m[1]))];
  for (const id of linked) {
    if (!byId.has(id)) bad.push(`links claim ${id}, which is not in CLAIMS.md`);
    else if (!/\bREADME\b/.test(byId.get(id).where)) bad.push(`links claim ${id}, whose Where column doesn't list README`);
  }
  const table = /<!-- evidence:start -->([\s\S]*?)<!-- evidence:end -->/.exec(readme);
  let checkedRows = 0;
  if (!table) bad.push('no evidence table (<!-- evidence:start --> … <!-- evidence:end -->)');
  else for (const line of table[1].split(/\r?\n/)) {
    const cells = line.split('|').slice(1, -1).map((c) => c.trim());
    if (cells.length < 2 || /^-+$/.test(cells[0]) || cells[0] === 'What') continue;
    checkedRows++;
    const what = cells[0].replace(/\[([^\]]*)\]\([^)]*\)/g, '$1'); // link text only: URLs hold hashes, not claims
    const ids = [...cells[1].matchAll(/\/proof\/#([A-Z]\d+)\b/g)].map((m) => m[1]);
    const nums = what.match(/(?<![\w.])[+−-]?\d(?:[\d,]*\d)?(?:\.\d+)?%?/g) ?? []; // not the 2 of "v2"
    if (!ids.length) {
      for (const n of nums) if (Number(n.replace(/,/g, '')) !== rows.length) bad.push(`evidence row "${what.slice(0, 50)}": ${n} is not the number of claims (${rows.length})`);
      continue;
    }
    const text = ids.map((id) => byId.get(id)?.claim ?? '').join(' ');
    for (const n of nums) if (!text.includes(n)) bad.push(`evidence row "${what.slice(0, 50)}": ${n} is not in ${ids.join(', ')}`);
  }
  if (bad.length) { failures++; console.log(`FAIL README.md\n       - ${bad.join('\n       - ')}`); }
  else console.log(`README: ${linked.length} linked claims, each listing README; ${checkedRows} evidence rows, every number from its claims`);
}
const nTokens = rows.reduce((a, r) => a + r.tokens.length, 0);
console.log(`verify:claims: ${rows.length} claims, ${nTokens} pieces of evidence${LIVE ? ' (urls fetched)' : ' (urls not fetched; use --live)'}: ${failures ? `${failures} FAILED` : 'all present'}`);
for (const u of pending) console.log(`pending: ${u} (404 while the repo is private; re-check once public)`);
if (skipped.size) {
  const n = [...skipped.values()].reduce((a, b) => a + b, 0);
  console.log(`skipped: ${n} pieces of evidence in ${skipped.size} claims (${[...skipped.keys()].join(', ')}) need git history (${HISTORY}): clone the repo with git clone (not --depth 1) to check them too.`);
}
process.exit(failures ? 1 : 0);
