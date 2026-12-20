// Warn mode on testnet, as a recorded run AND a permanent instance that
// `npm run verify:live` re-checks at any time.
//
//   token  pinned in ENFORCE mode (pin)
//   oracle pinned in WARN mode    (pin_warn)
//
// 1. deposit: accepted, no PinlockMismatch.
// 2. oracle upgraded (v1 -> v2).
// 3. deposit: ACCEPTED, and the tx's own events contain
//    PinlockMismatch { dep: oracle, expected: Code(v1), observed: Code(v2) }.
// 4. set_enforce(oracle): immediate. A deposit signed before it is REFUSED
//    on-chain with #7007.
// 5. queue_warn(oracle): back to warn only after the delay. A deposit signed
//    before it, submitted right after, is still REFUSED with #7007.
// Left in that state: once the delay (1 h) has passed, verify:live shows
// mode(oracle) = Warn and a simulated deposit going through with the event.
//
//   npm run deploy:testnet:warn         (builds vault-demo first)
//
// Keys are throwaway, funded by Friendbot; secrets go to
// .stellar/warn-testnet.json (gitignored). Testnet only.

import { Account, Asset, Keypair, Operation, TransactionBuilder, BASE_FEE, nativeToScVal, scValToNative } from '@stellar/stellar-sdk';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  OK, PASS, PINLOCK_ERRORS, PROOFS, ROOT, UNIT, addr, call, classic, codeFromTx, deploy, fmt, fund, i128,
  loadProofs, mismatchEvents, recorder, refused, send, server, simErrorCode, soroban, txContractEvents, u64, upload, view, wasm,
} from './testnet-lib.mjs';

const DELAY = 3_600n; // the library minimum
const KEY = 'warn';
const log = (...a) => console.log(...a);

/** Sign `op` now (prepared against the current state), with sequence + `ahead`, to submit later. */
async function presign(kp, op, ahead = 0) {
  const a = await server.getAccount(kp.publicKey());
  let seq = BigInt(a.sequenceNumber());
  seq += BigInt(ahead);
  const tx = new TransactionBuilder(new Account(kp.publicKey(), seq.toString()), { fee: BASE_FEE, networkPassphrase: PASS })
    .addOperation(op).setTimeout(1800).build();
  const p = await server.prepareTransaction(tx);
  p.sign(kp);
  return p;
}

async function main() {
  if (loadProofs()[KEY] && !process.argv.includes('--replace')) {
    console.error(`proofs/testnet.json already has a ${KEY} instance. Pass --replace to deploy a new one.`);
    process.exit(1);
  }
  const started = new Date().toISOString();
  log(`Pinlock warn-mode run  ${started}\n`);
  const { steps, record } = recorder();
  const gov = Keypair.random();
  const user = Keypair.random();
  await Promise.all([fund(gov), fund(user)]);
  mkdirSync(join(ROOT, '.stellar'), { recursive: true });
  writeFileSync(join(ROOT, '.stellar/warn-testnet.json'),
    JSON.stringify({ note: 'TESTNET throwaway keys for the warn-mode vault-demo', governance: gov.secret(), user: user.secret() }, null, 2));

  log('Setup');
  const oV1 = await upload(gov, wasm('contracts/fixtures/wasm/dep_v1.wasm'));
  record('setup', 'upload oracle v1 code', oV1.res);
  const oV2 = await upload(gov, wasm('contracts/fixtures/wasm/dep_v2.wasm'));
  record('setup', 'upload oracle v2 code', oV2.res);
  const vW = await upload(gov, wasm('target/out/vault_demo.wasm'));
  record('setup', 'upload vault-demo code (with warn mode)', vW.res);
  const oracle = await deploy(gov, oV1.hash);
  record('setup', 'deploy oracle (v1, rate 100)', oracle.res, OK, oracle.id);
  const asset = new Asset('PLD', gov.publicKey());
  const token = asset.contractId(PASS);
  record('setup', 'deploy PLD asset contract (SAC)', await soroban(gov, Operation.createStellarAssetContract({ asset })), OK, token);
  record('setup', 'user trusts PLD', await classic(user, Operation.changeTrust({ asset })));
  record('setup', 'mint 1000 PLD to user', await soroban(gov, call(token, 'mint', addr(user.publicKey()), i128(1000n * UNIT))));
  const vault = await deploy(gov, vW.hash, [addr(gov.publicKey()), addr(token), addr(oracle.id), u64(DELAY)]);
  record('setup', `deploy vault-demo (delay ${DELAY}s)`, vault.res, OK, vault.id);
  record('setup', 'governance pins token (enforce)', await soroban(gov, call(vault.id, 'pin', addr(token))));
  record('setup', 'governance pins oracle in warn mode (pin_warn)', await soroban(gov, call(vault.id, 'pin_warn', addr(oracle.id))));
  const modeNow = async () => { const m = await view(gov, vault.id, 'mode', addr(oracle.id)); return Array.isArray(m) ? m[0] : String(m); };

  const depositOp = (amt) => call(vault.id, 'deposit', addr(user.publicKey()), i128(amt));
  const mm = async (hash) => mismatchEvents((await txContractEvents(hash)).events, vault.id);
  const v1 = oV1.hash.toString('hex'), v2 = oV2.hash.toString('hex');
  const want = { dep: oracle.id, expected: { Code: v1 }, observed: { Code: v2 } };

  log('\nStep 1: deposit while all pins match');
  const s1 = await soroban(user, depositOp(100n * UNIT));
  const m1 = await mm(s1.hash);
  record('1', 'deposit 100 PLD: accepted, no mismatch', s1, { ...OK, mismatches: [] }, `PinlockMismatch events: ${m1.length}`);
  if (m1.length) throw new Error('unexpected PinlockMismatch');

  log('\nStep 2: oracle upgraded (v1 -> v2)');
  record('2', 'oracle upgraded to v2', await soroban(gov, call(oracle.id, 'upgrade', nativeToScVal(oV2.hash))));

  log('\nStep 3: deposit with the oracle changed, warn mode');
  const before3 = await view(gov, token, 'balance', addr(user.publicKey()));
  const s3 = await soroban(user, depositOp(100n * UNIT));
  const after3 = await view(gov, token, 'balance', addr(user.publicKey()));
  const m3 = await mm(s3.hash);
  record('3', 'deposit 100 PLD: ACCEPTED in warn mode, PinlockMismatch emitted', s3, { ...OK, mismatches: [want] },
    `${m3.length} PinlockMismatch from the tx's own events; user PLD ${fmt(before3)} -> ${fmt(after3)}`);
  if (JSON.stringify(m3) !== JSON.stringify([want])) throw new Error(`expected ${JSON.stringify([want])}, got ${JSON.stringify(m3)}`);

  // Signed now, while warn mode would accept them; submitted after the switches.
  const preA = await presign(user, depositOp(10n * UNIT), 0);
  const preB = await presign(user, depositOp(10n * UNIT), 1);

  log('\nStep 4: set_enforce(oracle), immediate');
  record('4', 'governance set_enforce(oracle)', await soroban(gov, call(vault.id, 'set_enforce', addr(oracle.id))), OK, `mode now ${await modeNow()}`);
  const sA = await send(preA);
  const cA = codeFromTx(sA);
  record('4', 'deposit (signed before set_enforce): REFUSED on-chain', sA, refused(7007), `Error(Contract, #${cA}) ${PINLOCK_ERRORS[cA] ?? '?'}`);
  if (sA.status !== 'FAILED' || cA !== 7007) throw new Error(`expected #7007 failure, got ${sA.status} #${cA}`);

  log('\nStep 5: queue_warn(oracle): back to warn only after the delay');
  const s5 = await soroban(gov, call(vault.id, 'queue_warn', addr(oracle.id)));
  const eta = Number(scValToNative(s5.returnValue));
  record('5', 'governance queue_warn(oracle)', s5, OK, `eta ${new Date(eta * 1000).toISOString()}; mode now ${await modeNow()}`);
  const sB = await send(preB);
  const cB = codeFromTx(sB);
  record('5', 'deposit (submitted during the delay): still REFUSED on-chain', sB, refused(7007), `Error(Contract, #${cB}) ${PINLOCK_ERRORS[cB] ?? '?'}`);
  if (sB.status !== 'FAILED' || cB !== 7007) throw new Error(`expected #7007 failure, got ${sB.status} #${cB}`);
  const simNow = await simErrorCode(user, depositOp(10n * UNIT));
  log(`       deposit simulated now: ${simNow === null ? 'ok' : `#${simNow}`} (expected #7007 until ${new Date(eta * 1000).toISOString()})`);

  const latest = await server.getLatestLedger();
  const proofs = loadProofs();
  proofs[KEY] = {
    date: started,
    ledger: latest.sequence,
    script: 'scripts/deploy-warn.mjs',
    contracts: { vault_demo: vault.id, token_sac: token, oracle: oracle.id, governance: gov.publicKey() },
    accounts: { governance: gov.publicKey(), user: user.publicKey() },
    wasm: { oracle_v1: v1, oracle_v2: v2, vault_demo: vW.hash.toString('hex') },
    delay_seconds: Number(DELAY),
    mismatch: { tx: s3.hash, event: want, source: "the successful tx's own contract events" },
    warn_eta: eta,
    state: `oracle upgraded, never re-pinned; switched to enforce, then queue_warn: warn again from ${new Date(eta * 1000).toISOString()}`,
    live_checks: [
      { what: 'check(token): pin matches (enforce)', fn: 'check', args: [{ address: token }], expected: OK },
      { what: 'mode(oracle) is Warn (the queued switch is due)', fn: 'mode', args: [{ address: oracle.id }], expected: { ...OK, value: 'Warn' }, after: eta },
      { what: 'deposit goes through and emits PinlockMismatch', fn: 'deposit', args: [{ address: user.publicKey() }, { i128: String(10n * UNIT) }], expected: { ...OK, mismatches: [want] }, after: eta },
    ],
    steps,
  };
  writeFileSync(PROOFS, JSON.stringify(proofs, null, 2) + '\n');
  log(`\n${KEY}: vault-demo ${vault.id}\nWrote proofs/testnet.json (${KEY}). Keys: .stellar/warn-testnet.json (gitignored)`);
}

main().catch((e) => { console.error('\ndeploy failed:', e.message ?? e); process.exit(1); });
