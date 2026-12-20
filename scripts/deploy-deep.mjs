// Deep dependency on testnet (A -> B -> C), as a recorded run AND a permanent
// instance that `npm run verify:live` re-proves by simulation at any time.
//
//   A = vault-demo           deposit() guarded by pinlock::require_pinned
//   B = relay (oracle)       IMMUTABLE: no upgrade fn; reads its rate from C
//   C = source               upgradeable (dep fixture: v1 rate 100, v2 rate 105)
//
// Governance pins the token and the oracle (pin_all) and C as an indirect pin.
// Then C is upgraded. B's code hash does not change and check(B) still passes,
// but a deposit signed before the upgrade is submitted and REFUSED on-chain
// with #7007, because the pinned C changed. C is never re-pinned, so the
// refusal stays provable by simulation.
//
//   npm run deploy:testnet:deep         (builds vault-demo first)
//
// Keys are throwaway, funded by Friendbot; the governance secret goes to
// .stellar/deep-testnet.json (gitignored). Testnet only.

import { Asset, Keypair, Operation, nativeToScVal, rpc, scValToNative } from '@stellar/stellar-sdk';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  HORIZON_URL, OK, PASS, PINLOCK_ERRORS, PROOFS, ROOT, UNIT, addr, build, call, classic, codeFromTx, deploy, fmt, fund,
  i128, loadProofs, recorder, refused, send, server, simErrorCode, simulate, sleep, soroban, u64, upload, view, wasm,
} from './testnet-lib.mjs';

const DELAY = 86_400n;
const KEY = 'persistent_deep';
const log = (...a) => console.log(...a);

/** CPU instruction limit + resource fee simulation sets for a call (what the signed tx declares). */
async function cost(source, op) {
  const sim = await simulate(source, op);
  if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  const r = sim.transactionData.build().resources;
  return {
    cpu_instructions_declared: Number(r.instructions),
    disk_read_bytes: Number(r.disk_read_bytes ?? r.diskReadBytes ?? 0),
    write_bytes: Number(r.write_bytes ?? r.writeBytes ?? 0),
    min_resource_fee_stroops: Number(sim.minResourceFee),
  };
}

/** Fee actually charged for a tx, from Horizon (retries while it ingests). */
async function feeCharged(hash) {
  for (let i = 0; i < 20; i++) {
    const r = await fetch(`${HORIZON_URL}/transactions/${hash}`);
    if (r.ok) { const j = await r.json(); return { fee_charged_stroops: Number(j.fee_charged), max_fee_stroops: Number(j.max_fee) }; }
    await sleep(1500);
  }
  return null;
}

async function main() {
  if (loadProofs()[KEY] && !process.argv.includes('--replace')) {
    console.error(`proofs/testnet.json already has a ${KEY} instance. Pass --replace to deploy a new one.`);
    process.exit(1);
  }
  const started = new Date().toISOString();
  log(`Pinlock deep-dependency run  ${started}\n`);
  const { steps, record } = recorder();
  const gov = Keypair.random();
  const user = Keypair.random();
  await Promise.all([fund(gov), fund(user)]);
  mkdirSync(join(ROOT, '.stellar'), { recursive: true });
  writeFileSync(join(ROOT, '.stellar/deep-testnet.json'),
    JSON.stringify({ note: 'TESTNET throwaway keys for the deep-dependency vault-demo', governance: gov.secret(), user: user.secret() }, null, 2));

  log('Setup');
  const cV1 = await upload(gov, wasm('contracts/fixtures/wasm/dep_v1.wasm'));
  record('setup', 'upload source (C) v1 code', cV1.res);
  const cV2 = await upload(gov, wasm('contracts/fixtures/wasm/dep_v2.wasm'));
  record('setup', 'upload source (C) v2 code', cV2.res);
  const bW = await upload(gov, wasm('contracts/fixtures/wasm/relay.wasm'));
  record('setup', 'upload relay (B) code', bW.res);
  const vW = await upload(gov, wasm('target/out/vault_demo.wasm'));
  record('setup', 'upload vault-demo (A) code', vW.res);
  const source = await deploy(gov, cV1.hash);
  record('setup', 'deploy source C (v1, rate 100, upgradeable)', source.res, OK, source.id);
  const relay = await deploy(gov, bW.hash, [addr(source.id)]);
  record('setup', 'deploy relay B (immutable, reads C)', relay.res, OK, relay.id);
  const asset = new Asset('PLD', gov.publicKey());
  const token = asset.contractId(PASS);
  record('setup', 'deploy PLD asset contract (SAC)', await soroban(gov, Operation.createStellarAssetContract({ asset })), OK, token);
  record('setup', 'user trusts PLD', await classic(user, Operation.changeTrust({ asset })));
  record('setup', 'mint 1000 PLD to user', await soroban(gov, call(token, 'mint', addr(user.publicKey()), i128(1000n * UNIT))));
  const vault = await deploy(gov, vW.hash, [addr(gov.publicKey()), addr(token), addr(relay.id), u64(DELAY)]);
  record('setup', `deploy vault-demo A, oracle = B (delay ${DELAY}s)`, vault.res, OK, vault.id);
  record('setup', 'governance pins token + oracle B', await soroban(gov, call(vault.id, 'pin_all')));
  record('setup', 'governance pins source C (indirect pin)', await soroban(gov, call(vault.id, 'pin', addr(source.id))));

  const depositOp = (amt) => call(vault.id, 'deposit', addr(user.publicKey()), i128(amt));
  const depositCost = await cost(user.publicKey(), depositOp(100n * UNIT));
  log(`       deposit with 3 pins: ${depositCost.cpu_instructions_declared} CPU instructions declared, min resource fee ${depositCost.min_resource_fee_stroops} stroops`);

  log('\nStep 1: deposit while all pins match');
  const s1 = await soroban(user, depositOp(100n * UNIT));
  record('1', 'deposit 100 PLD: accepted', s1, OK, `value ${fmt(scValToNative(s1.returnValue))}`);
  Object.assign(depositCost, { tx: s1.hash }, await feeCharged(s1.hash));
  log(`       fee charged on-chain: ${depositCost.fee_charged_stroops} stroops`);

  // Signed now, while it would succeed; submitted after C's upgrade.
  const pre = await server.prepareTransaction(await build(user, depositOp(100n * UNIT), 900));
  pre.sign(user);

  log('\nStep 2: source C upgraded (v1 -> v2, rate 100 -> 105); B untouched');
  const s2 = await soroban(gov, call(source.id, 'upgrade', nativeToScVal(cV2.hash)));
  record('2', 'source C upgraded to v2', s2, OK, `B.rate() now ${await view(gov, relay.id, 'rate')}`);
  const checkB = await simErrorCode(gov, call(vault.id, 'check', addr(relay.id)));
  const checkC = await simErrorCode(gov, call(vault.id, 'check', addr(source.id)));
  log(`       check(B): ${checkB === null ? 'ok' : `#${checkB}`}   check(C): #${checkC} ${PINLOCK_ERRORS[checkC] ?? ''}`);
  if (checkB !== null) throw new Error(`expected check(B) ok, got #${checkB}`);
  if (checkC !== 7007) throw new Error(`expected check(C) #7007, got #${checkC}`);

  log('\nStep 3: the pre-signed deposit, submitted');
  const before = await view(gov, token, 'balance', addr(user.publicKey()));
  const s3 = await send(pre);
  let code = codeFromTx(s3);
  let codeSource = "the failed tx's own diagnostic events";
  if (code == null) { code = await simErrorCode(user, depositOp(100n * UNIT)); codeSource = 're-simulation of the same call'; }
  const after = await view(gov, token, 'balance', addr(user.publicKey()));
  record('3', 'deposit 100 PLD: REFUSED on-chain (C changed, B did not)', s3, refused(7007),
    `Error(Contract, #${code}) ${PINLOCK_ERRORS[code] ?? '?'} via ${codeSource}; user PLD ${fmt(before)} -> ${fmt(after)}`);
  if (s3.status !== 'FAILED') throw new Error(`expected step 3 to fail on-chain, got ${s3.status}`);
  if (code !== 7007) throw new Error(`expected #7007, got #${code}`);
  if (before !== after) throw new Error('funds moved on a refused deposit');

  log('\nStep 4: withdraw still works');
  record('4', 'withdraw 50 PLD: accepted', await soroban(user, call(vault.id, 'withdraw', addr(user.publicKey()), i128(50n * UNIT))));

  const latest = await server.getLatestLedger();
  const proofs = loadProofs();
  proofs.network = 'testnet';
  const fail7007 = { outcome: 'failed', error: { code: 7007, name: 'CodeChanged' } };
  proofs[KEY] = {
    date: started,
    ledger: latest.sequence,
    script: 'scripts/deploy-deep.mjs',
    contracts: { vault_demo: vault.id, token_sac: token, oracle_relay: relay.id, source: source.id, governance: gov.publicKey() },
    accounts: { governance: gov.publicKey(), user: user.publicKey() },
    wasm: {
      source_v1: cV1.hash.toString('hex'), source_v2: cV2.hash.toString('hex'),
      relay: bW.hash.toString('hex'), vault_demo: vW.hash.toString('hex'),
    },
    delay_seconds: Number(DELAY),
    deposit_cost_3_pins: depositCost,
    refusal: { tx: s3.hash, code, name: PINLOCK_ERRORS[code], source: codeSource },
    state: 'source C upgraded after pinning, never re-pinned; relay B unchanged',
    live_checks: [
      { what: 'check(token): pin matches', fn: 'check', args: [{ address: token }], expected: OK },
      { what: 'check(oracle B): pin matches (B is immutable)', fn: 'check', args: [{ address: relay.id }], expected: OK },
      { what: 'check(source C): code changed since pin', fn: 'check', args: [{ address: source.id }], expected: fail7007 },
      { what: 'deposit is refused', fn: 'deposit', args: [{ address: user.publicKey() }, { i128: String(10n * UNIT) }], expected: fail7007 },
      { what: "B.rate() now returns C v2's rate", contract: relay.id, fn: 'rate', args: [], expected: { ...OK, value: '105' } },
    ],
    steps,
  };
  writeFileSync(PROOFS, JSON.stringify(proofs, null, 2) + '\n');
  log(`\n${KEY}: vault-demo ${vault.id}\nWrote proofs/testnet.json (${KEY}). Keys: .stellar/deep-testnet.json (gitignored)`);
}

main().catch((e) => { console.error('\ndeploy failed:', e.message ?? e); process.exit(1); });
