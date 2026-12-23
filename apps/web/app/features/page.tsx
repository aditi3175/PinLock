import '../site.css';
import '../inner.css';
import { PageShell } from '../../components/PageShell';
import { FeatureDetails } from '../../components/FeatureDetails';

export const metadata = { title: 'How it works · Pinlock' };

/** Kept for old links: the same details as the bottom of the home page. */
export default function Features() {
  return (
    <PageShell label="Features" title="How it works" id="what-it-does"
      lead={<p>What Pinlock does and doesn&apos;t do, in full. Evidence for every statement: <a href="/proof/">Proof</a>. Integration guide: <a href="/docs/">Docs</a>.</p>}>
      <FeatureDetails open />
    </PageShell>
  );
}
