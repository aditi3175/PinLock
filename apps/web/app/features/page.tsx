import { FeatureDetails } from '../../components/FeatureDetails';

export const metadata = { title: 'How it works · Pinlock' };

/** Kept for old links: the same details as the bottom of the home page. */
export default function Features() {
  return (
    <div className="page">
      <h1>How it works</h1>
      <p className="lead">The details behind each card on the <a href="/">home page</a> (they are also at its bottom). Evidence for every statement: <a href="/proof/">Proof</a>. Integration guide: <a href="/docs/">Docs</a>.</p>
      <FeatureDetails />
    </div>
  );
}
