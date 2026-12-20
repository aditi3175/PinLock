import { Suspense } from 'react';
import { ScanPage } from '../../components/ScanPage';
import { SHOW_FINDINGS } from '../../lib/flags';
import { Footer } from '../../components/Footer';

export default function Scan() {
  return (
    <>
    <div className="eyebrow">Pinlock Scan · mainnet · read-only</div>
    <p className="lead">Who can mint, freeze, upgrade or move funds for a Stellar asset or contract: each sensitive call is simulated with recording auth, and the signers it names are counted as on-chain keys.</p>
    <Suspense>
      {SHOW_FINDINGS
        ? <ScanPage snap={['asset G', 'asset A', 'USDY']} defaultQ="asset A" placeholder="asset G, CODE:ISSUER or a C… contract id" />
        : <ScanPage snap={[]} defaultQ="" placeholder="CODE:ISSUER or a C… contract id" />}
    </Suspense>
    <Footer net="mainnet" />
    </>
  );
}
