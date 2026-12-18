'use client';
import { Suspense } from 'react';
import { Loader } from '../../components/Loader';
import { PinsView } from '../../components/PinsView';
import { livePins } from '../../lib/live';
import type { PinsData } from '../../lib/types';

const SNAP: Record<string, string> = {
  asset A: 'asset A',
  C…: 'asset B-vault',
};

export default function PinsPage() {
  return (
    <Suspense>
      <p className="lead">The Pinlock pins a protocol should set for the contracts it calls, and what those pins can't see.
        Try the asset B asset A vault: <a href="/pins/?q=C…">C…</a>.</p>
      <Loader<PinsData>
        defaultQ="asset A" basePath="/pins/" placeholder="a C… contract you integrate, or an asset"
        snapshotFile={(q) => (SNAP[q.toUpperCase()] ?? SNAP[q] ? `/data/pins-${SNAP[q.toUpperCase()] ?? SNAP[q]}.json` : null)}
        run={livePins} render={(d) => <PinsView data={d} />}
      />
    </Suspense>
  );
}
