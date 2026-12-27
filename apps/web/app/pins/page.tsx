import '../site.css';
import '../inner.css';
import './pins.css';
import { Suspense } from 'react';
import { PinsPage } from '../../components/PinsPage';
import { PinsExamples } from '../../components/PinsExamples';
import { InnerScript } from '../../components/InnerScript';
import { PageFooter } from '../../components/PageFooter';
import { defaultPin, publishedPins, vaultExample } from '../../lib/published';
import { TESTNET_DEEP_VAULT, TESTNET_REPOINT_VAULT, TESTNET_VAULT } from '../../lib/flags';
import { testnetLabels } from '../../lib/labels';
import { pageMeta } from '../../lib/meta';



export const metadata = pageMeta('/pins/', 'Pins · Pinlock', "The pins a protocol should set for the contracts it calls, directly or through another contract, and what those pins can't see.");

// Layout: a dark hero (title, search, example tabs), then the result in two full-screen
// sections rendered into #pins-out (components/PinsView.tsx): cream dependency map, dark details.
export default function Pins() {
  const vx = vaultExample();
  const snap: Record<string, string> = {
    ...Object.fromEntries(Object.entries(publishedPins()).map(([name, input]) => [input, name])),
    [TESTNET_VAULT]: 'testnet-vault', [TESTNET_DEEP_VAULT]: 'testnet-deep', [TESTNET_REPOINT_VAULT]: 'testnet-repoint',
  };
  const defaultQ = defaultPin() ?? TESTNET_DEEP_VAULT;
  const labels = testnetLabels();
  return (
    <div className="pinspage">
      <section className="phero">
        <div className="wrap">
          <div className="ph-top">
            <div>
              <p className="mono pk" data-load>● Pins</p>
              <h1 data-load style={{ ['--i' as string]: 1 }}>Pins for a contract</h1>
            </div>
            <p className="plead" data-load style={{ ['--i' as string]: 2 }}>The pins a protocol should set for the contracts it calls, directly or through another contract, and what those pins can&apos;t see.</p>
          </div>
          <div className="ph-search" data-load style={{ ['--i' as string]: 3 }}>
            <Suspense fallback={<p className="muted" role="status">Loading…</p>}>
              <PinsPage snap={snap} testnet={[TESTNET_VAULT, TESTNET_DEEP_VAULT, TESTNET_REPOINT_VAULT]} defaultQ={defaultQ} labels={labels} />
            </Suspense>
          </div>
          {vx
            ? <p className="small" data-load style={{ ['--i' as string]: 4 }}>{vx.lead}<a href={`/pins/?q=${vx.input}`}>{vx.short}</a>.</p>
            : <Suspense>
                <PinsExamples defaultQ={defaultQ} items={[
                  { q: TESTNET_DEEP_VAULT, title: 'Deep dependency' },
                  { q: TESTNET_VAULT, title: 'Direct dependency' },
                  { q: TESTNET_REPOINT_VAULT, title: 'Re-pointed source' },
                ]} />
              </Suspense>}
        </div>
      </section>
      <div id="pins-out" />
      <PageFooter />
      <InnerScript />
    </div>
  );
}
