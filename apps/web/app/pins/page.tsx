import '../site.css';
import '../inner.css';
import './pins.css';
import { Suspense } from 'react';
import { PinsPage } from '../../components/PinsPage';
import { PinsExamples } from '../../components/PinsExamples';
import { PinsChain, type Chain, type ChainNode } from '../../components/PinsChain';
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

/** The hero chain for one example, from its recorded snapshot: the call path to the first pin that
 *  no longer matches, else to the first dependency nothing pins (a re-point). */
function chainFor(q: string, file: string, labels: Record<string, string>): Chain | null {
  const d = readData<PinsData>(`pins-${file}.json`);
  if (!d) return null;
  const p = d.plan;
  const nm = (a: string) => labels[a] ?? shortA(a);
  const bad = p.pins.find((x) => x.check && !x.check.ok && x.stored?.found);
  const open = p.pins.find((x) => !x.stored?.found);
  const tgt = bad ?? open;
  if (!tgt?.path?.length) return null;
  const byAddr = new Map(p.pins.map((x) => [x.dep, x]));
  const nodes: ChainNode[] = tgt.path.map((a, i): ChainNode => {
    if (i === 0) return { name: nm(a), addr: shortA(a), state: 'input', note: `pins ${p.pins.filter((x) => x.stored?.found).length} of ${p.pins.length} dependencies` };
    if (a === tgt.dep) return bad
      ? { name: nm(a), addr: shortA(a), state: 'bad', note: '✗ code changed since pinned' }
      : { name: nm(a), addr: shortA(a), state: 'open', note: 'not pinned' };
    const x = byAddr.get(a);
    return { name: nm(a), addr: shortA(a), state: 'ok', note: x?.stored?.found ? '✓ unchanged, pin matches' : 'not pinned' };
  });
  // "the relay oracle", "the rate source"; names like "source B" or a short address stay bare
  const the = (n: string) => (/^(source [A-Z]|[A-Z0-9]{4}…)/.test(n) ? n : `the ${n}`);
  const v = nm(p.input), end = the(nm(tgt.dep)), mid = nodes.length > 2 ? the(nodes[1].name) : null;
  const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
  const ghost = !bad && p.unreached?.length ? { name: nm(p.unreached[0].dep), note: 'pinned, no longer reached' } : undefined;
  return {
    q, nodes, ghost,
    end: bad ? 'bad' : 'through',
    stamp: bad && bad.check && !bad.check.ok ? `#${bad.check.code}` : 'GOES THROUGH',
    caption: bad
      ? (mid ? `${cap(mid)} is unchanged, but ${end} was upgraded after ${v} pinned it, so the deposit is refused on-chain with #${bad.check && !bad.check.ok ? bad.check.code : ''} ${bad.check && !bad.check.ok ? bad.check.name : ''}.`
             : `${cap(end)} was upgraded after ${v} pinned it, so the deposit is refused on-chain with #${bad.check && !bad.check.ok ? bad.check.code : ''} ${bad.check && !bad.check.ok ? bad.check.name : ''}.`)
      : `Every pin still matches, but ${mid ?? v} now reads ${end}, which no pin covers, so the deposit goes through. The baseline check flags it off-chain.`,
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
  const chains = [
    chainFor(TESTNET_DEEP_VAULT, 'testnet-deep', labels),
    chainFor(TESTNET_VAULT, 'testnet-vault', labels),
    chainFor(TESTNET_REPOINT_VAULT, 'testnet-repoint', labels),
  ].filter((x): x is Chain => x !== null);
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
            : <Suspense>
                <PinsExamples defaultQ={defaultQ} items={[
                  { q: TESTNET_DEEP_VAULT, title: 'Deep dependency', result: 'refused #7007', tone: 'bad' },
                  { q: TESTNET_VAULT, title: 'Direct dependency', result: 'refused #7007', tone: 'bad' },
                  { q: TESTNET_REPOINT_VAULT, title: 'Re-point', result: 'goes through', tone: 'warn' },
                ]} />
                <PinsChain defaultQ={defaultQ} items={chains} />
              </Suspense>}
          <div className="ph-search" data-load style={{ ['--i' as string]: 6 }}>
            <Suspense fallback={<p className="muted" role="status">Loading…</p>}>
              <PinsPage snap={snap} testnet={[TESTNET_VAULT, TESTNET_DEEP_VAULT, TESTNET_REPOINT_VAULT]} defaultQ={defaultQ} labels={labels} />
            </Suspense>
          </div>
        </div>
      </section>
      <div id="pins-out" />
      <PageFooter note={<Footer net="testnet" />} />
      <InnerScript />
    </div>
  );
}
