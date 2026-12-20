import { Suspense } from 'react';
import { PinsPage } from '../../components/PinsPage';
import { SHOW_FINDINGS, TESTNET_DEEP_VAULT, TESTNET_VAULT } from '../../lib/flags';
import { Footer } from '../../components/Footer';

const asset B = 'C…';

export default function Pins() {
  const snap: Record<string, string> = SHOW_FINDINGS
    ? { asset A: 'asset A', [asset B]: 'asset B-vault', [TESTNET_VAULT]: 'testnet-vault', [TESTNET_DEEP_VAULT]: 'testnet-deep' }
    : { [TESTNET_VAULT]: 'testnet-vault', [TESTNET_DEEP_VAULT]: 'testnet-deep' };
  return (
    <>
      <p className="lead">The Pinlock pins a protocol should set for the contracts it calls, and what those pins can't see.{' '}
        {SHOW_FINDINGS
          ? <>Try the asset B asset A vault: <a href={`/pins/?q=${asset B}`}>C…</a>.</>
          : <>Testnet examples from the <a href="/demo/">vault-demo</a>:{' '}
            <a href={`/pins/?q=${TESTNET_DEEP_VAULT}`}>CALC…2PP5</a> calls an oracle that can't be upgraded, but the oracle reads its rate from a contract that was upgraded after the vault pinned it. The tree shows that contract as an indirect pin, and deposits are refused.{' '}
            <a href={`/pins/?q=${TESTNET_VAULT}`}>CBU5…BY5V</a> is the simpler case: its oracle itself was upgraded.</>}</p>
      {/* Fallback shows until the page's script loads; Loader then shows its own "Loading…" while the data loads. */}
      <Suspense fallback={<p className="muted" role="status">Loading…</p>}>
        <PinsPage snap={snap} testnet={[TESTNET_VAULT, TESTNET_DEEP_VAULT]} defaultQ={SHOW_FINDINGS ? 'asset A' : TESTNET_DEEP_VAULT} />
      </Suspense>
    <Footer net="testnet" />
    </>
  );
}
