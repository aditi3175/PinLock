import '../site.css';
import '../inner.css';
import './pins.css';
import { Suspense } from 'react';
import { PinsPage } from '../../components/PinsPage';
import { PinsExamples } from '../../components/PinsExamples';
import { InnerScript } from '../../components/InnerScript';
import { PageFooter } from '../../components/PageFooter';
import { isPublished } from '../../lib/published';
import { TESTNET_DEEP_VAULT, TESTNET_REPOINT_VAULT, TESTNET_VAULT } from '../../lib/flags';
import { testnetLabels } from '../../lib/labels';
import { Footer } from '../../components/Footer';

const asset B = 'C…';

export const metadata = { title: 'Pins · Pinlock' };

// Layout: a full-screen dark hero (search + the testnet examples), then the result in two full-screen
// sections rendered into #pins-out (components/PinsView.tsx): cream dependency map, dark details.
export default function Pins() {
  const vault = isPublished('asset B') && isPublished('asset A');
  const snap: Record<string, string> = {
    ...(isPublished('asset A') ? { asset A: 'asset A' } : {}),
    ...(vault ? { [asset B]: 'asset B-vault' } : {}),
    [TESTNET_VAULT]: 'testnet-vault', [TESTNET_DEEP_VAULT]: 'testnet-deep', [TESTNET_REPOINT_VAULT]: 'testnet-repoint',
  };
  const defaultQ = isPublished('asset A') ? 'asset A' : TESTNET_DEEP_VAULT;
  return (
    <div className="pinspage">
      <section className="phero">
        <div className="wrap">
          <div className="phero-l">
            <p className="mono pk" data-load>● Pins</p>
            <h1 data-load style={{ ['--i' as string]: 1 }}>Pins for a contract</h1>
            <p className="plead" data-load style={{ ['--i' as string]: 2 }}>The pins a protocol should set for the contracts it calls, directly or through another contract, and what those pins can&apos;t see.</p>
            <label className="mono pq-k" htmlFor="pins-q" data-load style={{ ['--i' as string]: 3 }}>Contract you integrate (C…) or an asset</label>
            <div data-load style={{ ['--i' as string]: 4 }}>
              <Suspense fallback={<p className="muted" role="status">Loading…</p>}>
                <PinsPage snap={snap} testnet={[TESTNET_VAULT, TESTNET_DEEP_VAULT, TESTNET_REPOINT_VAULT]} defaultQ={defaultQ} labels={testnetLabels()} />
              </Suspense>
            </div>
          </div>
          {vault
            ? <p className="small" data-load style={{ ['--i' as string]: 3 }}>Try the asset B asset A vault: <a href={`/pins/?q=${asset B}`}>C…</a>.</p>
            : <Suspense>
                <PinsExamples defaultQ={defaultQ} items={[
                  { q: TESTNET_DEEP_VAULT, title: 'Deep dependency', dots: [['vault', 'in'], ['oracle', 'ok'], ['rate source', 'bad']], result: 'refused #7007', tone: 'bad' },
                  { q: TESTNET_VAULT, title: 'Direct dependency', dots: [['vault', 'in'], ['oracle', 'bad']], result: 'refused #7007', tone: 'bad' },
                  { q: TESTNET_REPOINT_VAULT, title: 'Re-point', dots: [['vault', 'in'], ['relay', 'warn'], ['source B', 'warn']], result: 'goes through', tone: 'warn' },
                ]} />
                <p className="pex-n" data-load style={{ ['--i' as string]: 6 }}>Re-point: every pin still matches; the baseline check caught it off-chain.</p>
              </Suspense>}
        </div>
      </section>
      <div id="pins-out" />
      <PageFooter note={<Footer net="testnet" />} />
      <InnerScript />
    </div>
  );
}
