'use client';
import { Loader } from './Loader';
import { ScanView } from './ScanView';
import { liveScan } from '../lib/live';
import type { ScanData } from '../lib/types';

// Snapshot list and defaults come from the server page (build-time flag), so
// nothing hidden by the flag reaches the browser bundle.
export function ScanPage({ snap, defaultQ, placeholder, tries }: { snap: string[]; defaultQ: string; placeholder: string; tries?: string[] }) {
  return (
    <Loader<ScanData>
      className="scan-loader" plainIdle defaultQ={defaultQ} tries={tries} basePath="/scan/" placeholder={placeholder}
      snapshotFile={(q) => (snap.includes(q.toUpperCase()) ? `/data/${q.toUpperCase()}.json` : null)}
      run={liveScan} render={(d) => <ScanView data={d} />}
      stages={[{ label: 'resolve', match: /resolving/ }, { label: 'prove', match: /simulating/ }, { label: 'keys', match: /signer weights/ }, { label: 'report' }]}
    />
  );
}
