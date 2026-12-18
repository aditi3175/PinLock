import { Suspense } from 'react';
import { PinsPage } from '../../components/PinsPage';
import { SHOW_FINDINGS, TESTNET_VAULT } from '../../lib/flags';
import { Footer } from '../../components/Footer';

const asset B = 'C…';

export default function Pins() {
  const snap: Record<string, string> = SHOW_FINDINGS
    ? { asset A: 'asset A', [asset B]: 'asset B-vault', [TESTNET_VAULT]: 'testnet-vault' }
    : { [TESTNET_VAULT]: 'testnet-vault' };
  return (
    <>
      <p className="lead">The Pinlock pins a protocol should set for the contracts it calls, and what those pins can't see.{' '}
        {SHOW_FINDINGS
          ? <>Try the asset B asset A vault: <a href={`/pins/?q=${asset B}`}>C…</a>.</>
          : <>Example: the <a href="/demo/">testnet vault-demo</a> <a href={`/pins/?q=${TESTNET_VAULT}`}>CBU5…BY5V</a>. It calls a PLD token and an oracle; the oracle was upgraded after the vault pinned it, so its live Code hash no longer matches the vault's stored pin, and deposits are refused.</>}</p>
      {/* Fallback shows until the page's script loads; Loader then shows its own "Loading…" while the data loads. */}
      <Suspense fallback={<p className="muted" role="status">Loading…</p>}>
        <PinsPage snap={snap} testnet={[TESTNET_VAULT]} defaultQ={SHOW_FINDINGS ? 'asset A' : TESTNET_VAULT} />
      </Suspense>
    <Footer net="testnet" />
    </>
  );
}
