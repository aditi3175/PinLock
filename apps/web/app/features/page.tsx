import '../globals.css';
import { FeatureDetails } from '../../components/FeatureDetails';

export const metadata = { title: 'How it works · Pinlock' };

/** Kept for old links: the same details as the bottom of the home page. */
export default function Features() {
  return (
    <div className="page">
      <h1>How it works</h1>
      <p className="lead">The same details as on the <a href="/">home page</a>, all open. Evidence for every statement: <a href="/proof/">Proof</a>. Integration guide: <a href="/docs/">Docs</a>.</p>
      <FeatureDetails open />
    </div>
  );
}
