// Full test suite of the Blend v2 fork (integrations/blend-v2). NOT part of
// `npm run verify` or CI: it needs its own toolchain (Rust 1.91 from its
// rust-toolchain.toml, stellar-cli 30+) and takes ~25 min.
//
//   npm run test:blend                 build the 3 Wasm, then cargo test natively
//   npm run test:blend -- --docker     tests in a rust:1.91 Linux container
//                                      (needed on Windows GNU, which can't link
//                                      the cdylib test builds)
//   npm run test:blend -- --from-log <file> --label <label> --command '...'
//                                      only parse an existing log
//   --label upstream|fork|integration  required: which entry this run records
//   --dry-run                          print what would be written; write nothing
//
// Writes proofs/blend-v2-tests.json under --label: passed/failed per test
// binary and totals, the tested git tree, and the command. docs/CLAIMS.md cites it.
// planWrite() only ever replaces the entry named by --label, and refuses a run
// that doesn't belong there (see LABELS).

import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT } from './testnet-lib.mjs';

const DIR = join(ROOT, 'integrations/blend-v2');
const OUT = join(ROOT, 'proofs/blend-v2-tests.json');
const argv = process.argv.slice(2);
const docker = argv.includes('--docker');
const li = argv.indexOf('--from-log');
const opt = (f) => (argv.indexOf(f) >= 0 ? argv[argv.indexOf(f) + 1] : null);
const label = opt('--label');
const dryRun = argv.includes('--dry-run');

/**
 * The entries of proofs/blend-v2-tests.json. `commit`: the entry must record
 * the tree of integrations/blend-v2 at that commit (fixed baselines); null: the
 * current integration, which may move but never onto another entry's tree.
 */
export const LABELS = {
  upstream: { what: 'upstream 0bf9b74d22 unchanged', commit: 'e1ead37' },
  fork: { what: 'the SDK-30 fork, before Pinlock', commit: '125938e' },
  integration: { what: 'the Pinlock-integrated fork', commit: null },
};

/**
 * Returns the file contents with `entry` recorded under `label`, or throws.
 * Every other entry is kept as it was. `treeAt(commit)` gives the tree of
 * integrations/blend-v2 at a commit.
 */
export function planWrite(all, label, entry, treeAt) {
  if (!label) throw new Error('--label is required (upstream, fork or integration)');
  const spec = LABELS[label];
  if (!spec) throw new Error(`unknown --label ${label}: use ${Object.keys(LABELS).join(', ')}`);
  if (spec.commit) {
    const want = treeAt(spec.commit);
    if (entry.tree !== want) throw new Error(`--label ${label} records ${spec.what} (tree ${want} at ${spec.commit}); this run tested tree ${entry.tree}: refusing to overwrite it`);
  }
  for (const [other, e] of Object.entries(all)) {
    if (other !== label && e?.tree === entry.tree) throw new Error(`tree ${entry.tree} is already recorded as "${other}"; refusing to record it as "${label}" too`);
  }
  return { ...all, [label]: { what: spec.what, ...entry } };
}
const jobs = opt('--jobs') ?? '2'; // --docker: lower both on a machine short of memory
const mem = opt('--memory') ?? '5g';

/** Per-binary results from `cargo test` output. */
export function parseCargoTest(log) {
  const suites = [];
  let cur = null;
  for (const line of log.split(/\r?\n/)) {
    const r = /^\s+Running (.+?) \((?:.*[\\/])?([^\\/)]+?)(?:-[0-9a-f]{16})?(?:\.exe)?\)/.exec(line);
    if (r) { cur = `${r[2]}: ${r[1]}`; continue; }
    const m = /^test result: (ok|FAILED)\. (\d+) passed; (\d+) failed; (\d+) ignored/.exec(line);
    if (m && cur) { suites.push({ suite: cur, passed: +m[2], failed: +m[3], ignored: +m[4] }); cur = null; }
  }
  const sum = (k) => suites.reduce((a, s) => a + s[k], 0);
  const compileErrors = (log.match(/^error(\[E\d+\])?: /gm) ?? []).length;
  return { suites, passed: sum('passed'), failed: sum('failed'), ignored: sum('ignored'), compile_errors: compileErrors };
}

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { cwd: DIR, encoding: 'utf8', maxBuffer: 1 << 28, ...opts });
  return (r.stdout ?? '') + (r.stderr ?? '');
}

function main() {
  // Fail before a 25-minute run, not after it.
  if (!label || !LABELS[label]) { console.error(`--label is required: ${Object.keys(LABELS).join(', ')}`); process.exitCode = 2; return; }
  let log, command;
  if (li >= 0) {
    log = readFileSync(argv[li + 1], 'utf8');
    command = opt('--command') ?? `parsed from ${argv[li + 1]}`;
  } else {
    // Integration tests import the optimized Wasm; build them first (host stellar-cli).
    for (const c of ['pool-factory', 'backstop', 'pool']) {
      console.log(`building ${c}.wasm`);
      execFileSync('stellar', ['contract', 'build', `--manifest-path=${c}/Cargo.toml`, '--out-dir=target/wasm32v1-none/optimized', '--optimize'], { cwd: DIR, stdio: 'inherit' });
    }
    const test = 'cargo test --all --tests --no-fail-fast';
    if (docker) {
      command = `docker run rust:1.91 (repo root mounted, CARGO_BUILD_JOBS=${jobs}, --memory=${mem}, no debug info) ${test}, on ${LABELS[label]?.what ?? label}; Wasm built with stellar contract build --optimize (stellar-cli 30.1.0)`;
      console.log(command, '(~25 min)');
      log = run('docker', ['run', '--rm', `--memory=${mem}`, '-v', `${ROOT}:/repo`, '-w', '/repo/integrations/blend-v2',
        '-e', 'CARGO_TARGET_DIR=/repo/integrations/blend-v2/target-linux', '-e', 'RUSTUP_TOOLCHAIN=1.91.1-x86_64-unknown-linux-gnu', '-e', `CARGO_BUILD_JOBS=${jobs}`, '-e', 'CARGO_PROFILE_DEV_DEBUG=0', '-e', 'CARGO_PROFILE_TEST_DEBUG=0',
        'rust:1.91', 'bash', '-c', `${test} 2>&1`], { env: { ...process.env, MSYS_NO_PATHCONV: '1' } });
    } else {
      command = test;
      console.log(command, '(~25 min)');
      log = run('cargo', ['test', '--all', '--tests', '--no-fail-fast']);
    }
  }

  const res = parseCargoTest(log);
  // Git tree of integrations/blend-v2 as staged/committed (same as `git rev-parse <commit>:integrations/blend-v2`).
  const tree = opt('--tree') ?? execFileSync('git', ['write-tree', '--prefix=integrations/blend-v2/'], { cwd: ROOT, encoding: 'utf8' }).trim();
  const all = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : {};
  const treeAt = (c) => execFileSync('git', ['rev-parse', `${c}:integrations/blend-v2`], { cwd: ROOT, encoding: 'utf8' }).trim();
  const entry = { recorded: new Date().toISOString(), command, tree, total: res.passed + res.failed, ...res };
  let next;
  try { next = planWrite(all, label, entry, treeAt); }
  catch (e) { console.error(`\nNot written: ${e.message}`); process.exitCode = 1; return; }
  if (dryRun) console.log(`\n--dry-run: would write "${label}" (tree ${tree}); other entries unchanged`);
  else writeFileSync(OUT, JSON.stringify(next, null, 2) + '\n');
  for (const s of res.suites) console.log(`  ${s.failed ? 'FAIL' : 'ok  '} ${String(s.passed).padStart(4)}/${s.passed + s.failed}  ${s.suite}`);
  console.log(`\nBlend v2 ${label}: ${res.passed}/${res.passed + res.failed} passed, ${res.failed} failed, ${res.compile_errors} compile errors -> proofs/blend-v2-tests.json`);
  process.exitCode = res.failed || res.compile_errors ? 1 : 0;
}

// Run only when invoked directly (importing it for parseCargoTest must not start a 25-min build).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
