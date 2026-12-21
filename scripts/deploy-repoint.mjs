// Re-point detection demo on testnet, in two phases so the pinlock-check
// workflow can run between them:
//
//   npm run deploy:testnet:repoint -- setup
//     deploys source A (rate 100), source B (rate 105, a different contract),
//     a relay with an admin-only set_source pointing at A, a PLD asset
//     contract and a vault-demo whose oracle is the relay. Governance pins
//     the token, the relay and source A. Writes the baseline
//     .github/pinlock/repoint-demo.json with the same CLI the action runs.
//     Commit it, then run the workflow: it PASSES.
//
//   npm run deploy:testnet:repoint -- change
//     one real on-chain change: relay.set_source(B). No code changes. Run the
//     workflow again: it FAILS, naming the re-point. verify:live then shows
//     the on-chain side: every pin still matches and a deposit is accepted,
//     priced at B's rate (105).
//
// Keys are throwaway, funded by Friendbot; secrets go to
// .stellar/repoint-testnet.json (gitignored). Testnet only.

import { Asset, Keypair, Operation, nativeToScVal } from "@stellar/stellar-sdk";
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  OK, PASS, PROOFS, ROOT, UNIT, addr, call, classic, deploy, fund, i128, loadProofs, recorder, refused, server, soroban, u64, upload, wasm,
} from './testnet-lib.mjs';

const DELAY = 3_600n;
const KEY = 'repoint';
const BASELINE = '.github/pinlock/repoint-demo.json';
const KEYS = join(ROOT, '.stellar/repoint-testnet.json');
const log = (...a) => console.log(...a);
const phase = process.argv[2];

function scanBaseline(vault) {
  // The exact command the action runs, with --update to write the file.
  const out = execFileSync(process.execPath, ['--import', 'tsx', 'packages/core/src/cli.ts', '--pins', '--testnet', '--baseline', BASELINE, '--update', vault], { cwd: ROOT, encoding: 'utf8' });
  log(out.trim());
}

async function setup() {
  if (loadProofs()[KEY] && !process.argv.includes('--replace')) {
    console.error(`proofs/testnet.json already has a ${KEY} instance. Pass --replace to deploy a new one.`);
    process.exit(1);
  }
  const started = new Date().toISOString();
  log(`Re-point demo: setup  ${started}\n`);
  const { steps, record } = recorder();
  const gov = Keypair.random();
  const user = Keypair.random();
  await Promise.all([fund(gov), fund(user)]);
  mkdirSync(join(ROOT, '.stellar'), { recursive: true });
  writeFileSync(KEYS, JSON.stringify({ note: 'TESTNET throwaway keys for the re-point demo', governance: gov.secret(), user: user.secret() }, null, 2));

  const sV1 = await upload(gov, wasm('contracts/fixtures/wasm/dep_v1.wasm'));
  record('setup', 'upload source code (rate 100)', sV1.res);
  const sV2 = await upload(gov, wasm('contracts/fixtures/wasm/dep_v2.wasm'));
  record('setup', 'upload source code (rate 105)', sV2.res);
  const rW = await upload(gov, wasm('contracts/fixtures/wasm/setrelay.wasm'));
  record('setup', 'upload relay-with-setter code', rW.res);
  const vW = await upload(gov, wasm('target/out/vault_demo.wasm'));
  record('setup', 'upload vault-demo code', vW.res);
  const a = await deploy(gov, sV1.hash);
  record('setup', 'deploy source A (rate 100)', a.res, OK, a.id);
  const b = await deploy(gov, sV2.hash);
  record('setup', 'deploy source B (rate 105), not used yet', b.res, OK, b.id);
  const relay = await deploy(gov, rW.hash, [addr(gov.publicKey()), addr(a.id)]);
  record('setup', 'deploy relay (admin = governance, source = A)', relay.res, OK, relay.id);
  const asset = new Asset('PLD', gov.publicKey());
  const token = asset.contractId(PASS);
  record('setup', 'deploy PLD asset contract (SAC), admin = governance account', await soroban(gov, Operation.createStellarAssetContract({ asset })), OK, token);
  record('setup', 'user trusts PLD', await classic(user, Operation.changeTrust({ asset })));
  record('setup', 'mint 1000 PLD to user', await soroban(gov, call(token, 'mint', addr(user.publicKey()), i128(1000n * UNIT))));
  const vault = await deploy(gov, vW.hash, [addr(gov.publicKey()), addr(token), addr(relay.id), u64(DELAY)]);
  record('setup', `deploy vault-demo (oracle = relay, delay ${DELAY}s)`, vault.res, OK, vault.id);
  record('setup', 'governance pins token', await soroban(gov, call(vault.id, 'pin', addr(token))));
  record('setup', 'governance pins relay', await soroban(gov, call(vault.id, 'pin', addr(relay.id))));
  record('setup', 'governance pins source A (indirect)', await soroban(gov, call(vault.id, 'pin', addr(a.id))));
  record('setup', 'deposit 100 PLD: accepted (100 shares at rate 100)', await soroban(user, call(vault.id, 'deposit', addr(user.publicKey()), i128(100n * UNIT))));

  log('\nBaseline');
  scanBaseline(vault.id);

  const latest = await server.getLatestLedger();
  const proofs = loadProofs();
  proofs[KEY] = {
    date: started,
    ledger: latest.sequence,
    script: 'scripts/deploy-repoint.mjs',
    contracts: { vault_demo: vault.id, token_sac: token, relay: relay.id, source_a: a.id, source_b: b.id },
    accounts: { governance: gov.publicKey(), user: user.publicKey() },
    wasm: { source_v1: sV1.hash.toString('hex'), source_v2: sV2.hash.toString('hex'), setrelay: rW.hash.toString('hex'), vault_demo: vW.hash.toString('hex') },
    baseline: BASELINE,
    state: 'setup: baseline taken, relay points at source A',
    workflow_runs: {},
    live_checks: [
      { what: 'relay.rate() = 100 (source A)', contract: relay.id, fn: 'rate', args: [], expected: { outcome: 'success', value: '100' } },
      { what: 'check(relay): pin matches', fn: 'check', args: [{ address: relay.id }], expected: OK },
      { what: 'check(source A): pin matches', fn: 'check', args: [{ address: a.id }], expected: OK },
    ],
    steps,
  };
  writeFileSync(PROOFS, JSON.stringify(proofs, null, 2) + '\n');
  log(`\n${KEY}: vault-demo ${vault.id}\nWrote proofs/testnet.json (${KEY}) and ${BASELINE}. Commit both, then run the pinlock-check workflow.`);
}

async function change() {
  const proofs = loadProofs();
  const p = proofs[KEY];
  if (!p || !existsSync(KEYS)) throw new Error('run the setup phase first');
  if (p.changed) throw new Error('the change phase already ran');
  const k = JSON.parse(readFileSync(KEYS, 'utf8'));
  const gov = Keypair.fromSecret(k.governance);
  log(`Re-point demo: change  ${new Date().toISOString()}\n`);
  const { steps, record } = recorder();
  record('change', 'relay re-pointed to source B (set_source); no code changed', await soroban(gov, call(p.contracts.relay, 'set_source', addr(p.contracts.source_b))));
  const latest = await server.getLatestLedger();
  p.changed = { date: new Date().toISOString(), ledger: latest.sequence };
  p.state = 'changed: relay re-pointed from source A to source B; pins unchanged';
  p.steps = [...p.steps, ...steps];
  p.live_checks = [
    { what: 'relay.rate() = 105 (now source B)', contract: p.contracts.relay, fn: 'rate', args: [], expected: { outcome: 'success', value: '105' } },
    { what: 'check(relay): pin still matches (its code did not change)', fn: 'check', args: [{ address: p.contracts.relay }], expected: OK },
    { what: 'check(source A): pin still matches (A is no longer called)', fn: 'check', args: [{ address: p.contracts.source_a }], expected: OK },
    { what: 'deposit 100 PLD: accepted by every pin, priced at B\'s rate (105 shares)', fn: 'deposit', args: [{ address: p.accounts.user }, { i128: String(100n * UNIT) }], expected: { outcome: 'success', value: String(105n * UNIT) } },
  ];
  writeFileSync(PROOFS, JSON.stringify(proofs, null, 2) + '\n');
  log(`\nWrote proofs/testnet.json (${KEY}). Run the pinlock-check workflow again: it should fail naming the re-point.`);
}


if (phase === 'setup') setup().catch((e) => { console.error('\nsetup failed:', e.message ?? e); process.exit(1); });
else if (phase === 'change') change().catch((e) => { console.error('\nchange failed:', e.message ?? e); process.exit(1); });
else { console.error('usage: node scripts/deploy-repoint.mjs setup|change'); process.exit(2); }
