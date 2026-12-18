import { Suspense } from 'react';
import { ScanPage } from '../../components/ScanPage';
import { SHOW_FINDINGS } from '../../lib/flags';
import { Footer } from '../../components/Footer';

export default function Scan() {
  return (
    <>
    <Suspense>
      {SHOW_FINDINGS
        ? <ScanPage snap={['asset G', 'asset A', 'USDY']} defaultQ="asset A" placeholder="asset G, CODE:ISSUER or a C… contract id" />
        : <ScanPage snap={[]} defaultQ="" placeholder="CODE:ISSUER or a C… contract id" />}
    </Suspense>
    <Footer net="mainnet" />
    </>
  );
}
