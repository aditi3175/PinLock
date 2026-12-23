import '../site.css';
import '../inner.css';
import { PageShell } from '../../components/PageShell';
import { Suspense } from 'react';
import { PinsPage } from '../../components/PinsPage';
import { isPublished } from '../../lib/published';
import { TESTNET_DEEP_VAULT, TESTNET_REPOINT_VAULT, TESTNET_VAULT } from '../../lib/flags';
import { testnetLabels } from '../../lib/labels';
import { Footer } from '../../components/Footer';

const asset B = 'C…';

export const metadata = { title: 'Pins · Pinlock' };

export default function Pins() {
  const vault = isPublished('asset B') && isPublished('asset A');
  const snap: Record<string, string> = {
    ...(isPublished('asset A') ? { asset A: 'asset A' } : {}),
    ...(vault ? { [asset B]: 'asset B-vault' } : {}),
    [TESTNET_VAULT]: 'testnet-vault', [TESTNET_DEEP_VAULT]: 'testnet-deep', [TESTNET_REPOINT_VAULT]: 'testnet-repoint',
  };
  return (
    <PageShell label="Pins" title="Pins for a contract" note={<Footer net="testnet" />}
      lead={<p>The Pinlock pins a protocol should set for the contracts it calls (directly or through another contract), and what those pins can&apos;t see.</p>}>
      {vault
        ? <p className="small">Try the asset B asset A vault: <a href={`/pins/?q=${asset B}`}>C…</a>.</p>
        : <div className="grid g3" style={{ marginBottom: 22 }}>
            <a className="card" href={`/pins/?q=${TESTNET_DEEP_VAULT}`}>
              <span className="badge b-bad">deep dependency</span>
              <h3 style={{ marginTop: 8 }}>Vault → oracle → rate source</h3>
              <p className="small muted" style={{ margin: 0 }}>The oracle can&apos;t be upgraded, but the contract it reads its rate from was upgraded after the vault pinned it. The tree shows that contract as an indirect pin, and deposits are refused.</p>
            </a>
            <a className="card" href={`/pins/?q=${TESTNET_VAULT}`}>
              <span className="badge b-bad">direct dependency</span>
              <h3 style={{ marginTop: 8 }}>Vault → oracle</h3>
              <p className="small muted" style={{ margin: 0 }}>The simpler case: the oracle itself was upgraded after pinning. All three are testnet vault-demo instances (see the demo).</p>
            </a>
            <a className="card" href={`/pins/?q=${TESTNET_REPOINT_VAULT}`}>
              <span className="badge b-warn">re-point</span>
              <h3 style={{ marginTop: 8 }}>Vault → relay with a setter</h3>
              <p className="small muted" style={{ margin: 0 }}>The relay was switched to another rate source with <code>set_source</code>, with no code change. Every pin still matches and deposits go through at the new rate; the baseline check caught it off-chain.</p>
            </a>
          </div>}
      {/* Fallback shows until the page's script loads; Loader then shows its own "Loading…" while the data loads. */}
      <Suspense fallback={<p className="muted" role="status">Loading…</p>}>
        <PinsPage snap={snap} testnet={[TESTNET_VAULT, TESTNET_DEEP_VAULT, TESTNET_REPOINT_VAULT]} defaultQ={isPublished('asset A') ? 'asset A' : TESTNET_DEEP_VAULT} labels={testnetLabels()} />
      </Suspense>
    </PageShell>
  );
}
