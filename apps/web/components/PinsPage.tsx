'use client';
import { Loader } from './Loader';
import { PinsView } from './PinsView';
import { livePins } from '../lib/live';
import type { PinsData } from '../lib/types';

// snap maps an input to its recorded file (pins-<name>.json); testnet lists the
// inputs read from testnet RPC; labels name the testnet demo contracts. All come
// from the server page (build-time flag).
export function PinsPage({ snap, testnet, defaultQ, labels }: { snap: Record<string, string>; testnet: string[]; defaultQ: string; labels: Record<string, string> }) {
  const file = (q: string) => snap[q.toUpperCase()] ?? snap[q];
  return (
    <Loader<PinsData>
      defaultQ={defaultQ} basePath="/pins/" placeholder="a C… contract you integrate, or an asset"
      snapshotFile={(q) => (file(q) ? `/data/pins-${file(q)}.json` : null)}
      run={(q, s) => livePins(q, s, testnet.includes(q) ? 'testnet' : 'mainnet')} render={(d) => <PinsView data={d} labels={labels} />}
      stages={[{ label: 'read dependencies', match: /dependencies/ }, { label: 'pins' }]}
    />
  );
}
