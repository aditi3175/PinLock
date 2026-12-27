import '../site.css';
import '../inner.css';
import './scan.css';
import { Suspense } from 'react';
import { Footer } from '../../components/Footer';
import { InnerScript } from '../../components/InnerScript';
import { PageFooter } from '../../components/PageFooter';
import { ScanPage } from '../../components/ScanPage';
import { publishedScans } from '../../lib/published';
import { pageMeta } from '../../lib/meta';

export const metadata = pageMeta('/scan/', 'Scan · Pinlock', 'Who can mint, freeze, upgrade or move funds for a Stellar asset or contract: each sensitive call is simulated with recording auth, and the signers it names are counted as on-chain keys.');

// Scan layout: centred dark hero with the search; a result adds the power map (dark) and a flat cream band
// with the tables (components/ScanView.tsx). No rounded sheet.
export default function Scan() {
  return (
    <div className="scanpage">
      <section className="scanhero">
        <div className="wrap">
          <p className="mono scan-eyebrow" data-load>Pinlock Scan · mainnet, read-only</p>
          <h1 data-load style={{ ['--i' as string]: 1 }}>Who can move this asset?</h1>
          <p className="scan-lead" data-load style={{ ['--i' as string]: 2 }}>Who can mint, freeze, upgrade or move funds for a Stellar asset or contract: each sensitive call is simulated with recording auth, and the signers it names are counted as on-chain keys.</p>
        </div>
      </section>
      <div data-load style={{ ['--i' as string]: 3 }}><Suspense>
        <ScanPage snap={publishedScans()} defaultQ="" tries={publishedScans()} placeholder="CODE:ISSUER or a C… contract id" />
      </Suspense></div>
      <PageFooter note={<Footer net="mainnet" />} />
      <InnerScript />
    </div>
  );
}
