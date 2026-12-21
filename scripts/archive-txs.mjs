// npm run archive:txs: save each recorded testnet tx's own result into
// proofs/tx-archive.json, so the proof outlives testnet RPC's ~7-day window
// (and a testnet reset): status, ledger, contract error code, contract events,
// return value and the result XDR.
//
// Read-only: signs and sends nothing. RPC first (has events); older txs fall
// back to Horizon (status and result XDR, no diagnostic events). Re-running
// keeps an earlier RPC record rather than replacing it with a poorer one.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { StrKey, scValToNative } from '@stellar/stellar-sdk';
import { HORIZON_URL, PINLOCK_ERRORS, ROOT, codeFromTx, loadProofs, server, txContractEvents } from './testnet-lib.mjs';

const OUT = join(ROOT, 'proofs/tx-archive.json');
const prev = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : { txs: {} };

/** Every { hash, what } recorded anywhere in proofs/testnet.json, with its path. */
function recorded(node, path, out) {
  if (Array.isArray(node)) node.forEach((x, i) => recorded(x, `${path}[${i}]`, out));
  else if (node && typeof node === 'object') {
    if (typeof node.hash === 'string' && /^[0-9a-f]{64}$/.test(node.hash)) out.push({ path, hash: node.hash, what: node.what ?? node.step ?? '' });
    for (const [k, v] of Object.entries(node)) if (k !== 'hash') recorded(v, path ? `${path}.${k}` : k, out);
  }
  return out;
}

const json = (v) => JSON.parse(JSON.stringify(v, (_, x) => (typeof x === 'bigint' ? x.toString() : Buffer.isBuffer(x) ? x.toString('hex') : x)));
function decode(list) {
  const out = [];
  for (const e of list ?? []) {
    try {
      const b = e.body.v0;
      out.push(json({
        contract: e.contractId ? StrKey.encodeContract(Buffer.from(e.contractId.toBytes())) : null,
        topics: b.topics.map((t) => scValToNative(t)),
        data: scValToNative(b.data),
      }));
    } catch { /* not a v0 contract event */ }
  }
  return out;
}

/** Retry transient network errors (testnet RPC drops some requests). */
async function retry(f) {
  for (let i = 0; ; i++) {
    try { return await f(); } catch (e) { if (i >= 4) throw e; await new Promise((r) => setTimeout(r, 2000 * (i + 1))); }
  }
}

const list = recorded(loadProofs(), '', []);
const txs = {};
let fromRpc = 0, fromHorizon = 0, kept = 0, missing = 0;
for (const { path, hash, what } of list) {
  if (txs[hash]) { txs[hash].recorded_at.push(path); continue; }
  const old = prev.txs[hash];
  const r = await retry(() => server.getTransaction(hash));
  if (r.status !== 'NOT_FOUND') {
    const code = r.status === 'SUCCESS' ? null : codeFromTx(r);
    txs[hash] = {
      what, recorded_at: [path], source: 'rpc', archived: new Date().toISOString().slice(0, 10),
      status: r.status, ledger: r.ledger,
      error: code === null ? null : { code, name: PINLOCK_ERRORS[code] ?? null },
      return_value: r.returnValue ? json(scValToNative(r.returnValue)) : null,
      contract_events: decode((await retry(() => txContractEvents(hash)))?.events),
      result_xdr: r.resultXdr?.toXDR('base64') ?? null,
    };
    fromRpc++;
    continue;
  }
  if (old?.source === 'rpc') { txs[hash] = { ...old, what, recorded_at: [path] }; kept++; continue; }
  const h = await retry(() => fetch(`${HORIZON_URL}/transactions/${hash}`));
  if (!h.ok) { txs[hash] = old ?? { what, recorded_at: [path], source: 'missing', note: `not on RPC or Horizon (${h.status})` }; missing++; continue; }
  const j = await h.json();
  txs[hash] = {
    what, recorded_at: [path], source: 'horizon', archived: new Date().toISOString().slice(0, 10),
    status: j.successful ? 'SUCCESS' : 'FAILED', ledger: j.ledger,
    error: null, note: 'older than RPC\'s ~7-day window when archived: Horizon gives status, result XDR and (for successful txs) contract events, not the error code of a failed tx',
    contract_events: decode((await retry(() => txContractEvents(hash)))?.events),
    result_xdr: j.result_xdr,
  };
  fromHorizon++;
}

writeFileSync(OUT, JSON.stringify({
  what: 'Each recorded testnet tx\'s own result (status, contract error, events), saved so the proof survives RPC retention and a testnet reset. Read-only: npm run archive:txs.',
  txs,
}, null, 1) + '\n');
console.log(`archive:txs: ${Object.keys(txs).length} txs (${list.length} recorded steps): ${fromRpc} from RPC with events, ${kept} kept from an earlier RPC archive, ${fromHorizon} from Horizon (status only), ${missing} not found -> proofs/tx-archive.json`);
