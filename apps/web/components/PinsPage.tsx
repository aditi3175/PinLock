'use client';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Loader } from './Loader';
import { PinsView } from './PinsView';
import { livePins } from '../lib/live';
import type { PinsData } from '../lib/types';

/** The result goes into #pins-out, the full-width sections under the hero (the search stays in the hero). */
function Out({ children }: { children: React.ReactNode }) {
  const [el, setEl] = useState<HTMLElement | null>(null);
  useEffect(() => setEl(document.getElementById('pins-out')), []);
  return el ? createPortal(children, el) : null;
}

// snap maps an input to its recorded file (pins-<name>.json); testnet lists the
// inputs read from testnet RPC; labels name the testnet demo contracts. All come
// from the server page (build-time flag).
export function PinsPage({ snap, testnet, defaultQ, labels }: { snap: Record<string, string>; testnet: string[]; defaultQ: string; labels: Record<string, string> }) {
  const file = (q: string) => snap[q.toUpperCase()] ?? snap[q];
  return (
    <Loader<PinsData>
      className="pins-loader" plainIdle inputId="pins-q" resultId="pins-out"
      defaultQ={defaultQ} basePath="/pins/" placeholder="Check any contract you integrate (C…) or an asset"
      snapshotFile={(q) => (file(q) ? `/data/pins-${file(q)}.json` : null)}
      run={(q, s) => livePins(q, s, testnet.includes(q) ? 'testnet' : 'mainnet')} render={(d) => <Out><PinsView data={d} labels={labels} /></Out>}
      stages={[{ label: 'read dependencies', match: /dependencies/ }, { label: 'pins' }]}
    />
  );
}
