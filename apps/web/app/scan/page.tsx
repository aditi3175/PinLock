import '../site.css';
import '../inner.css';
import { PageShell } from '../../components/PageShell';
import { Suspense } from 'react';
import { ScanPage } from '../../components/ScanPage';
import { publishedScans } from '../../lib/published';
import { Footer } from '../../components/Footer';

export const metadata = { title: 'Scan · Pinlock' };

export default function Scan() {
  return (
    <PageShell label="Mainnet · read-only" title="Pinlock Scan" note={<Footer net="mainnet" />} lead={<p>Who can mint, freeze, upgrade or move funds for a Stellar asset or contract: each sensitive call is simulated with recording auth, and the signers it names are counted as on-chain keys.</p>}>
    <Suspense>
      <ScanPage snap={publishedScans()} defaultQ={publishedScans()[0] ?? ''} placeholder="CODE:ISSUER or a C… contract id" />
    </Suspense>
    </PageShell>
  );
}
