// Pinlock testnet replay: deposit works -> dependency upgraded -> the next
// deposit is refused ON-CHAIN (a real failed tx) -> exits still work ->
// governance re-pins after the delay -> deposits flow again.
//
// Fresh throwaway keys are generated and funded by Friendbot on every run.
// Nothing here touches mainnet.
//
//   npm run demo:testnet          (builds vault-demo first)
//   RPC_URL=... node scripts/replay-testnet.mjs
//
// Output: proofs/testnet.json (the `replay` section; the `persistent` section
// written by deploy-persistent.mjs is kept), demo/testnet-run.md, console.
// `npm run verify:live` re-checks every tx in proofs/testnet.json.

import { Asset, Keypair, Operation, nativeToScVal, scValToNative } from '@stellar/stellar-sdk';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  OK, PASS, PINLOCK_ERRORS, PROOFS, ROOT, RPC_URL, UNIT,
  addr, build, call, classic, codeFromTx, ctUrl, deploy, fmt, fund, i128, loadProofs, recorder,
  refused, send, server, simErrorCode, sleep, soroban, txUrl, u64, upload, view, wasm,
} from './testnet-lib.mjs';

// Re-pin notice period, seconds. Pinlock's minimum (MIN_DELAY, 1 h), so the
// replay waits about an hour at step 6. (Runs before Dec 20 used 60 s.)
const DELAY = 3_600n;
const log = (...a) => console.log(...a);

async function main() {
  const started = new Date().toISOString();
  log(`Pinlock testnet replay  ${started}\nRPC ${RPC_URL}\n`);
  const { steps, record } = recorder();

  const gov = Keypair.random();   // governance + token issuer/admin + deployer
  const user = Keypair.random();  // depositor
  await Promise.all([fund(gov), fund(user)]);
  log(`governance ${gov.publicKey()}\nuser       ${user.publicKey()}\n`);

  // -------- setup
  log('Setup');
  const oV1 = await upload(gov, wasm('contracts/fixtures/wasm/dep_v1.wasm'));
  record('setup', 'upload oracle v1 code', oV1.res, OK, oV1.hash.toString('hex').slice(0, 12));
  const oV2 = await upload(gov, wasm('contracts/fixtures/wasm/dep_v2.wasm'));
  record('setup', 'upload oracle v2 code', oV2.res, OK, oV2.hash.toString('hex').slice(0, 12));
  const vW = await upload(gov, wasm('target/out/vault_demo.wasm'));
  record('setup', 'upload vault-demo code', vW.res, OK, vW.hash.toString('hex').slice(0, 12));

  const oracle = await deploy(gov, oV1.hash);
  record('setup', 'deploy oracle (v1, rate 100)', oracle.res, OK, oracle.id);

  const asset = new Asset('PLD', gov.publicKey());
  const token = asset.contractId(PASS);
  record('setup', 'deploy PLD asset contract (SAC)', await soroban(gov, Operation.createStellarAssetContract({ asset })), OK, token);
  record('setup', 'user trusts PLD', await classic(user, Operation.changeTrust({ asset })));
  record('setup', 'mint 1000 PLD to user', await soroban(gov, call(token, 'mint', addr(user.publicKey()), i128(1000n * UNIT))));

  const vault = await deploy(gov, vW.hash, [addr(gov.publicKey()), addr(token), addr(oracle.id), u64(DELAY)]);
  record('setup', `deploy vault-demo (delay ${DELAY}s)`, vault.res, OK, vault.id);
  record('setup', 'governance pins token + oracle', await soroban(gov, call(vault.id, 'pin_all')));

  const depositOp = (amt) => call(vault.id, 'deposit', addr(user.publicKey()), i128(amt));

  // -------- step 1
  log('\nStep 1: deposit while pins match');
  const s1 = await soroban(user, depositOp(100n * UNIT));
  record('1', 'deposit 100 PLD: accepted', s1, OK, `value ${fmt(scValToNative(s1.returnValue))}`);

  // Build + simulate + sign deposit #2 NOW, while it would succeed, so it
  // carries a valid footprint and fee. It is submitted after the upgrade.
  const pre = await server.prepareTransaction(await build(user, depositOp(100n * UNIT), 900));
  pre.sign(user);

  // -------- step 2
  log('\nStep 2: the oracle is upgraded (v1 -> v2, rate 100 -> 105)');
  const s2 = await soroban(gov, call(oracle.id, 'upgrade', nativeToScVal(oV2.hash)));
  const rateNow = await view(gov, oracle.id, 'rate');
  record('2', 'oracle upgraded to v2', s2, OK, `rate now ${rateNow}`);

  // -------- step 3
  log('\nStep 3: next deposit, submitted without simulation-gating');
  const before = await view(gov, token, 'balance', addr(user.publicKey()));
  const s3 = await send(pre);
  let code = codeFromTx(s3);
  let codeSource = "the failed tx's own diagnostic events";
  if (code == null) {
    code = await simErrorCode(user, depositOp(100n * UNIT));
    codeSource = 're-simulation of the same call';
  }
  const after = await view(gov, token, 'balance', addr(user.publicKey()));
  record('3', 'deposit 100 PLD: REFUSED on-chain', s3, refused(7007),
    `Error(Contract, #${code}) ${PINLOCK_ERRORS[code] ?? '?'} via ${codeSource}; user PLD ${fmt(before)} -> ${fmt(after)}`);
  if (s3.status !== 'FAILED') throw new Error(`expected step 3 to fail on-chain, got ${s3.status}`);
  if (code !== 7007) throw new Error(`expected #7007 CodeChanged, got #${code}`);
  if (before !== after) throw new Error('funds moved on a refused deposit');

  // -------- step 4
  log('\nStep 4: withdraw still works (exits are not guarded)');
  record('4', 'withdraw 50 PLD: accepted', await soroban(user, call(vault.id, 'withdraw', addr(user.publicKey()), i128(50n * UNIT))));

  // -------- step 5
  log('\nStep 5: governance reviews v2 and queues it');
  const s5 = await soroban(gov, call(vault.id, 'queue_observed', addr(oracle.id)));
  const q = scValToNative(s5.returnValue);
  record('5', 'governance queue_observed(oracle)', s5, OK, `accepted from ledger time ${q.eta}`);
  const pending = await simErrorCode(user, depositOp(100n * UNIT));
  log(`       deposit during delay would fail with #${pending} ${PINLOCK_ERRORS[pending] ?? ''}`);

  // -------- step 6
  log(`\nStep 6: after the ${DELAY}s delay, deposits flow again at the new rate`);
  await sleep(Number(DELAY) * 1000 + 5000);
  let s6;
  for (let i = 0; i < 12 && !s6; i++) {
    const c = await simErrorCode(user, depositOp(100n * UNIT));
    if (c === 7010) { await sleep(5000); continue; }
    s6 = await soroban(user, depositOp(100n * UNIT));
  }
  if (!s6) throw new Error('re-pin never matured');
  record('6', 'deposit 100 PLD: accepted (re-pin promoted)', s6, OK, `value ${fmt(scValToNative(s6.returnValue))}`);

  // -------- write proofs/testnet.json (keep the persistent section)
  const latest = await server.getLatestLedger();
  const proofs = loadProofs();
  proofs.network = 'testnet';
  proofs.rpc = RPC_URL;
  proofs.replay = {
    date: started,
    ledger: latest.sequence,
    script: 'scripts/replay-testnet.mjs',
    contracts: { vault_demo: vault.id, token_sac: token, oracle: oracle.id, governance: gov.publicKey() },
    accounts: { governance: gov.publicKey(), user: user.publicKey() },
    wasm: { oracle_v1: oV1.hash.toString('hex'), oracle_v2: oV2.hash.toString('hex'), vault_demo: vW.hash.toString('hex') },
    delay_seconds: Number(DELAY),
    refusal: { tx: s3.hash, code, name: PINLOCK_ERRORS[code], source: codeSource },
    steps,
  };
  mkdirSync(join(ROOT, 'proofs'), { recursive: true });
  writeFileSync(PROOFS, JSON.stringify(proofs, null, 2) + '\n');

  const md = [
    '# Pinlock testnet replay', '',
    `Run: ${started} · network: testnet · script: \`scripts/replay-testnet.mjs\` · re-check: \`npm run verify:live\``, '',
    `- vault-demo: [${vault.id}](${ctUrl(vault.id)})`,
    `- PLD token (SAC): [${token}](${ctUrl(token)})`,
    `- oracle: [${oracle.id}](${ctUrl(oracle.id)}) (v1 \`${proofs.replay.wasm.oracle_v1.slice(0, 12)}…\` → v2 \`${proofs.replay.wasm.oracle_v2.slice(0, 12)}…\`)`,
    `- governance: \`${gov.publicKey()}\` · user: \`${user.publicKey()}\``, '',
    '| Step | What happened | Expected | Ledger | Tx |', '|---|---|---|---|---|',
    ...steps.map((r) => `| ${r.step} | ${r.what}${r.note ? ` (${r.note})` : ''} | ${r.expected.outcome}${r.expected.error ? ` #${r.expected.error.code} ${r.expected.error.name}` : ''} | ${r.ledger} | [${r.hash.slice(0, 10)}…](${txUrl(r.hash)}) |`),
    '',
    `Step 3 was built and simulated before the upgrade (while it would succeed), signed, then submitted after the upgrade. The network executed it and it failed with \`Error(Contract, #${code})\` = \`${PINLOCK_ERRORS[code]}\` (read from ${codeSource}). The user's PLD balance was unchanged.`,
    '',
  ].join('\n');
  mkdirSync(join(ROOT, 'demo'), { recursive: true });
  writeFileSync(join(ROOT, 'demo/testnet-run.md'), md);
  log('\nWrote proofs/testnet.json and demo/testnet-run.md');
}

main().catch((e) => { console.error('\nreplay failed:', e.message ?? e); process.exit(1); });
