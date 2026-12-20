// Pin by name through the Stellar Registry, on testnet.
//
// Part A: fast re-pin, on OUR OWN instance of the unmodified Registry v0.9.0
//   Wasm (code hash f9be3fac…cb75, the same code the official root registry
//   runs), deployed with us as admin and manager, so it is a *managed*
//   registry. New names on the official root registry need its manager's
//   approval, which is why the fast path is shown here.
//     publish oracle 1.0.0 -> vault pins it by name (and pins the registry)
//     -> deposit ok -> publish 1.1.0, oracle upgraded to it -> deposit REFUSED
//     -> repin_named(1.1.0) accepted at once -> deposit ok, no delay.
//
// Part B: the OFFICIAL testnet registry (CAAXJETK…), its `unverified`
//   registry (no manager: anyone may claim a name there).
//     publish 1.0.0 -> pin by name -> publish 1.1.0, upgrade -> deposit
//     REFUSED (#7007) -> repin_named(1.1.0) is NOT fast: queued with the delay
//     -> deposit still REFUSED (#7010) -> after the delay, deposits resume.
//   A version that isn't published is refused (#7018), re-proven by
//   simulation in verify:live.
//
//   npm run deploy:testnet:registry       (builds vault-demo first)
//
// Keys are throwaway, funded by Friendbot; secrets go to
// .stellar/registry-testnet.json (gitignored). Testnet only.

import { Account, Asset, BASE_FEE, Keypair, Operation, TransactionBuilder, nativeToScVal, scValToNative, xdr } from '@stellar/stellar-sdk';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import {
  OK, PASS, PINLOCK_ERRORS, PROOFS, ROOT, UNIT, addr, call, classic, codeFromTx, deploy, fund, i128,
  loadProofs, recorder, refused, send, server, sha256, simErrorCode, soroban, u64, upload, view, wasm,
} from './testnet-lib.mjs';

const KEY = 'registry';
const DELAY = 3_600n;
const OFFICIAL_ROOT = 'CAAXJETKPYAATU4HVVQUTE2FFBULNFGZNEOC3MS635U5K3GZLAY2HI4M';
const REGISTRY_WASM = 'f9be3fac69ce0ef55331c111c213ff7178ed98e3f57dc88e81b188376553cb75';
const log = (...a) => console.log(...a);
const str = (s) => nativeToScVal(s, { type: 'string' });
const none = () => xdr.ScVal.scvVoid();

/** The same Wasm with a custom section naming this run, so its hash is new (functions unchanged). */
function variant(bytes, label) {
  const name = Buffer.from('pinlock-proof');
  const payload = Buffer.from(label);
  const body = Buffer.concat([leb(name.length), name, payload]);
  return Buffer.concat([bytes, Buffer.from([0]), leb(body.length), body]);
}
function leb(n) {
  const out = [];
  do { let b = n & 0x7f; n >>>= 7; if (n) b |= 0x80; out.push(b); } while (n);
  return Buffer.from(out);
}

async function presign(kp, op, ahead = 0) {
  const a = await server.getAccount(kp.publicKey());
  const seq = BigInt(a.sequenceNumber()) + BigInt(ahead);
  const tx = new TransactionBuilder(new Account(kp.publicKey(), seq.toString()), { fee: BASE_FEE, networkPassphrase: PASS })
    .addOperation(op).setTimeout(1800).build();
  const p = await server.prepareTransaction(tx);
  p.sign(kp);
  return p;
}

async function main() {
  if (loadProofs()[KEY] && !process.argv.includes('--replace')) {
    console.error(`proofs/testnet.json already has a ${KEY} section. Pass --replace to run again.`);
    process.exit(1);
  }
  const started = new Date().toISOString();
  const run = randomBytes(3).toString('hex');
  log(`Pinlock registry run ${run}  ${started}\n`);
  const { steps, record } = recorder();
  const gov = Keypair.random();
  const user = Keypair.random();
  const pub = Keypair.random(); // our registry's admin + manager, and the publisher
  await Promise.all([fund(gov), fund(user), fund(pub)]);
  mkdirSync(join(ROOT, '.stellar'), { recursive: true });
  writeFileSync(join(ROOT, '.stellar/registry-testnet.json'),
    JSON.stringify({ note: 'TESTNET throwaway keys for the registry proof', governance: gov.secret(), user: user.secret(), publisher: pub.secret() }, null, 2));

  const v1 = wasm('contracts/fixtures/wasm/dep_v1.wasm');
  const v2 = wasm('contracts/fixtures/wasm/dep_v2.wasm');
  const aV1 = variant(v1, `${run}-A-1.0.0`), aV2 = variant(v2, `${run}-A-1.1.0`);
  const bV1 = variant(v1, `${run}-B-1.0.0`), bV2 = variant(v2, `${run}-B-1.1.0`);
  const nameA = `pinlock-oracle-${run}`, nameB = `pinlock-oracle-${run}`;
  const publishOp = (reg, name, bytes, version) => call(reg, 'publish', str(name), addr(pub.publicKey()), nativeToScVal(bytes), str(version));

  log('Setup');
  const vW = await upload(gov, wasm('target/out/vault_demo.wasm'));
  record('setup', 'upload vault-demo code (with pin_named / repin_named)', vW.res);
  const ownReg = await deploy(pub, Buffer.from(REGISTRY_WASM, 'hex'), [addr(pub.publicKey()), addr(pub.publicKey()), none()]);
  record('setup', 'deploy OUR registry instance from the unmodified Registry v0.9.0 Wasm (us as admin + manager)', ownReg.res, OK, ownReg.id);
  const asset = new Asset('PLD', gov.publicKey());
  const token = asset.contractId(PASS);
  record('setup', 'deploy PLD asset contract (SAC)', await soroban(gov, Operation.createStellarAssetContract({ asset })), OK, token);
  record('setup', 'user trusts PLD', await classic(user, Operation.changeTrust({ asset })));
  record('setup', 'mint 1000 PLD to user', await soroban(gov, call(token, 'mint', addr(user.publicKey()), i128(1000n * UNIT))));

  // ---------------------------------------------------------------- Part A
  log('\nPart A: our own managed registry instance (fast path)');
  record('A', `publish ${nameA} 1.0.0 on our registry`, await soroban(pub, publishOp(ownReg.id, nameA, aV1, '1.0.0')));
  const oracle = await deploy(gov, sha256(aV1));
  record('A', 'deploy oracle from the published 1.0.0 code', oracle.res, OK, oracle.id);
  const vault = await deploy(gov, vW.hash, [addr(gov.publicKey()), addr(token), addr(oracle.id), u64(DELAY)]);
  record('A', `deploy vault-demo (delay ${DELAY}s)`, vault.res, OK, vault.id);
  record('A', 'governance pins token', await soroban(gov, call(vault.id, 'pin', addr(token))));
  record('A', `governance pin_named(oracle, our registry, ${nameA}, 1.0.0): also pins the registry`,
    await soroban(gov, call(vault.id, 'pin_named', addr(oracle.id), addr(ownReg.id), str(nameA), str('1.0.0'))));
  const depositOp = (amt) => call(vault.id, 'deposit', addr(user.publicKey()), i128(amt));
  record('A', 'deposit 100 PLD: accepted', await soroban(user, depositOp(100n * UNIT)));
  record('A', `publish ${nameA} 1.1.0 on our registry`, await soroban(pub, publishOp(ownReg.id, nameA, aV2, '1.1.0')));
  const preA = await presign(user, depositOp(10n * UNIT));
  record('A', 'oracle upgraded to the published 1.1.0 code', await soroban(gov, call(oracle.id, 'upgrade', nativeToScVal(sha256(aV2)))));
  const sA = await send(preA);
  record('A', 'deposit (signed before the upgrade): REFUSED on-chain', sA, refused(7007), `#${codeFromTx(sA)} ${PINLOCK_ERRORS[codeFromTx(sA)] ?? '?'}`);
  if (sA.status !== 'FAILED' || codeFromTx(sA) !== 7007) throw new Error('expected #7007');
  const fast = await soroban(gov, call(vault.id, 'repin_named', addr(oracle.id), str('1.1.0')));
  const fastVal = scValToNative(fast.returnValue);
  record('A', 'governance repin_named(oracle, 1.1.0): accepted AT ONCE (managed registry, live code is 1.1.0)', fast, { ...OK, value: 'true' }, `returned ${fastVal}`);
  if (fastVal !== true) throw new Error('expected the fast path');
  const sA2 = await soroban(user, depositOp(10n * UNIT));
  record('A', 'deposit 10 PLD: accepted right after, no delay', sA2);

  // ---------------------------------------------------------------- Part B
  log('\nPart B: the official testnet registry, its unverified registry');
  const unverified = await view(gov, OFFICIAL_ROOT, 'fetch_contract_id', str('unverified'));
  const mgr = await view(gov, unverified, 'manager');
  log(`       unverified registry ${unverified}, manager ${mgr ?? 'none'}`);
  if (mgr) throw new Error('expected the unverified registry to have no manager');
  record('B', `publish ${nameB} 1.0.0 on the official unverified registry`, await soroban(pub, publishOp(unverified, nameB, bV1, '1.0.0')));
  const oracle2 = await deploy(gov, sha256(bV1));
  record('B', 'deploy oracle B from the published 1.0.0 code (vault pins it as an extra dependency)', oracle2.res, OK, oracle2.id);
  record('B', `governance pin_named(oracle B, unverified, ${nameB}, 1.0.0): also pins the unverified registry`,
    await soroban(gov, call(vault.id, 'pin_named', addr(oracle2.id), addr(unverified), str(nameB), str('1.0.0'))));
  record('B', `publish ${nameB} 1.1.0 on the official unverified registry`, await soroban(pub, publishOp(unverified, nameB, bV2, '1.1.0')));
  const preB1 = await presign(user, depositOp(10n * UNIT), 0);
  const preB2 = await presign(user, depositOp(10n * UNIT), 1);
  record('B', 'oracle B upgraded to the published 1.1.0 code', await soroban(gov, call(oracle2.id, 'upgrade', nativeToScVal(sha256(bV2)))));
  const sB1 = await send(preB1);
  record('B', 'deposit: REFUSED on-chain (oracle B changed)', sB1, refused(7007), `#${codeFromTx(sB1)}`);
  if (sB1.status !== 'FAILED' || codeFromTx(sB1) !== 7007) throw new Error('expected #7007');
  const slow = await soroban(gov, call(vault.id, 'repin_named', addr(oracle2.id), str('1.1.0')));
  const slowVal = scValToNative(slow.returnValue);
  record('B', 'governance repin_named(oracle B, 1.1.0): NOT fast (no manager), queued with the delay', slow, { ...OK, value: 'false' }, `returned ${slowVal}`);
  if (slowVal !== false) throw new Error('expected the delayed path');
  const sB2 = await send(preB2);
  record('B', 'deposit during the delay: still REFUSED on-chain', sB2, refused(7010), `#${codeFromTx(sB2)} ${PINLOCK_ERRORS[codeFromTx(sB2)] ?? '?'}`);
  if (sB2.status !== 'FAILED' || codeFromTx(sB2) !== 7010) throw new Error('expected #7010');
  const unpub = await simErrorCode(gov, call(vault.id, 'repin_named', addr(oracle2.id), str('9.9.9')));
  log(`       repin_named(oracle B, 9.9.9) simulated: #${unpub} ${PINLOCK_ERRORS[unpub] ?? ''}`);
  if (unpub !== 7018) throw new Error(`expected #7018, got #${unpub}`);
  const eta = Math.floor(Date.now() / 1000) + Number(DELAY);

  const latest = await server.getLatestLedger();
  const proofs = loadProofs();
  const p = {
    date: started,
    ledger: latest.sequence,
    script: 'scripts/deploy-registry.mjs',
    run,
    registries: {
      own_instance: { id: ownReg.id, wasm: REGISTRY_WASM, note: 'our own deployment of the unmodified Stellar Registry v0.9.0 Wasm, us as admin and manager (managed)' },
      official_root: OFFICIAL_ROOT,
      official_unverified: { id: unverified, manager: null },
    },
    names: { part_a: `${nameA} on our instance`, part_b: `${nameB} on the official unverified registry` },
    contracts: { vault_demo: vault.id, token_sac: token, oracle: oracle.id, oracle_b: oracle2.id, own_registry: ownReg.id, governance: gov.publicKey() },
    accounts: { governance: gov.publicKey(), user: user.publicKey(), publisher: pub.publicKey() },
    wasm: {
      vault_demo: vW.hash.toString('hex'),
      oracle_a_1_0_0: sha256(aV1).toString('hex'), oracle_a_1_1_0: sha256(aV2).toString('hex'),
      oracle_b_1_0_0: sha256(bV1).toString('hex'), oracle_b_1_1_0: sha256(bV2).toString('hex'),
    },
    delay_seconds: Number(DELAY),
    fast_repin: { tx: fast.hash, returned: fastVal, registry: 'own_instance' },
    delayed_repin: { tx: slow.hash, returned: slowVal, registry: 'official_unverified', eta_estimate: eta },
    live_checks: [
      { what: 'check(oracle): pinned to 1.1.0 by the fast re-pin', fn: 'check', args: [{ address: oracle.id }], expected: OK },
      { what: 'check(our registry): its pin matches', fn: 'check', args: [{ address: ownReg.id }], expected: OK },
      { what: 'check(official unverified registry): its pin matches', fn: 'check', args: [{ address: unverified }], expected: OK },
      { what: 'repin_named(oracle B, 9.9.9): refused, version not published', fn: 'repin_named', args: [{ address: oracle2.id }, { string: '9.9.9' }], expected: { outcome: 'failed', error: { code: 7018, name: 'NotPublished' } } },
      { what: 'deposit goes through once the delayed re-pin is due', fn: 'deposit', args: [{ address: user.publicKey() }, { i128: String(10n * UNIT) }], expected: OK, after: eta },
    ],
    steps,
  };
  proofs[KEY] = p;
  writeFileSync(PROOFS, JSON.stringify(proofs, null, 2) + '\n');
  log(`\n${KEY}: vault-demo ${vault.id}\nWrote proofs/testnet.json (${KEY}). Keys: .stellar/registry-testnet.json (gitignored)`);
}

main().catch((e) => { console.error('\nrun failed:', e.message ?? e); process.exit(1); });
