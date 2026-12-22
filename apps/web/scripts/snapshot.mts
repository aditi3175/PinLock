// Build the site's data from the recorded mainnet fixture (offline,
// deterministic) and proofs/testnet.json. Runs before dev/build.
//   npm run data -w @pinlock/web
import { copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import {
  checkedFunctions, keys, loadFixture, pinplan, powerTable, prove, resolve, roles, RpcReader,
} from '@pinlock/core';
import { SHOW_FINDINGS, TESTNET_DEEP_VAULT, TESTNET_REPOINT_VAULT, TESTNET_VAULT } from '../lib/flags.ts';
import { assertIssuerNotes } from '../lib/issuer-notes.ts';

const root = new URL('../../../', import.meta.url);
const out = new URL('../public/data/', import.meta.url);
rmSync(out, { recursive: true, force: true }); // no stale files from an earlier build
mkdirSync(out, { recursive: true });
const fixture = new URL('packages/core/test/fixtures/mainnet.json', root);

// Issuer-specific snapshots ship only with NEXT_PUBLIC_SHOW_FINDINGS=true.
// asset G/asset G are not part of the published findings (scripts/check-unpublished.mjs).
const ASSETS = SHOW_FINDINGS ? ['asset A', 'USDY'] : [];
assertIssuerNotes(ASSETS); // no issuer findings without the issuer's context note
const PINS: Record<string, string> = SHOW_FINDINGS ? { asset A: 'asset A', 'asset B-vault': 'C…' } : {};

const index: { assets: unknown[]; pins: string[]; source: string } = { assets: [], pins: Object.keys(PINS), source: 'recorded snapshot' };
for (const a of ASSETS) {
  const reader = loadFixture(fixture);
  const r = await resolve(a, reader);
  const p = await prove(r, reader);
  const k = await keys(r, p, reader);
  const table = powerTable(r, p, k);
  const snap = { kind: 'scan', source: 'snapshot', resolution: r, proofs: p, keys: k, table, roles: roles(r), checked: await checkedFunctions(r, p, reader) };
  writeFileSync(new URL(`${a}.json`, out), JSON.stringify(snap));
  index.assets.push({ code: a, ledger: r.ledger, sac: r.sac, table: table.filter((x) => x.proven) });
}
for (const [name, input] of Object.entries(PINS)) {
  writeFileSync(new URL(`pins-${name}.json`, out), JSON.stringify({ kind: 'pins', source: 'snapshot', plan: await pinplan(input, loadFixture(fixture)) }));
}
// The testnet vault-demo pins examples are always shipped (read live from testnet RPC).
for (const [name, id] of [['testnet-vault', TESTNET_VAULT], ['testnet-deep', TESTNET_DEEP_VAULT], ['testnet-repoint', TESTNET_REPOINT_VAULT]]) {
  try {
    writeFileSync(new URL(`pins-${name}.json`, out), JSON.stringify({ kind: 'pins', source: 'snapshot', plan: await pinplan(id, new RpcReader('testnet')) }));
    index.pins.push(name);
  } catch (e) {
    console.warn(`testnet pins ${name} not recorded: ${(e as Error).message}`);
  }
}
writeFileSync(new URL('index.json', out), JSON.stringify(index));
const proofs = new URL('proofs/testnet.json', root);
if (existsSync(proofs)) copyFileSync(proofs, new URL('testnet.json', out));
console.log(`site data (findings ${SHOW_FINDINGS ? 'ON' : 'OFF'}): assets [${ASSETS.join(', ')}] + pins [${index.pins.join(', ')}] -> public/data`);
