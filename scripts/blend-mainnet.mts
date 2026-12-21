// Read-only: is the Blend code we forked the code Blend runs on mainnet?
//   npm run blend:mainnet            record proofs/blend-v2-mainnet.json
//   npm run blend:mainnet -- --check re-read everything and compare with the recorded file
// Sources: mainnet RPC (contract code hashes and the factories' pool hash), Blend's v2.0.0
// GitHub release assets (sha256), GitHub's compare of tag v2.0.0 with the commit we imported.
// Nothing is signed or sent.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { RpcReader } from '../packages/core/src/index.ts';

const OUT = new URL('../proofs/blend-v2-mainnet.json', import.meta.url);
const REPO = 'blend-capital/blend-contracts-v2';
const TAG = 'v2.0.0';
const FORKED = '0bf9b74d22affa230554c0422d29936011c61e75';
// From Blend's docs (docs-v2/mainnet-deployments.md): v2 and v2.1 mainnet addresses.
const DEPLOYMENTS = {
  'v2': { backstop: 'CAQQR5SWBXKIGZKPBZDH3KM5GQ5GUTPKB7JAFCINLZBC5WXPJKRG3IM7', pool_factory: 'CDSYOAVXFY7SM5S64IZPPPYB4GVGGLMQVFREPSQQEZVIWXX5R23G4QSU' },
  'v2.1': { backstop: 'CCS4AZ5ORM6VLLPJTJUFRNXWBMHOO3L5WHHRPL2ZMILE35ZDMQFHOQMJ', pool_factory: 'CACUXRNBUFV7BFPKUDLVJFQI6H7EHHNSJPOFJSCWJCYUUYMORM6C63AL' },
};
const RELEASES: Record<string, string> = {
  backstop: 'v2.0.0_backstop_cli22.0.1/backstop_v2.0.0.wasm',
  pool_factory: 'v2.0.0_pool-factory_cli22.0.1/pool-factory_v2.0.0.wasm',
  pool: 'v2.0.0_pool_cli22.0.1/pool_v2.0.0.wasm',
};
const UA = { 'User-Agent': 'pinlock-claims-check' };

async function sha256(url: string) {
  const r = await fetch(url, { headers: UA, redirect: 'follow' });
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return createHash('sha256').update(Buffer.from(await r.arrayBuffer())).digest('hex');
}

const reader = new RpcReader('mainnet');
// Public RPC sometimes drops a request ("fetch failed"): retry a few times.
async function retry<T>(f: () => Promise<T>, n = 4): Promise<T> {
  for (let i = 1; ; i++) {
    try { return await f(); } catch (e) { if (i >= n) throw e; await new Promise((r) => setTimeout(r, 1500 * i)); }
  }
}
const deployments: Record<string, Record<string, unknown>> = {};
for (const [name, d] of Object.entries(DEPLOYMENTS)) {
  const b = await retry(() => reader.instance(d.backstop));
  const f = await retry(() => reader.instance(d.pool_factory));
  if (!b || !f) throw new Error(`${name}: contract not found on mainnet`);
  const meta = f.storage.find((e: { key: unknown }) => e.key === 'PoolMeta')?.val as { pool_hash: string; backstop: string } | undefined;
  const btoken = b.storage.find((e: { key: unknown }) => e.key === 'BToken')?.val;
  deployments[name] = {
    backstop: d.backstop, backstop_wasm: (b.executable as { hash: string }).hash, backstop_token: btoken,
    pool_factory: d.pool_factory, pool_factory_wasm: (f.executable as { hash: string }).hash,
    pool_wasm_deployed_by_factory: meta?.pool_hash, factory_backstop: meta?.backstop,
  };
}

const release: Record<string, string> = {};
for (const [k, path] of Object.entries(RELEASES)) release[k] = await retry(() => sha256(`https://github.com/${REPO}/releases/download/${path}`));

const cmp = await (await fetch(`https://api.github.com/repos/${REPO}/compare/${TAG}...${FORKED}`, { headers: UA })).json() as
  { status: string; ahead_by: number; files: { filename: string; status: string }[] };
const changed = cmp.files.map((f) => `${f.status} ${f.filename}`);
const code = changed.filter((f) => !/ (\.gitignore|LICENSE|README\.md|audits\/.*)$/.test(f));

const proof = {
  what: 'The Blend v2 code we forked (commit 0bf9b74d22) is the code of Blend\'s v2.0.0 release, and both Blend mainnet deployments (v2 and v2.1) run that release\'s Wasm.',
  how: 'npm run blend:mainnet -- --check (read-only: mainnet RPC, GitHub release assets, GitHub compare)',
  sources: {
    deployments: 'https://github.com/blend-capital/docs-v2/blob/main/mainnet-deployments.md',
    releases: `https://github.com/${REPO}/releases/tag/${TAG}`,
    compare: `https://github.com/${REPO}/compare/${TAG}...${FORKED}`,
  },
  deployments,
  release_wasm_sha256: release,
  tag_to_forked_commit: { tag: TAG, commit: FORKED, ahead_by: cmp.ahead_by, files_changed: changed, contract_or_test_files_changed: code },
  same_as_release: Object.fromEntries(Object.entries(deployments).map(([n, d]) => [n,
    d.backstop_wasm === release.backstop && d.pool_factory_wasm === release.pool_factory && d.pool_wasm_deployed_by_factory === release.pool])),
};

if (process.argv.includes('--check')) {
  const was = JSON.parse(readFileSync(OUT, 'utf8'));
  const strip = (p: Record<string, unknown>) => JSON.stringify({ ...p, recorded: undefined });
  if (strip(was) !== strip(proof)) { console.error('blend:mainnet: differs from proofs/blend-v2-mainnet.json'); console.error(JSON.stringify(proof, null, 2)); process.exit(1); }
  console.log('blend:mainnet: matches proofs/blend-v2-mainnet.json');
} else {
  writeFileSync(OUT, JSON.stringify({ recorded: new Date().toISOString().slice(0, 10), ...proof }, null, 2) + '\n');
  console.log(JSON.stringify(proof.same_as_release), 'code files changed since tag:', code.length);
}
