import { Suspense } from 'react';
import { PinsPage } from '../../components/PinsPage';
import { SHOW_FINDINGS, TESTNET_VAULT } from '../../lib/flags';

const asset B = 'C…';

export default function Pins() {
  const snap: Record<string, string> = SHOW_FINDINGS
    ? { asset A: 'asset A', [asset B]: 'asset B-vault', [TESTNET_VAULT]: 'testnet-vault' }
    : { [TESTNET_VAULT]: 'testnet-vault' };
  return (
    <Suspense>
      <p className="lead">The Pinlock pins a protocol should set for the contracts it calls, and what those pins can't see.{' '}
        {SHOW_FINDINGS
          ? <>Try the asset B asset A vault: <a href={`/pins/?q=${asset B}`}>C…</a>.</>
          : <>Example: the <a href="/demo/">testnet vault-demo</a> <a href={`/pins/?q=${TESTNET_VAULT}`}>CBU5…BY5V</a>. It calls a PLD token and an oracle; the oracle was upgraded after the vault pinned it, so the Code hash below no longer matches the vault's stored pin.</>}</p>
      <PinsPage snap={snap} testnet={[TESTNET_VAULT]} defaultQ={SHOW_FINDINGS ? 'asset A' : TESTNET_VAULT} />
    </Suspense>
  );
}
