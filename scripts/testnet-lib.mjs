// Shared testnet helpers for the replay, the persistent deploy and verify:live.
// Testnet only. Nothing here can reach mainnet: the passphrase is fixed.

import {
  Address, BASE_FEE, Contract, Networks, TransactionBuilder,
  nativeToScVal, rpc, scValToNative, Operation,
} from '@stellar/stellar-sdk';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const RPC_URL = process.env.RPC_URL ?? 'https://soroban-testnet.stellar.org';
export const HORIZON_URL = process.env.HORIZON_URL ?? 'https://horizon-testnet.stellar.org';
export const PASS = Networks.TESTNET;
export const UNIT = 10_000_000n; // 7 decimals
export const server = new rpc.Server(RPC_URL);
export const txUrl = (h) => `https://stellar.expert/explorer/testnet/tx/${h}`;
export const ctUrl = (c) => `https://stellar.expert/explorer/testnet/contract/${c}`;
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const PROOFS = join(ROOT, 'proofs/testnet.json');

export const PINLOCK_ERRORS = {
  7001: 'NotInitialized', 7002: 'AlreadyInitialized', 7003: 'NotPinned', 7004: 'AlreadyPinned',
  7005: 'Missing', 7006: 'NotAContract', 7007: 'CodeChanged', 7008: 'AdminChanged',
  7009: 'AdminCodeChanged', 7010: 'RepinPending', 7011: 'NoRepinQueued', 7012: 'PreviouslyPinned',
  7013: 'TooManyPins', 7014: 'RetirePending', 7015: 'NoRetireQueued', 7016: 'DelayTooShort',
};

export const wasm = (p) => readFileSync(join(ROOT, p));
export const sha256 = (b) => createHash('sha256').update(b).digest();
export const addr = (s) => new Address(s).toScVal();
export const i128 = (n) => nativeToScVal(n, { type: 'i128' });
export const u64 = (n) => nativeToScVal(n, { type: 'u64' });
export const fmt = (n) => (Number(n) / Number(UNIT)).toString();

/** Expected outcome of a recorded tx. */
export const OK = { outcome: 'success' };
export const refused = (code) => ({ outcome: 'failed', error: { code, name: PINLOCK_ERRORS[code] } });

export function loadProofs() {
  return existsSync(PROOFS) ? JSON.parse(readFileSync(PROOFS, 'utf8')) : {};
}

export async function fund(kp) {
  const r = await fetch(`https://friendbot.stellar.org?addr=${kp.publicKey()}`);
  if (!r.ok) throw new Error(`friendbot ${r.status}: ${await r.text()}`);
}

export async function build(kp, op, timeout = 300) {
  const acc = await server.getAccount(kp.publicKey());
  return new TransactionBuilder(acc, { fee: BASE_FEE, networkPassphrase: PASS })
    .addOperation(op).setTimeout(timeout).build();
}

export async function send(tx) {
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
export async function soroban(kp, op) {
  const tx = await server.prepareTransaction(await build(kp, op));
  tx.sign(kp);
  const r = await send(tx);
  if (r.status !== 'SUCCESS') throw new Error(`tx ${r.hash} ${r.status}`);
  return r;
}

export async function classic(kp, op) {
  const tx = await build(kp, op);
  tx.sign(kp);
  const r = await send(tx);
  if (r.status !== 'SUCCESS') throw new Error(`tx ${r.hash} ${r.status}`);
  return r;
}

export const call = (id, fn, ...args) => new Contract(id).call(fn, ...args);

/** Read-only call via simulation, from any existing account. */
export async function simulate(source, op) {
  const acc = await server.getAccount(source);
  const tx = new TransactionBuilder(acc, { fee: BASE_FEE, networkPassphrase: PASS }).addOperation(op).setTimeout(60).build();
  return server.simulateTransaction(tx);
}

export async function view(kp, id, fn, ...args) {
  const sim = await simulate(kp.publicKey(), call(id, fn, ...args));
  if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  return scValToNative(sim.result.retval);
}

export const simCode = (sim) => {
  if (!rpc.Api.isSimulationError(sim)) return null;
  const m = /Error\(Contract, #(\d+)\)/.exec(sim.error);
  return m ? Number(m[1]) : -1;
};

/** Contract error code a call would hit right now (via simulation), or null. */
export async function simErrorCode(kp, op) {
  return simCode(await simulate(kp.publicKey(), op));
}

/** Contract error code from a failed tx's own diagnostic events. */
export function codeFromTx(r) {
  for (const ev of r.diagnosticEventsXdr ?? []) {
    try {
      for (const t of ev.event.body.v0.topics) {
        if (t.type === 'scvError' && t.error?.type === 'sceContract') return Number(t.error.contractCode);
      }
    } catch { /* not a v0 event */ }
  }
  return null;
}

export async function upload(kp, bytes) {
  const r = await soroban(kp, Operation.uploadContractWasm({ wasm: bytes }));
  return { hash: sha256(bytes), res: r };
}

export async function deploy(kp, wasmHash, constructorArgs = []) {
  const r = await soroban(kp, Operation.createCustomContract({
    address: new Address(kp.publicKey()), wasmHash, salt: randomBytes(32), constructorArgs,
  }));
  return { id: scValToNative(r.returnValue), res: r };
}

/** Recorder: collects steps with their expected outcome, prints a line each. */
export function recorder() {
  const steps = [];
  return {
    steps,
    record(step, what, res, expected = OK, note = '') {
      const actual = res.status === 'SUCCESS' ? 'success' : 'failed';
      steps.push({ step, what, hash: res.hash, ledger: res.ledger, expected, actual, note, url: txUrl(res.hash) });
      console.log(`  ${actual === 'success' ? 'ok  ' : 'FAIL'} ${what}${note ? `  (${note})` : ''}\n       ${txUrl(res.hash)}`);
    },
  };
}
