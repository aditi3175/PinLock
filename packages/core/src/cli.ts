// Dev entry point (apps/cli wraps the same functions).
//   npm run scan -- asset A [asset G ...]      the power table (resolve + prove + keys + roles)
//   npm run scan -- --pins <C…|asset>      pins to set for a contract you integrate
//   flags: --json  --detail (every simulation)  --quick (no simulation)
//          --testnet  --record <fixture.json>  --merge (add to an existing fixture)
import { RecordingReader, RpcReader, type ChainReader } from './reader.ts';
import { saveRecording } from './fixture-io.ts';
import { resolve } from './resolve.ts';
import { prove } from './prove.ts';
import { keys } from './keys.ts';
import { roles } from './roles.ts';
import { pinplan } from './pinplan.ts';
import { powerTable } from './table.ts';
import { renderPinPlan, renderTable, renderText } from './render.ts';

const argv = process.argv.slice(2);
const has = (f: string) => argv.includes(f);
const net = has('--testnet') ? 'testnet' : 'mainnet';
const ri = argv.indexOf('--record');
const recordPath = ri >= 0 ? argv[ri + 1] : null;
const inputs = argv.filter((a, i) => !a.startsWith('--') && (ri < 0 || i !== ri + 1));
if (!inputs.length) {
  console.error('usage: npm run scan -- <USDC|CODE:ISSUER|C…> [...] [--pins] [--json] [--detail] [--quick] [--testnet] [--record file [--merge]]');
  process.exit(2);
}

const live = new RpcReader(net);
const rec = recordPath ? new RecordingReader(live) : null;
const reader: ChainReader = rec ?? live;
for (const input of inputs) {
  if (has('--pins')) {
    const p = await pinplan(input, reader);
    console.log(has('--json') ? JSON.stringify(p, null, 2) : renderPinPlan(p) + '\n');
    continue;
  }
  const r = await resolve(input, reader);
  const proofs = has('--quick') ? [] : await prove(r, reader);
  const k = await keys(r, proofs, reader);
  const rows = powerTable(r, proofs, k);
  const rw = roles(r);
  if (has('--json')) console.log(JSON.stringify({ ...r, proofs, keys: k, table: rows, roleWatch: rw }, null, 2));
  else console.log((has('--detail') ? renderText(r, proofs, k) + '\n\n' : '') + renderTable(r, rows, rw) + '\n');
}
if (rec && recordPath) { saveRecording(rec, recordPath, has('--merge')); console.error(`recorded fixture -> ${recordPath}`); }
