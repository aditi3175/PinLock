// Keep issuer key-count detail out of the committed Scan fixture.
//   node scripts/redact-fixture.mjs [fixture]      (default packages/core/test/fixtures/mainnet.json)
//   node scripts/redact-fixture.mjs --check        exit 1 if anything listed below is still in the fixture
// Runs after `npm run scan:record`. Removed entries are listed in the fixture's
// `redacted` field; FixtureReader returns a labelled failure (calls) or null
// (accounts) for them, so tests run without that data. Live scans are unaffected.
import { readFileSync, writeFileSync } from 'node:fs';

/** Simulations on asset G's second admin contract added by the wider selector (who must sign them). */
const CONTRACTS = ['CAE2G5Z77UP7GYPYGFOWFGW7C7J6I4YP2AFGSADRKQY62SYUFLPNFTXL'];
const FNS = /^(denylist|un_denylist|rescue.*|sweep.*|set_.*|update_rescuer|update_denylister)$/;
/** Accounts whose thresholds would give a key count for those functions. */
const ACCOUNTS = ['GB7ME5PU6MXC6LRJHM324XPNISJO3IVI36NN6JK65YUBTRR7YWXL426Q'];
const WHY = 'issuer key-count detail kept out of the repo until disclosure (live scans read it from the network)';

const args = process.argv.slice(2);
const check = args.includes('--check');
const path = args.find((a) => !a.startsWith('--')) ?? 'packages/core/test/fixtures/mainnet.json';
const rec = JSON.parse(readFileSync(path, 'utf8'));

const fnOf = (k) => k.slice(k.indexOf('.') + 1, k.indexOf('('));
const calls = Object.keys(rec.call).filter((k) => CONTRACTS.some((c) => k.startsWith(`${c}.`)) && FNS.test(fnOf(k)));
const accounts = ACCOUNTS.filter((a) => a in rec.account);

if (check) {
  if (calls.length || accounts.length) {
    console.error(`redact-fixture: ${calls.length} call(s) and ${accounts.length} account(s) that should be redacted are in ${path}; run node scripts/redact-fixture.mjs`);
    process.exit(1);
  }
  console.log(`redact-fixture: ${path} holds none of the redacted entries (${rec.redacted?.call.length ?? 0} calls, ${rec.redacted?.account.length ?? 0} accounts listed)`);
  process.exit(0);
}

const red = rec.redacted ?? { call: [], account: [], why: WHY };
for (const k of calls) { delete rec.call[k]; if (!red.call.includes(k)) red.call.push(k); }
for (const a of accounts) { delete rec.account[a]; if (!red.account.includes(a)) red.account.push(a); }
red.call.sort(); red.account.sort(); red.why = WHY;
rec.redacted = red;
writeFileSync(path, JSON.stringify(rec, null, 1) + '\n');
console.log(`redact-fixture: removed ${calls.length} call(s) and ${accounts.length} account(s); ${red.call.length} calls and ${red.account.length} accounts listed as redacted in ${path}`);
