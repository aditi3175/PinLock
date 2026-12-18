// Deploy ONE long-lived vault-demo instance on testnet for the README and the
// web app, separate from replay runs (which make fresh contracts each time).
//
// End state, chosen so anyone can re-check it live at any time by simulation
// (no tx history needed, unlike the replay's tx hashes):
//   - vault-demo pinned to its token (SAC) and oracle (v1)
//   - one deposit accepted while pins matched
//   - the oracle then upgraded to v2 and NOT re-pinned
//   => check(token) = ok, check(oracle) = #7007 CodeChanged, deposit = #7007
//
//   npm run deploy:testnet
//
// Keys are throwaway, funded by Friendbot. The governance secret is saved to
// .stellar/persistent-testnet.json (gitignored) so the instance can be
// re-pinned or extended later. Testnet only; testnet resets wipe it.

import { Asset, Keypair, Operation, nativeToScVal, scValToNative } from '@stellar/stellar-sdk';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  OK, PASS, PROOFS, ROOT, UNIT, addr, call, classic, deploy, fmt, fund, i128, loadProofs,
  recorder, server, soroban, u64, upload, view, wasm,
} from './testnet-lib.mjs';

const DELAY = 86_400n; // 1 day: a realistic notice period

async function main() {
  if (loadProofs().persistent && !process.argv.includes('--replace')) {
    console.error('proofs/testnet.json already has a persistent instance. Pass --replace to deploy a new one.');
    process.exit(1);
  }
  const started = new Date().toISOString();
  const { steps, record } = recorder();
  const gov = Keypair.random();
  const user = Keypair.random();
  await Promise.all([fund(gov), fund(user)]);
  mkdirSync(join(ROOT, '.stellar'), { recursive: true });
  writeFileSync(join(ROOT, '.stellar/persistent-testnet.json'),
    JSON.stringify({ note: 'TESTNET throwaway keys for the persistent vault-demo', governance: gov.secret(), user: user.secret() }, null, 2));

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
  record('setup', 'deploy PLD asset contract (SAC)', await soroban(gov, Operation.createStellarAssetContract({ asset })), OK, token);
  record('setup', 'user trusts PLD', await classic(user, Operation.changeTrust({ asset })));
  record('setup', 'mint 1000 PLD to user', await soroban(gov, call(token, 'mint', addr(user.publicKey()), i128(1000n * UNIT))));
  const vault = await deploy(gov, vW.hash, [addr(gov.publicKey()), addr(token), addr(oracle.id), u64(DELAY)]);
  record('setup', `deploy vault-demo (delay ${DELAY}s)`, vault.res, OK, vault.id);
  record('setup', 'governance pins token + oracle', await soroban(gov, call(vault.id, 'pin_all')));

  const d = await soroban(user, call(vault.id, 'deposit', addr(user.publicKey()), i128(100n * UNIT)));
  record('1', 'deposit 100 PLD: accepted', d, OK, `value ${fmt(scValToNative(d.returnValue))}`);
  record('2', 'oracle upgraded to v2 (not re-pinned)', await soroban(gov, call(oracle.id, 'upgrade', nativeToScVal(oV2.hash))),
    OK, `rate now ${await view(gov, oracle.id, 'rate')}`);

  const latest = await server.getLatestLedger();
  const proofs = loadProofs();
  proofs.network = 'testnet';
  proofs.persistent = {
    date: started,
    ledger: latest.sequence,
    script: 'scripts/deploy-persistent.mjs',
    contracts: { vault_demo: vault.id, token_sac: token, oracle: oracle.id, governance: gov.publicKey() },
    accounts: { governance: gov.publicKey(), user: user.publicKey() },
    wasm: { oracle_v1: oV1.hash.toString('hex'), oracle_v2: oV2.hash.toString('hex'), vault_demo: vW.hash.toString('hex') },
    delay_seconds: Number(DELAY),
    state: 'oracle upgraded after pinning, never re-pinned',
    // Re-checked by simulation on every `npm run verify:live`, forever.
    live_checks: [
      { what: 'check(token): pin matches', fn: 'check', args: [{ address: token }], expected: OK },
      { what: 'check(oracle): code changed since pin', fn: 'check', args: [{ address: oracle.id }], expected: { outcome: 'failed', error: { code: 7007, name: 'CodeChanged' } } },
      { what: 'deposit is refused', fn: 'deposit', args: [{ address: user.publicKey() }, { i128: String(10n * UNIT) }], expected: { outcome: 'failed', error: { code: 7007, name: 'CodeChanged' } } },
    ],
    steps,
  };
  mkdirSync(join(ROOT, 'proofs'), { recursive: true });
  writeFileSync(PROOFS, JSON.stringify(proofs, null, 2) + '\n');
  console.log(`\npersistent vault-demo ${vault.id}\nWrote proofs/testnet.json (persistent). Governance key: .stellar/persistent-testnet.json (gitignored)`);
}

main().catch((e) => { console.error('\ndeploy failed:', e.message ?? e); process.exit(1); });
