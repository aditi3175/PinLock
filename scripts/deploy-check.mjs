// Pinlock check (GitHub Action) demo on testnet, in two phases so the
// example workflow can run between them:
//
//   npm run deploy:testnet:check -- setup
//     deploys oracle (v1), a PLD asset contract and a vault-demo that pins
//     both, and writes the baseline .github/pinlock/check-demo.json with the
//     same CLI the action runs. Commit it, then run the pinlock-check
//     workflow: it PASSES.
//
//   npm run deploy:testnet:check -- change
//     two real on-chain changes: the oracle is upgraded (v1 -> v2) and the
//     asset's admin is moved to a new account. Run the workflow again: it
//     FAILS, listing both. verify:live then shows the vault refusing too.
//
// Keys are throwaway, funded by Friendbot; secrets go to
// .stellar/check-testnet.json (gitignored). Testnet only.

import { Asset, Keypair, Operation, nativeToScVal } from "@stellar/stellar-sdk";
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  OK, PASS, PROOFS, ROOT, UNIT, addr, call, classic, deploy, fund, i128, loadProofs, recorder, refused, server, soroban, u64, upload, wasm,
} from './testnet-lib.mjs';

const DELAY = 3_600n;
const KEY = 'check';
const BASELINE = '.github/pinlock/check-demo.json';
const KEYS = join(ROOT, '.stellar/check-testnet.json');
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
  log(`Pinlock check demo: setup  ${started}\n`);
  const { steps, record } = recorder();
  const gov = Keypair.random();
  const user = Keypair.random();
  await Promise.all([fund(gov), fund(user)]);
  mkdirSync(join(ROOT, '.stellar'), { recursive: true });
  writeFileSync(KEYS, JSON.stringify({ note: 'TESTNET throwaway keys for the Pinlock check demo', governance: gov.secret(), user: user.secret() }, null, 2));

  const oV1 = await upload(gov, wasm('contracts/fixtures/wasm/dep_v1.wasm'));
  record('setup', 'upload oracle v1 code', oV1.res);
  const oV2 = await upload(gov, wasm('contracts/fixtures/wasm/dep_v2.wasm'));
  record('setup', 'upload oracle v2 code', oV2.res);
  const vW = await upload(gov, wasm('target/out/vault_demo.wasm'));
  record('setup', 'upload vault-demo code', vW.res);
  const oracle = await deploy(gov, oV1.hash);
  record('setup', 'deploy oracle (v1)', oracle.res, OK, oracle.id);
  const asset = new Asset('PLD', gov.publicKey());
  const token = asset.contractId(PASS);
  record('setup', 'deploy PLD asset contract (SAC), admin = governance account', await soroban(gov, Operation.createStellarAssetContract({ asset })), OK, token);
  record('setup', 'user trusts PLD', await classic(user, Operation.changeTrust({ asset })));
  record('setup', 'mint 1000 PLD to user', await soroban(gov, call(token, 'mint', addr(user.publicKey()), i128(1000n * UNIT))));
  const vault = await deploy(gov, vW.hash, [addr(gov.publicKey()), addr(token), addr(oracle.id), u64(DELAY)]);
  record('setup', `deploy vault-demo (delay ${DELAY}s)`, vault.res, OK, vault.id);
  record('setup', 'governance pins token', await soroban(gov, call(vault.id, 'pin', addr(token))));
  record('setup', 'governance pins oracle', await soroban(gov, call(vault.id, 'pin', addr(oracle.id))));
  record('setup', 'deposit 100 PLD: accepted', await soroban(user, call(vault.id, 'deposit', addr(user.publicKey()), i128(100n * UNIT))));

  log('\nBaseline');
  scanBaseline(vault.id);

  const latest = await server.getLatestLedger();
  const proofs = loadProofs();
  proofs[KEY] = {
    date: started,
    ledger: latest.sequence,
    script: 'scripts/deploy-check.mjs',
    contracts: { vault_demo: vault.id, token_sac: token, oracle: oracle.id, governance: gov.publicKey() },
    accounts: { governance: gov.publicKey(), user: user.publicKey() },
    wasm: { oracle_v1: oV1.hash.toString('hex'), oracle_v2: oV2.hash.toString('hex'), vault_demo: vW.hash.toString('hex') },
    baseline: BASELINE,
    state: 'setup: baseline taken, nothing changed yet',
    workflow_runs: {},
    live_checks: [
      { what: 'check(oracle): pin matches', fn: 'check', args: [{ address: oracle.id }], expected: OK },
      { what: 'check(token): pin matches', fn: 'check', args: [{ address: token }], expected: OK },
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
  const newAdmin = Keypair.random();
  log(`Pinlock check demo: change  ${new Date().toISOString()}\n`);
  const { steps, record } = recorder();
  record('change', 'oracle upgraded to v2', await soroban(gov, call(p.contracts.oracle, 'upgrade', nativeToScVal(Buffer.from(p.wasm.oracle_v2, 'hex')))));
  record('change', 'PLD admin moved to a new account (set_admin)', await soroban(gov, call(p.contracts.token_sac, 'set_admin', addr(newAdmin.publicKey()))), OK, newAdmin.publicKey());
  const latest = await server.getLatestLedger();
  p.changed = { date: new Date().toISOString(), ledger: latest.sequence, new_admin: newAdmin.publicKey() };
  p.state = 'changed: oracle upgraded to v2 and PLD admin moved; never re-pinned';
  p.steps = [...p.steps, ...steps];
  p.live_checks = [
    { what: 'check(oracle): REFUSED, code changed', fn: 'check', args: [{ address: p.contracts.oracle }], expected: refused(7007) },
    // The new admin is a fresh account that doesn't exist on the ledger, so
    // Pinlock refuses with Missing (7005) before comparing admins (INTEGRATE,
    // error 7005; test r8_sac_admin_moved_to_an_account_not_on_the_ledger_refused_as_missing).
    { what: 'check(token): REFUSED, its new admin does not resolve on the ledger (Missing)', fn: 'check', args: [{ address: p.contracts.token_sac }], expected: refused(7005) },
  ];
  writeFileSync(PROOFS, JSON.stringify(proofs, null, 2) + '\n');
  log(`\nWrote proofs/testnet.json (${KEY}). Run the pinlock-check workflow again: it should fail with 2 changes.`);
}


if (phase === 'setup') setup().catch((e) => { console.error('\nsetup failed:', e.message ?? e); process.exit(1); });
else if (phase === 'change') change().catch((e) => { console.error('\nchange failed:', e.message ?? e); process.exit(1); });
else { console.error('usage: node scripts/deploy-check.mjs setup|change'); process.exit(2); }
