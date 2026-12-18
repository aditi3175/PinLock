// Dev entry point until apps/cli exists (Dec 21).
//   npm run scan -- USDC [PYUSD ...] [--json] [--testnet] [--record <fixture.json>]
import { RecordingReader, RpcReader, type ChainReader } from './reader.ts';
import { resolve } from './resolve.ts';
import { prove } from './prove.ts';
import { keys } from './keys.ts';
import { renderText } from './render.ts';

const argv = process.argv.slice(2);
const json = argv.includes('--json');
const doProve = argv.includes('--prove');
const net = argv.includes('--testnet') ? 'testnet' : 'mainnet';
const ri = argv.indexOf('--record');
const recordPath = ri >= 0 ? argv[ri + 1] : null;
const inputs = argv.filter((a, i) => !a.startsWith('--') && (ri < 0 || i !== ri + 1));
if (!inputs.length) {
  console.error('usage: npm run scan -- <USDC|CODE:ISSUER|C…> [...] [--prove] [--json] [--testnet] [--record file]');
  process.exit(2);
}

const live = new RpcReader(net);
const rec = recordPath ? new RecordingReader(live) : null;
const reader: ChainReader = rec ?? live;
for (const input of inputs) {
  const r = await resolve(input, reader);
  const proofs = doProve ? await prove(r, reader) : undefined;
  const k = await keys(r, proofs, reader);
  console.log(json ? JSON.stringify({ ...r, proofs, keys: k }, null, 2) : renderText(r, proofs, k) + '\n');
}
if (rec && recordPath) { rec.save(recordPath, false); console.error(`recorded fixture -> ${recordPath}`); }
