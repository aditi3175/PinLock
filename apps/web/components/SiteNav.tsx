'use client';
// Site header. The home page uses the approved design's nav (transparent on the dark hero, blurred dark after
// scrolling, light over the cream sheet: HomeScript sets those classes). Inner pages keep the previous header
// until they move to the new design.
import { usePathname } from 'next/navigation';
import { Logo } from './Logo';
import { Nav } from './Nav';

export function SiteNav({ scanHref, pinsHref }: { scanHref: string; pinsHref: string }) {
  const path = usePathname() ?? '/';
  if (path === '/') {
    return (
      <nav id="nav" aria-label="Main"><div className="wrap">
        <a className="logo" href="/"><svg width="26" height="26" viewBox="0 0 26 26" fill="none" aria-hidden="true"><path d="M13 2l10 5v12l-10 5-10-5V7z M3 7l10 5 10-5M13 12v12" stroke="#FF4F9A" strokeWidth="2" /></svg>PINLOCK</a>
        <div className="navl mono"><a href={scanHref}>SCAN</a><a href={pinsHref}>PINS</a><a href="/demo/">TESTNET DEMO</a><a href="/proof/">PROOF</a><a href="/docs/">DOCS</a></div>
        <a className="btn cream mag" href={scanHref}>Scan an asset →</a>
      </div></nav>
    );
  }
  return (
    <header className="top">
      <div className="wrap">
        <a className="brand" href="/"><Logo /> Pinlock <span className="brand-lamp" title="locked" aria-hidden="true" /></a>
        <Nav scanHref={scanHref} pinsHref={pinsHref} />
      </div>
    </header>
  );
}
