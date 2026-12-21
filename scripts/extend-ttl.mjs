// Extend the TTL of every testnet ledger entry the permanent demos depend on,
// as far as the network allows, so the live checks (verify:live, /pins,
// /demo) keep working for months:
//
//   for each vault in proofs/testnet.json (replay, persistent, persistent_deep, warn, registry, check, repoint):
//     - the vault-demo instance and its Wasm code
//     - each dependency's instance (token SAC, oracle / relay, source) and Wasm code
//     - Pinlock storage in the vault: PinlockCfg, PinlockPin(dep) per pin,
//       PinlockSet (libraries from Dec 20 on), and the depositor's Balance entry
//     - the token contract's Balance entry for the vault
//
//   npm run extend:ttl              extend (signs testnet txs; asks nobody, so run it on purpose)
//   npm run extend:ttl -- --dry-run list the entries only
//   npm run extend:ttl -- --sections warn   only these vaults (others' records are kept)
//
// Extending needs no authorization from the contracts' owners: any funded
// account can pay. The fee payer is a throwaway stellar-cli identity
// (`pinlock-ttl`, funded by Friendbot, stored in the CLI's own config, outside
// this repo). Testnet only. A testnet reset wipes everything regardless.

import { Address, xdr } from '@stellar/stellar-sdk';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { PROOFS, loadProofs, server } from './testnet-lib.mjs';

const DRY = process.argv.includes('--dry-run');
const SOURCE = process.env.TTL_SOURCE ?? 'pinlock-ttl';
const SECONDS_PER_LEDGER = 5; // estimate for expiry dates
const ALL = ['replay', 'persistent', 'persistent_deep', 'warn', 'registry', 'check', 'repoint'];
const sIdx = process.argv.indexOf('--sections');
const SECTIONS = sIdx > 0 ? process.argv[sIdx + 1].split(',') : ALL;

const cli = (args) => execFileSync('stellar', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const sym = (s) => xdr.ScVal.scvSymbol(s);
const key = (...parts) => xdr.ScVal.scvVec(parts).toXDR('base64');
const addrVal = (a) => new Address(a).toScVal();

function maxExtension() {
  const s = JSON.parse(cli(['network', 'settings', '--network', 'testnet']));
  const m = /"max_entry_ttl":(\d+)/.exec(JSON.stringify(s));
  if (!m) throw new Error('max_entry_ttl not found in network settings');
  return Number(m[1]) - 1;
}

function entriesFor(name, p) {
  const c = p.contracts;
  const vault = c.vault_demo;
  const deps = Object.entries(c).filter(([k]) => k !== 'vault_demo' && k !== 'governance').map(([, a]) => a);
  const out = [];
  out.push({ what: `${name}: vault-demo instance`, args: ['--id', vault] });
  for (const [k, a] of Object.entries(c)) {
    if (k === 'vault_demo' || k === 'governance') continue;
    out.push({ what: `${name}: ${k} instance`, args: ['--id', a] });
  }
  for (const [k, h] of Object.entries(p.wasm ?? {})) out.push({ what: `${name}: ${k} Wasm code`, args: ['--wasm-hash', h] });
  out.push({ what: `${name}: Pinlock config`, args: ['--id', vault, '--key-xdr', key(sym('PinlockCfg'))] });
  // Not every contract in a section is pinned (repoint: source B never is), so a missing pin entry is skipped, not a failure.
  for (const d of deps) out.push({ what: `${name}: Pinlock pin for ${d.slice(0, 4)}…${d.slice(-4)}`, args: ['--id', vault, '--key-xdr', key(sym('PinlockPin'), addrVal(d))], optional: 'not pinned' });
  // Registry section: the vault also pins the official unverified registry,
  // and keeps a named pin per dependency pinned with pin_named. Our own
  // registry instance runs the Registry Wasm (the same code entry the
  // official one uses; extending it only pays rent).
  const unv = p.registries?.official_unverified?.id;
  if (unv) out.push({ what: `${name}: Pinlock pin for the unverified registry ${unv.slice(0, 4)}…${unv.slice(-4)}`, args: ['--id', vault, '--key-xdr', key(sym('PinlockPin'), addrVal(unv))] });
  if (p.registries?.own_instance?.wasm) out.push({ what: `${name}: Registry v0.9.0 Wasm code`, args: ['--wasm-hash', p.registries.own_instance.wasm] });
  for (const k of p.registries ? ['oracle', 'oracle_b'] : []) {
    if (c[k]) out.push({ what: `${name}: Pinlock named pin for ${k}`, args: ['--id', vault, '--key-xdr', key(sym('PinlockNamed'), addrVal(c[k]))] });
  }
  out.push({ what: `${name}: Pinlock pinned set`, args: ['--id', vault, '--key-xdr', key(sym('PinlockSet'))], optional: 'only libraries from Dec 20 on have it' });
  if (c.token_sac) out.push({ what: `${name}: token balance held by the vault`, args: ['--id', c.token_sac, '--key-xdr', key(sym('Balance'), addrVal(vault))], optional: 'absent when the vault holds none' });
  if (p.accounts?.user) out.push({ what: `${name}: depositor balance`, args: ['--id', vault, '--key-xdr', key(sym('Balance'), addrVal(p.accounts.user))], optional: 'removed when the balance is 0' });
  return out;
}

function ensureSource() {
  try { return cli(['keys', 'address', SOURCE]); }
  catch {
    console.log(`creating and funding testnet identity ${SOURCE} (Friendbot)`);
    cli(['keys', 'generate', SOURCE, '--network', 'testnet', '--fund']);
    return cli(['keys', 'address', SOURCE]);
  }
}

async function latestLedger(tries = 5) {
  for (let i = 1; ; i++) {
    try { return (await server.getLatestLedger()).sequence; }
    catch (e) { if (i >= tries) throw e; await new Promise((r) => setTimeout(r, 2000 * i)); }
  }
}

const proofs = loadProofs();
const plan = SECTIONS.filter((s) => proofs[s]).flatMap((s) => entriesFor(s, proofs[s]));
const ext = maxExtension();
const start = await latestLedger();
console.log(`${plan.length} entries · extend by ${ext} ledgers (network max) · testnet ledger ${start}${DRY ? ' · DRY RUN' : ''}\n`);
if (DRY) { for (const e of plan) console.log(`  ${e.what}`); process.exit(0); }

const payer = ensureSource();
console.log(`fee payer ${payer}\n`);
const results = [];
let failures = 0;
for (const e of plan) {
  try {
    const args = ['contract', 'extend', ...e.args, '--ledgers-to-extend', String(ext), '--ttl-ledger-only', '--source-account', SOURCE, '--network', 'testnet'];
    let out;
    for (let i = 1; ; i++) {
      try { out = cli(args); break; }
      catch (err) {
        const transient = !/not found/i.test(String(err.stderr ?? ''));
        if (!transient || i >= 3) throw err;
        await new Promise((r) => setTimeout(r, 3000 * i));
      }
    }
    const liveUntil = Number(/(\d+)\s*$/.exec(out)?.[1]);
    results.push({ what: e.what, live_until_ledger: liveUntil });
    console.log(`  ok   ${e.what}  -> live until ledger ${liveUntil}`);
  } catch (err) {
    const msg = String(err.stderr ?? err.message).split('\n').find((l) => /error/i.test(l)) ?? String(err.message).split('\n')[0];
    if (e.optional) { console.log(`  skip ${e.what}  (${e.optional}: ${msg.trim()})`); continue; }
    failures++;
    console.log(`  FAIL ${e.what}  ${msg.trim()}`);
  }
}

const now = await latestLedger();
const p = loadProofs();
// Keep earlier records for vaults not extended in this run.
const kept = (p.ttl?.entries ?? []).filter((r) => !SECTIONS.some((s) => r.what.startsWith(`${s}:`)));
const all = [...kept, ...results];
const minUntil = Math.min(...all.map((r) => r.live_until_ledger));
const est = new Date(Date.now() + (minUntil - now) * SECONDS_PER_LEDGER * 1000);
console.log(`\nearliest expiry: ledger ${minUntil} (~${est.toISOString().slice(0, 10)}, at ~${SECONDS_PER_LEDGER} s per ledger)`);
p.ttl = {
  extended_at: new Date().toISOString(),
  extended_at_ledger: now,
  script: 'scripts/extend-ttl.mjs',
  earliest_live_until_ledger: minUntil,
  earliest_expiry_estimate: est.toISOString().slice(0, 10),
  entries: all,
};
writeFileSync(PROOFS, JSON.stringify(p, null, 2) + '\n');
console.log('Wrote proofs/testnet.json (ttl).');
process.exit(failures ? 1 : 0);
