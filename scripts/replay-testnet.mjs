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
// Output: console table + demo/testnet-run.md + demo/testnet-run.json

import {
  Address, Asset, BASE_FEE, Contract, Keypair, Networks, Operation, TransactionBuilder,
  nativeToScVal, rpc, scValToNative,
} from '@stellar/stellar-sdk';
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RPC_URL = process.env.RPC_URL ?? 'https://soroban-testnet.stellar.org';
const PASS = Networks.TESTNET;
const DELAY = 60n; // re-pin notice period for the demo, seconds
const UNIT = 10_000_000n; // 7 decimals
const server = new rpc.Server(RPC_URL);
const txUrl = (h) => `https://stellar.expert/explorer/testnet/tx/${h}`;
const ctUrl = (c) => `https://stellar.expert/explorer/testnet/contract/${c}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PINLOCK_ERRORS = {
  7001: 'NotInitialized', 7002: 'AlreadyInitialized', 7003: 'NotPinned', 7004: 'AlreadyPinned',
  7005: 'Missing', 7006: 'NotAContract', 7007: 'CodeChanged', 7008: 'AdminChanged',
  7009: 'AdminCodeChanged', 7010: 'RepinPending', 7011: 'NoRepinQueued',
};

const wasm = (p) => readFileSync(join(ROOT, p));
const sha256 = (b) => createHash('sha256').update(b).digest();
const addr = (s) => new Address(s).toScVal();
const i128 = (n) => nativeToScVal(n, { type: 'i128' });
const u64 = (n) => nativeToScVal(n, { type: 'u64' });
const fmt = (n) => (Number(n) / Number(UNIT)).toString();

const rows = [];
const log = (...a) => console.log(...a);

function record(step, what, res, note = '') {
  rows.push({ step, what, hash: res.hash, status: res.status, note });
  log(`  ${res.status === 'SUCCESS' ? 'ok  ' : 'FAIL'} ${what}${note ? `  (${note})` : ''}\n       ${txUrl(res.hash)}`);
}

// ---------------------------------------------------------------- chain helpers

async function fund(kp) {
  const r = await fetch(`https://friendbot.stellar.org?addr=${kp.publicKey()}`);
  if (!r.ok) throw new Error(`friendbot ${r.status}: ${await r.text()}`);
}

async function build(kp, op, timeout = 300) {
  const acc = await server.getAccount(kp.publicKey());
  return new TransactionBuilder(acc, { fee: BASE_FEE, networkPassphrase: PASS })
    .addOperation(op).setTimeout(timeout).build();
}

async function send(tx) {
  const sent = await server.sendTransaction(tx);
  if (sent.status === 'ERROR') {
    throw new Error(`rejected before ledger: ${sent.errorResult?.toXDR('base64')}`);
  }
  for (let i = 0; i < 60; i++) {
    const r = await server.getTransaction(sent.hash);
    if (r.status !== 'NOT_FOUND') return { ...r, hash: sent.hash };
    await sleep(1000);
  }
  throw new Error(`timed out waiting for ${sent.hash}`);
}

/** Simulate, assemble, sign and submit a Soroban op. */
async function soroban(kp, op) {
  const tx = await server.prepareTransaction(await build(kp, op));
  tx.sign(kp);
  const r = await send(tx);
  if (r.status !== 'SUCCESS') throw new Error(`tx ${r.hash} ${r.status}`);
  return r;
}

async function classic(kp, op) {
  const tx = await build(kp, op);
  tx.sign(kp);
  const r = await send(tx);
  if (r.status !== 'SUCCESS') throw new Error(`tx ${r.hash} ${r.status}`);
  return r;
}

const call = (id, fn, ...args) => new Contract(id).call(fn, ...args);

/** Read-only call via simulation. Returns native value or throws with the sim error. */
async function view(kp, id, fn, ...args) {
  const sim = await server.simulateTransaction(await build(kp, call(id, fn, ...args)));
  if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  return scValToNative(sim.result.retval);
}

/** Contract error code a call would hit right now (via simulation), or null. */
async function simErrorCode(kp, op) {
  const sim = await server.simulateTransaction(await build(kp, op));
  if (!rpc.Api.isSimulationError(sim)) return null;
  const m = /Error\(Contract, #(\d+)\)/.exec(sim.error);
  return m ? Number(m[1]) : null;
}

/** Contract error code from a failed tx's own diagnostic events (host_fn_failed / error topics). */
function codeFromTx(r) {
  for (const ev of r.diagnosticEventsXdr ?? []) {
    try {
      for (const t of ev.event.body.v0.topics) {
        if (t.type === 'scvError' && t.error?.type === 'sceContract') return Number(t.error.contractCode);
      }
    } catch { /* not a v0 event */ }
  }
  return null;
}

async function upload(kp, bytes) {
  const r = await soroban(kp, Operation.uploadContractWasm({ wasm: bytes }));
  return { hash: sha256(bytes), res: r };
}

async function deploy(kp, wasmHash, constructorArgs = []) {
  const r = await soroban(kp, Operation.createCustomContract({
    address: new Address(kp.publicKey()), wasmHash, salt: randomBytes(32), constructorArgs,
  }));
  return { id: scValToNative(r.returnValue), res: r };
}

// ---------------------------------------------------------------- run

async function main() {
  const started = new Date().toISOString();
  log(`Pinlock testnet replay  ${started}\nRPC ${RPC_URL}\n`);

  const gov = Keypair.random();   // governance + token issuer/admin + deployer
  const user = Keypair.random();  // depositor
  await Promise.all([fund(gov), fund(user)]);
  log(`governance ${gov.publicKey()}\nuser       ${user.publicKey()}\n`);

  // -------- setup
  log('Setup');
  const oV1 = await upload(gov, wasm('contracts/fixtures/wasm/dep_v1.wasm'));
  record('setup', 'upload oracle v1 code', oV1.res, oV1.hash.toString('hex').slice(0, 12));
  const oV2 = await upload(gov, wasm('contracts/fixtures/wasm/dep_v2.wasm'));
  record('setup', 'upload oracle v2 code', oV2.res, oV2.hash.toString('hex').slice(0, 12));
  const vW = await upload(gov, wasm('target/out/vault_demo.wasm'));
  record('setup', 'upload vault-demo code', vW.res, vW.hash.toString('hex').slice(0, 12));

  const oracle = await deploy(gov, oV1.hash);
  record('setup', 'deploy oracle (v1, rate 100)', oracle.res, oracle.id);

  const asset = new Asset('PLD', gov.publicKey());
  const token = asset.contractId(PASS);
  record('setup', 'deploy PLD asset contract (SAC)', await soroban(gov, Operation.createStellarAssetContract({ asset })), token);
  record('setup', 'user trusts PLD', await classic(user, Operation.changeTrust({ asset })));
  record('setup', 'mint 1000 PLD to user', await soroban(gov, call(token, 'mint', addr(user.publicKey()), i128(1000n * UNIT))));

  const vault = await deploy(gov, vW.hash, [addr(gov.publicKey()), addr(token), addr(oracle.id), u64(DELAY)]);
  record('setup', `deploy vault-demo (delay ${DELAY}s)`, vault.res, vault.id);
  record('setup', 'governance pins token + oracle', await soroban(gov, call(vault.id, 'pin_all')));

  const depositOp = (amt) => call(vault.id, 'deposit', addr(user.publicKey()), i128(amt));

  // -------- step 1
  log('\nStep 1: deposit while pins match');
  const s1 = await soroban(user, depositOp(100n * UNIT));
  record('1', 'deposit 100 PLD: accepted', s1, `value ${fmt(scValToNative(s1.returnValue))}`);

  // Build + simulate + sign deposit #2 NOW, while it would succeed, so it
  // carries a valid footprint and fee. It is submitted after the upgrade.
  const pre = await server.prepareTransaction(await build(user, depositOp(100n * UNIT), 900));
  pre.sign(user);

  // -------- step 2
  log('\nStep 2: the oracle is upgraded (v1 -> v2, rate 100 -> 105)');
  const s2 = await soroban(gov, call(oracle.id, 'upgrade', nativeToScVal(oV2.hash)));
  const rateNow = await view(gov, oracle.id, 'rate');
  record('2', 'oracle upgraded to v2', s2, `rate now ${rateNow}`);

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
  record('3', 'deposit 100 PLD: REFUSED on-chain', s3,
    `Error(Contract, #${code}) ${PINLOCK_ERRORS[code] ?? '?'} via ${codeSource}; user PLD ${fmt(before)} -> ${fmt(after)}`);
  if (s3.status !== 'FAILED') throw new Error(`expected step 3 to fail on-chain, got ${s3.status}`);
  if (before !== after) throw new Error('funds moved on a refused deposit');

  // -------- step 4
  log('\nStep 4: withdraw still works (exits are not guarded)');
  record('4', 'withdraw 50 PLD: accepted', await soroban(user, call(vault.id, 'withdraw', addr(user.publicKey()), i128(50n * UNIT))));

  // -------- step 5
  log('\nStep 5: governance reviews v2 and queues it');
  const s5 = await soroban(gov, call(vault.id, 'queue_observed', addr(oracle.id)));
  const q = scValToNative(s5.returnValue);
  record('5', 'governance queue_observed(oracle)', s5, `accepted from ledger time ${q.eta}`);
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
  record('6', 'deposit 100 PLD: accepted (re-pin promoted)', s6, `value ${fmt(scValToNative(s6.returnValue))}`);

  // -------- write report
  const out = {
    started, rpc: RPC_URL, network: 'testnet',
    accounts: { governance: gov.publicKey(), user: user.publicKey() },
    contracts: { vault: vault.id, token, oracle: oracle.id },
    wasm: { oracle_v1: oV1.hash.toString('hex'), oracle_v2: oV2.hash.toString('hex'), vault_demo: vW.hash.toString('hex') },
    refusal: { code, name: PINLOCK_ERRORS[code], source: codeSource, tx: s3.hash },
    steps: rows.map((r) => ({ ...r, url: txUrl(r.hash) })),
  };
  mkdirSync(join(ROOT, 'demo'), { recursive: true });
  writeFileSync(join(ROOT, 'demo/testnet-run.json'), JSON.stringify(out, null, 2) + '\n');

  const md = [
    '# Pinlock testnet replay', '',
    `Run: ${started} · network: testnet · script: \`scripts/replay-testnet.mjs\``, '',
    `- vault-demo: [${vault.id}](${ctUrl(vault.id)})`,
    `- PLD token (SAC): [${token}](${ctUrl(token)})`,
    `- oracle: [${oracle.id}](${ctUrl(oracle.id)}) (v1 \`${out.wasm.oracle_v1.slice(0, 12)}…\` → v2 \`${out.wasm.oracle_v2.slice(0, 12)}…\`)`,
    `- governance: \`${gov.publicKey()}\` · user: \`${user.publicKey()}\``, '',
    '| Step | What happened | Result | Tx |', '|---|---|---|---|',
    ...rows.map((r) => `| ${r.step} | ${r.what}${r.note ? ` (${r.note})` : ''} | ${r.status} | [${r.hash.slice(0, 10)}…](${txUrl(r.hash)}) |`),
    '',
    `Step 3 was built and simulated before the upgrade (while it would succeed), signed, then submitted after the upgrade. The network executed it and it failed with \`Error(Contract, #${code})\` = \`${PINLOCK_ERRORS[code]}\` (read from ${codeSource}). The user's PLD balance was unchanged.`,
    '',
  ].join('\n');
  writeFileSync(join(ROOT, 'demo/testnet-run.md'), md);
  log('\nWrote demo/testnet-run.md and demo/testnet-run.json');
}

main().catch((e) => { console.error('\nreplay failed:', e.message ?? e); process.exit(1); });
