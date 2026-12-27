import './site.css';
import './notfound.css';
import { PageFooter } from '../components/PageFooter';

export const metadata = { title: 'Page not found · Pinlock', robots: { index: false }, alternates: { canonical: null } };

/** Any URL that isn't a page (the static export writes this as 404.html, served with HTTP 404). */
export default function NotFound() {
  return (
    <div className="nfpage">
      <section className="nf">
        <div className="wrap">
          <p className="mono nf-k" data-load>● 404</p>
          <h1 data-load style={{ ['--i' as string]: 1 }}>Page not found</h1>
          <p className="nf-lead" data-load style={{ ['--i' as string]: 2 }}>No page on this site has that address.</p>
          <div className="nf-go" data-load style={{ ['--i' as string]: 3 }}>
            <a className="btn pink" href="/">Home</a>
            <a className="btn ghost" href="/demo/">Demo</a>
            <a className="btn ghost" href="/proof/">Proof</a>
            <a className="btn ghost" href="/scan/">Scan</a>
          </div>
        </div>
      </section>
      <PageFooter />
    </div>
  );
}
