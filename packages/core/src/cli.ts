// CLI entry point.
//   npm run scan -- asset A [asset G ...]      the power table (resolve + prove + keys + roles)
//   npm run scan -- --pins <C…|asset>      pins to set for a contract you integrate
//   flags: --json  --detail (every simulation)  --quick (no simulation)
//          --testnet  --record <fixture.json>  --merge (add to an existing fixture)
//   npm run scan -- --pins --baseline <file> [--update] <C…>
//          compare the pin plan with a committed baseline: exit 1 with a diff
//          on any change (dependency code, SAC admin, role holder); --update writes it
import { RecordingReader, RpcReader, type ChainReader } from './reader.ts';
import { saveRecording } from './fixture-io.ts';
import { InputError, resolve } from './resolve.ts';
import { checkedFunctions, prove } from './prove.ts';
import { keys } from './keys.ts';
import { roles } from './roles.ts';
import { pinplan } from './pinplan.ts';
import { powerTable } from './table.ts';
import { renderPinPlan, renderTable, renderText } from './render.ts';
import { baselineFrom, diffBaseline, renderChanges, type Baseline } from './baseline.ts';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const argv = process.argv.slice(2);
const has = (f: string) => argv.includes(f);
const net = has('--testnet') ? 'testnet' : 'mainnet';
const ri = argv.indexOf('--record');
const recordPath = ri >= 0 ? argv[ri + 1] : null;
const bi = argv.indexOf('--baseline');
const baselinePath = bi >= 0 ? argv[bi + 1] : null;
const inputs = argv.filter((a, i) => !a.startsWith('--') && (ri < 0 || i !== ri + 1) && (bi < 0 || i !== bi + 1));
let exitCode = 0;
if (!inputs.length) {
  console.error('usage: npm run scan -- <USDC|CODE:ISSUER|C…> [...] [--pins] [--json] [--detail] [--quick] [--testnet] [--record file [--merge]]');
  process.exit(2);
}

const live = new RpcReader(net);
const rec = recordPath ? new RecordingReader(live) : null;
const reader: ChainReader = rec ?? live;
for (const input of inputs) {
  try { await scanOne(input); } catch (e) {
    exitCode = exitCode || (e instanceof InputError ? 2 : 1);
    const msg = e instanceof Error ? e.message : String(e);
    console.error(e instanceof InputError ? `error: ${msg}` : `error scanning ${input}: ${msg}${has('--debug') ? `\n${(e as Error).stack}` : ' (add --debug for details)'}`);
  }
}
if (rec && recordPath) { saveRecording(rec, recordPath, has('--merge')); console.error(`recorded fixture -> ${recordPath}`); }
process.exitCode = exitCode;

async function scanOne(input: string): Promise<void> {
  if (has('--pins')) {
    const p = await pinplan(input, reader);
    if (baselinePath) {
      const now = baselineFrom(p);
      if (has('--update') || !existsSync(baselinePath)) {
        writeFileSync(baselinePath, JSON.stringify(now, null, 2) + '\n');
        console.log(`wrote baseline ${baselinePath}: ${Object.keys(now.dependencies).length} dependencies, ${Object.keys(now.links ?? {}).length} contracts' stored addresses, ${Object.keys(now.roles).length} role holders (ledger ${p.ledger})`);
        return;
      }
      const before = JSON.parse(readFileSync(baselinePath, 'utf8')) as Baseline;
      const changes = diffBaseline(before, now);
      const mismatch = before.contract !== now.contract || before.network !== now.network;
      console.log(renderChanges(before, now, changes));
      if (changes.length || mismatch) exitCode = 1;
      return;
    }
    console.log(has('--json') ? JSON.stringify(p, null, 2) : renderPinPlan(p) + '\n');
    return;
  }
  const r = await resolve(input, reader);
  const proofs = has('--quick') ? [] : await prove(r, reader);
  const k = await keys(r, proofs, reader);
  const rows = powerTable(r, proofs, k);
  const rw = roles(r);
  const checked = has('--quick') ? [] : await checkedFunctions(r, proofs, reader);
  if (has('--json')) console.log(JSON.stringify({ ...r, proofs, keys: k, table: rows, roleWatch: rw, checked }, null, 2));
  else console.log((has('--detail') ? renderText(r, proofs, k) + '\n\n' : '') + renderTable(r, rows, rw, checked) + '\n');
}
