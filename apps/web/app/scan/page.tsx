'use client';
import { Suspense } from 'react';
import { Loader } from '../../components/Loader';
import { ScanView } from '../../components/ScanView';
import { liveScan } from '../../lib/live';
import type { ScanData } from '../../lib/types';

const SNAP = ['asset G', 'asset A', 'USDY'];

export default function ScanPage() {
  return (
    <Suspense>
      <Loader<ScanData>
        defaultQ="asset A" basePath="/scan/" placeholder="asset G, CODE:ISSUER or a C… contract id"
        snapshotFile={(q) => (SNAP.includes(q.toUpperCase()) ? `/data/${q.toUpperCase()}.json` : null)}
        run={liveScan} render={(d) => <ScanView data={d} />}
      />
    </Suspense>
  );
}
