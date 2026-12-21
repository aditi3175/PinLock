// npm run verify:live: re-check proofs/testnet.json against the live testnet.
//
// For every recorded tx (replay, persistent, persistent_deep sections):
//   - RPC getTransaction: status must match the expected outcome, and for an
//     expected refusal the contract error code in the tx's own diagnostic
//     events must match (e.g. #7007 CodeChanged).
//   - Testnet RPC keeps ~7 days of txs. Older txs fall back to Horizon, which
//     can confirm success/failure but not the error code. Those rows say so.
// For the persistent instance: every live_check is re-simulated now, so the
// refusal can be re-proven at any time without tx history.
//
// Needs network. Not part of offline `npm run verify`. Signs nothing.

import { existsSync, readFileSync } from 'node:fs';
import { nativeToScVal, rpc, scValToNative } from '@stellar/stellar-sdk';
import {
  HORIZON_URL, PINLOCK_ERRORS, PROOFS, RPC_URL, addr, call, codeFromTx, loadProofs, mismatchEvents, server, simCode,
  simContractEvents, simulate, txContractEvents,
} from './testnet-lib.mjs';

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// proofs/tx-archive.json (npm run archive:txs): each tx's own result, saved while RPC still had it.
const ARCHIVE_PATH = new URL('../proofs/tx-archive.json', import.meta.url);
const archive = existsSync(ARCHIVE_PATH) ? JSON.parse(readFileSync(ARCHIVE_PATH, 'utf8')).txs : {};
const archived = (s) => {
  const a = archive[s.hash];
  return a?.source === 'rpc' ? a : null;
};

/** Warn-mode steps: the PinlockMismatch events in the tx's own events must be exactly the expected ones. */
async function checkMismatches(p, s) {
  const t = await txContractEvents(s.hash);
  if (!t) return line(false, s.what, 'tx not found on RPC or Horizon');
  const actual = t.status === 'SUCCESS' ? 'success' : 'failed';
  if (actual !== s.expected.outcome) return line(false, s.what, `expected ${s.expected.outcome}, got ${actual}`);
  if (t.events === null && archived(s)) {
    const n = archived(s).contract_events.filter((e) => e.topics?.[0] === 'pinlock_mismatch').length;
    return line('partial', s.what, `${actual} (Horizon, ledger ${t.ledger}); ${n} PinlockMismatch in the tx's own events as archived on ${archived(s).archived} (proofs/tx-archive.json)`);
  }
  if (t.events === null) return line('partial', s.what, `${actual} (Horizon, ledger ${t.ledger}); its events are not re-checkable: tx is older than RPC's ~7-day window (the live check below re-proves the event by simulation)`);
  const got = mismatchEvents(t.events, p.contracts.vault_demo);
  return same(got, s.expected.mismatches)
    ? line(true, s.what, `success, ${got.length} PinlockMismatch in the tx's own events (${t.source}), ledger ${t.ledger}`)
    : line(false, s.what, `expected ${JSON.stringify(s.expected.mismatches)}, tx events show ${JSON.stringify(got)}`);
}

const proofs = loadProofs();
if (!proofs.replay && !proofs.persistent && !proofs.persistent_deep) {
  console.error(`${PROOFS} has no replay or persistent section. Run npm run demo:testnet / deploy:testnet first.`);
  process.exit(1);
}

let failures = 0;
let partial = 0;
const line = (ok, what, detail) => {
  console.log(`  ${ok === true ? 'ok  ' : ok === 'partial' ? 'ok~ ' : 'FAIL'} ${what}${detail ? `  (${detail})` : ''}`);
  if (ok === false) failures++;
  if (ok === 'partial') partial++;
};
const expectStr = (e) => e.outcome === 'success' ? 'success' : `failed #${e.error.code} ${e.error.name}`;

async function checkTx(s, p) {
  if (s.expected.mismatches) return checkMismatches(p, s);
  const r = await server.getTransaction(s.hash);
  if (r.status !== 'NOT_FOUND') {
    const actual = r.status === 'SUCCESS' ? 'success' : 'failed';
    if (actual !== s.expected.outcome) return line(false, s.what, `expected ${expectStr(s.expected)}, got ${actual}`);
    if (s.expected.error) {
      const code = codeFromTx(r);
      if (code !== s.expected.error.code) return line(false, s.what, `expected #${s.expected.error.code}, tx events show #${code}`);
      return line(true, s.what, `failed #${code} ${PINLOCK_ERRORS[code]} from the tx's own events, ledger ${r.ledger}`);
    }
    if (s.expected.value !== undefined) {
      const got = r.returnValue ? String(scValToNative(r.returnValue)) : '(none)';
      if (got !== s.expected.value) return line(false, s.what, `expected return ${s.expected.value}, tx returned ${got}`);
      return line(true, s.what, `success, returned ${got}, ledger ${r.ledger}`);
    }
    return line(true, s.what, `success, ledger ${r.ledger}`);
  }
  // Outside RPC's retention window: Horizon has full history but no diagnostic events.
  const h = await fetch(`${HORIZON_URL}/transactions/${s.hash}`);
  const a = archived(s);
  if (!h.ok) {
    if (!a) return line(false, s.what, `tx not found on RPC or Horizon (${h.status}); testnet reset?`);
    const code = a.error?.code;
    const okArchive = (a.status === 'SUCCESS' ? 'success' : 'failed') === s.expected.outcome && (!s.expected.error || code === s.expected.error.code);
    return line(okArchive ? 'partial' : false, s.what, `not on testnet any more (reset?); archived result from ${a.archived}: ${a.status === 'SUCCESS' ? 'success' : `failed #${code}`}, ledger ${a.ledger} (proofs/tx-archive.json)`);
  }
  const j = await h.json();
  const actual = j.successful ? 'success' : 'failed';
  if (actual !== s.expected.outcome) return line(false, s.what, `expected ${expectStr(s.expected)}, Horizon says ${actual}`);
  if (s.expected.error) {
    if (a?.error?.code === s.expected.error.code) return line('partial', s.what, `failed (Horizon, ledger ${j.ledger}); #${a.error.code} ${a.error.name} from the tx's own events as archived on ${a.archived} (proofs/tx-archive.json); RPC no longer has them`);
    return line('partial', s.what, `failed (Horizon, ledger ${j.ledger}); error code #${s.expected.error.code} not re-checkable: tx is older than RPC's ~7-day window`);
  }
  return line(true, s.what, `success (Horizon, ledger ${j.ledger})`);
}

const toScVal = (a) => ('address' in a ? addr(a.address) : 'i128' in a ? nativeToScVal(BigInt(a.i128), { type: 'i128' }) : 'string' in a ? nativeToScVal(a.string, { type: 'string' }) : nativeToScVal(a));

async function liveCheck(p, c) {
  const target = c.contract ?? p.contracts.vault_demo;
  const now = (await server.getLatestLedger()).closeTime ?? Math.floor(Date.now() / 1000);
  if (c.after && Number(now) < c.after) return line('partial', c.what, `not due yet: expected from ${new Date(c.after * 1000).toISOString()}`);
  const sim = await simulate(c.fn === 'deposit' ? c.args[0].address : p.accounts.governance, call(target, c.fn, ...c.args.map(toScVal)));
  const code = simCode(sim);
  if (c.expected.mismatches && code === null) {
    const got = mismatchEvents(simContractEvents(sim), p.contracts.vault_demo);
    return same(got, c.expected.mismatches)
      ? line(true, c.what, `simulated now: ok, ${got.length} PinlockMismatch`)
      : line(false, c.what, `expected ${JSON.stringify(c.expected.mismatches)}, simulation emitted ${JSON.stringify(got)}`);
  }
  if (c.expected.outcome === 'success') {
    if (code !== null) return line(false, c.what, `simulated now: ${rpc.Api.isSimulationError(sim) ? sim.error.split('\n')[0] : '?'}`);
    if (c.expected.value === undefined) return line(true, c.what, 'simulated now: ok');
    const got = String(scValToNative(sim.result.retval));
    return got === c.expected.value
      ? line(true, c.what, `simulated now: ${got}`)
      : line(false, c.what, `expected ${c.expected.value}, simulated now: ${got}`);
  }
  return code === c.expected.error.code
    ? line(true, c.what, `simulated now: #${code} ${PINLOCK_ERRORS[code]}`)
    : line(false, c.what, `expected #${c.expected.error.code}, simulated now: ${code === null ? 'ok' : `#${code}`}`);
}

const latest = await server.getLatestLedger();
console.log(`verify:live  ${RPC_URL}  ledger ${latest.sequence}\n`);

for (const key of ['replay', 'persistent', 'persistent_deep', 'warn', 'registry', 'check', 'repoint']) {
  const p = proofs[key];
  if (!p) { console.log(`${key}: (none recorded)\n`); continue; }
  console.log(`${key}: recorded ${p.date}, vault-demo ${p.contracts.vault_demo}`);
  for (const s of p.steps) await checkTx(s, p);
  for (const c of p.live_checks ?? []) await liveCheck(p, c);
  console.log('');
}

console.log(failures ? `${failures} check(s) FAILED` : `all checks passed${partial ? ` (${partial} partial: see the notes on rows marked ok~)` : ''}`);
console.log(`legend: ok = re-checked live just now (RPC getTransaction or a fresh simulation).
        ok~ = confirmed in part: the tx is older than RPC's ~7-day window, so Horizon confirms it succeeded or failed on-chain,
              but its error code / events come from proofs/tx-archive.json (saved from RPC while it still had them), or
              a time-locked check isn't due yet. The live checks re-prove each refusal by simulation at any time.
        FAIL = the chain disagrees with the recorded proof.`);
process.exit(failures ? 1 : 0);
