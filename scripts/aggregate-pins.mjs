// Combine Pinlock Scan pin plans (`npm run scan -- --pins --json <id>`) into
// counts that identify no protocol: no names, no addresses, no hashes.
//
//   node scripts/aggregate-pins.mjs plan1.json plan2.json ... [--out proofs/mainnet-pins.json]
//
// "Upgrade-style function" is by name only (read from each Wasm's interface
// over RPC): upgrade | update_contract | update_wasm | set_wasm | migrate.
// Who can call it is NOT checked.
import { readFileSync, writeFileSync } from 'node:fs';
import { rpc, xdr, contract } from '@stellar/stellar-sdk';

const args = process.argv.slice(2);
const outIdx = args.indexOf('--out');
const out = outIdx >= 0 ? args[outIdx + 1] : null;
const files = args.filter((_, i) => outIdx < 0 || (i !== outIdx && i !== outIdx + 1));
const UPGRADE = /^(upgrade|update_contract|update_wasm|set_wasm|migrate)$/;
const server = new rpc.Server(process.env.MAINNET_RPC ?? 'https://mainnet.sorobanrpc.com');

async function fnNames(hash) {
  const r = await server.getLedgerEntries(xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: Buffer.from(hash, 'hex') })));
  if (!r.entries.length) return [];
  return contract.Spec.fromWasm(Buffer.from(r.entries[0].val.contractCode.code)).funcs().map((f) => String(f.name));
}

const per = [];
for (const f of files) {
  const j = JSON.parse(readFileSync(f, 'utf8'));
  const p = j.plan ?? j;
  if (p.network !== 'mainnet') throw new Error(`${f}: not a mainnet plan`);
  const nodes = p.tree.nodes.slice(1);
  const wasm = nodes.filter((n) => n.kind === 'wasm');
  let upg = 0, upgIndirect = 0;
  for (const n of wasm) if ((await fnNames(n.hash)).some((x) => UPGRADE.test(x))) { upg++; if (n.depth > 1) upgIndirect++; }
  per.push({
    ledger: p.ledger,
    contracts: nodes.length,
    nodeCapHit: nodes.length + 1 >= p.tree.maxNodes,
    pins: p.pins.length,
    indirect: p.pins.filter((x) => x.via === 'indirect').length,
    wasm: p.pins.filter((x) => x.pin === 'Code').length,
    sac: p.pins.filter((x) => x.pin === 'Sac').length,
    maxDepth: Math.max(0, ...nodes.map((n) => n.depth)),
    setterContracts: nodes.filter((n) => n.setters?.length).length,
    wasmWithUpgradeFn: upg,
    wasmWithUpgradeFnIndirect: upgIndirect,
  });
}
const sum = (k) => per.reduce((a, x) => a + x[k], 0);
const agg = {
  kind: 'mainnet pin-plan aggregate (no protocol identities)',
  date: new Date().toISOString().slice(0, 10),
  protocols: per.length,
  ledgers: [Math.min(...per.map((x) => x.ledger)), Math.max(...per.map((x) => x.ledger))],
  command: 'npm run scan -- --pins --json <contract>  (per protocol), then node scripts/aggregate-pins.mjs <plans...>',
  note: 'Contract ids are withheld. Per-protocol counts are not published. "Upgrade-style function" is by name only; who can call it was not checked.',
  totals: {
    contracts: sum('contracts'), contractsIsLowerBound: per.some((x) => x.nodeCapHit),
    pins: sum('pins'), indirect: sum('indirect'), indirectPercent: Math.round((100 * sum('indirect')) / sum('pins')),
    wasm: sum('wasm'), sac: sum('sac'), maxDepth: Math.max(...per.map((x) => x.maxDepth)),
    setterContracts: sum('setterContracts'),
    wasmWithUpgradeFn: sum('wasmWithUpgradeFn'), wasmWithUpgradeFnIndirect: sum('wasmWithUpgradeFnIndirect'),
  },
};
console.log(JSON.stringify(agg, null, 2));
if (out) writeFileSync(out, JSON.stringify(agg, null, 2) + '\n');
