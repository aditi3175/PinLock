// Build the site's data from the recorded mainnet fixture (offline,
// deterministic) and proofs/testnet.json. Runs before dev/build.
//   npm run data -w @pinlock/web
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import {
  keys, loadFixture, pinplan, powerTable, prove, resolve, roles,
} from '@pinlock/core';

const root = new URL('../../../', import.meta.url);
const out = new URL('../public/data/', import.meta.url);
mkdirSync(out, { recursive: true });
const fixture = new URL('packages/core/test/fixtures/mainnet.json', root);

const ASSETS = ['asset G', 'asset A', 'USDY'];
const PINS = { asset A: 'asset A', 'asset B-vault': 'C…' };

const index: { assets: unknown[]; pins: string[]; source: string } = { assets: [], pins: Object.keys(PINS), source: 'recorded snapshot' };
for (const a of ASSETS) {
  const reader = loadFixture(fixture);
  const r = await resolve(a, reader);
  const p = await prove(r, reader);
  const k = await keys(r, p, reader);
  const table = powerTable(r, p, k);
  const snap = { kind: 'scan', source: 'snapshot', resolution: r, proofs: p, keys: k, table, roles: roles(r) };
  writeFileSync(new URL(`${a}.json`, out), JSON.stringify(snap));
  index.assets.push({ code: a, ledger: r.ledger, sac: r.sac, table: table.filter((x) => x.proven) });
}
for (const [name, input] of Object.entries(PINS)) {
  writeFileSync(new URL(`pins-${name}.json`, out), JSON.stringify({ kind: 'pins', source: 'snapshot', plan: await pinplan(input, loadFixture(fixture)) }));
}
writeFileSync(new URL('index.json', out), JSON.stringify(index));
const proofs = new URL('proofs/testnet.json', root);
if (existsSync(proofs)) copyFileSync(proofs, new URL('testnet.json', out));
console.log(`site data: ${ASSETS.join(', ')} + pins (${Object.keys(PINS).join(', ')}) -> public/data`);
