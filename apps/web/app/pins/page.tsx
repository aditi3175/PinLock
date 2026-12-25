import '../site.css';
import '../inner.css';
import './pins.css';
import { Suspense } from 'react';
import { PinsPage } from '../../components/PinsPage';
import { PinsExamples } from '../../components/PinsExamples';
import { PinsCompare, type CompareItem } from '../../components/PinsCompare';
import { readData } from '../../lib/files';
import type { PinsData } from '../../lib/types';
import { InnerScript } from '../../components/InnerScript';
import { PageFooter } from '../../components/PageFooter';
import { isPublished } from '../../lib/published';
import { TESTNET_DEEP_VAULT, TESTNET_REPOINT_VAULT, TESTNET_VAULT } from '../../lib/flags';
import { testnetLabels } from '../../lib/labels';
import { Footer } from '../../components/Footer';

const asset B = 'C…';


const shortA = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

/** The hero's comparison for one example, from its recorded snapshot: the first pin that no longer
 *  matches (stored hash vs live code), else the first code pin that still matches. */
function compareFor(q: string, file: string, labels: Record<string, string>): CompareItem | null {
  const d = readData<PinsData>(`pins-${file}.json`);
  if (!d) return null;
  const pins = d.plan.pins;
  const code = (x: (typeof pins)[number]) => (x.pin === 'Code' && x.stored?.found && x.stored.value.pin === 'Code' ? x.stored.value.hash : null);
  const bad = pins.find((x) => x.pin === 'Code' && code(x) && x.check && !x.check.ok);
  const x = bad ?? pins.find((y) => y.pin === 'Code' && code(y) && y.check?.ok);
  if (!x || x.pin !== 'Code') return null;
  const nm = (a: string) => labels[a] ?? shortA(a);
  const by = nm(d.plan.input);
  const unpinned = pins.filter((y) => !y.stored?.found).map((y) => nm(y.dep));
  const ck = x.check && !x.check.ok ? x.check : null;
  return {
    q, name: nm(x.dep), addr: shortA(x.dep), via: x.via ?? 'direct', by,
    stored: code(x)!, live: x.hash, match: !ck,
    verdict: ck ? `#${ck.code} ${ck.name}` : 'pin matches',
    caption: ck
      ? `Its code changed after ${by} pinned it, so every call that checks this pin is refused on-chain.`
      : `Same code, so the pin still matches. ${unpinned.length ? `But it now reads ${unpinned.join(', ')}, which no pin covers, so the call goes through.` : ''}`.trim(),
  };
}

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
  const labels = testnetLabels();
  const compare = [
    compareFor(TESTNET_DEEP_VAULT, 'testnet-deep', labels),
    compareFor(TESTNET_VAULT, 'testnet-vault', labels),
    compareFor(TESTNET_REPOINT_VAULT, 'testnet-repoint', labels),
  ].filter((x): x is CompareItem => x !== null);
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
          {vault
            ? <p className="small" data-load style={{ ['--i' as string]: 3 }}>Try the asset B asset A vault: <a href={`/pins/?q=${asset B}`}>C…</a>.</p>
            : <Suspense><PinsCompare defaultQ={defaultQ} items={compare} /></Suspense>}
          <div className="ph-search">
            <label className="mono pq-k" htmlFor="pins-q" data-load style={{ ['--i' as string]: 6 }}>Check any contract you integrate (C…) or an asset</label>
            <div data-load style={{ ['--i' as string]: 6 }}>
              <Suspense fallback={<p className="muted" role="status">Loading…</p>}>
                <PinsPage snap={snap} testnet={[TESTNET_VAULT, TESTNET_DEEP_VAULT, TESTNET_REPOINT_VAULT]} defaultQ={defaultQ} labels={labels} />
              </Suspense>
            </div>
            {!vault && <Suspense><PinsExamples defaultQ={defaultQ} items={[
              { q: TESTNET_DEEP_VAULT, title: 'Deep dependency', result: 'refused #7007', tone: 'bad' },
              { q: TESTNET_VAULT, title: 'Direct dependency', result: 'refused #7007', tone: 'bad' },
              { q: TESTNET_REPOINT_VAULT, title: 'Re-point', result: 'goes through', tone: 'warn' },
            ]} /></Suspense>}
          </div>
        </div>
      </section>
      <div id="pins-out" />
      <PageFooter note={<Footer net="testnet" />} />
      <InnerScript />
    </div>
  );
}
