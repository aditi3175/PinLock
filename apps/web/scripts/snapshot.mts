// Build the site's data from the recorded mainnet fixture (offline,
// deterministic) and proofs/testnet.json. Runs before dev/build.
//   npm run data -w @pinlock/web
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import {
  checkedFunctions, keys, loadFixture, pinplan, powerTable, prove, resolve, roles, RpcReader,
} from '@pinlock/core';
import { SHOW_FINDINGS, TESTNET_DEEP_VAULT, TESTNET_REPOINT_VAULT, TESTNET_VAULT } from '../lib/flags.ts';
import { assertIssuerNotes, ISSUER_NOTES } from '../lib/issuer-notes.source.ts';
import { isPublished, selectTargets } from '../lib/published.ts';

const root = new URL('../../../', import.meta.url);
const out = new URL('../public/data/', import.meta.url);
rmSync(out, { recursive: true, force: true }); // no stale files from an earlier build
mkdirSync(out, { recursive: true });
const fixture = new URL('packages/core/test/fixtures/mainnet.json', root);

// Issuer-specific snapshots ship only with NEXT_PUBLIC_SHOW_FINDINGS=true, and only for
// issuers marked published in lib/findings-published.json (lib/published.ts).
// Agreed issuers' targets are tracked; the rest are read from outreach/private when present (gitignored).
const targetSrc = (u: URL) => (existsSync(u) ? JSON.parse(readFileSync(u, 'utf8')) : {});
const targets = selectTargets(targetSrc(new URL('../lib/findings-targets.source.json', import.meta.url)),
  targetSrc(new URL('../../../outreach/private/findings-targets.private.json', import.meta.url)));
writeFileSync(new URL('../lib/findings-targets.generated.json', import.meta.url), JSON.stringify(SHOW_FINDINGS ? targets : {}, null, 2) + '\n');
const ASSETS = targets.scans;
assertIssuerNotes(ASSETS); // no issuer findings without the issuer's context note
const PINS: Record<string, string> = targets.pins;

// Issuer notes are written into the bundle only when the gate allows them (flag ON + issuer published).
// Flag OFF: {} -> no issuer-note text in any JS chunk, RSC payload or JSON of apps/web/out.
const notes = Object.fromEntries(ISSUER_NOTES.filter((n) => n.url && isPublished(n.gate))
  .map((n) => [n.code, { issuer: n.issuer, text: n.text, linkText: n.linkText, url: n.url }]));
writeFileSync(new URL('../lib/issuer-notes.generated.json', import.meta.url), JSON.stringify(notes, null, 2) + '\n');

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
console.log(`site data (findings ${SHOW_FINDINGS ? 'ON' : 'OFF'}): assets [${ASSETS.join(', ')}] + pins [${index.pins.join(', ')}] + issuer notes [${Object.keys(notes).join(', ')}] -> public/data`);
