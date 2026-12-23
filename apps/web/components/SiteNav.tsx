'use client';
// Site header from the approved home design, on every page: transparent on the dark band, blurred dark after
// scrolling, light while over the cream sheet (HomeScript / InnerScript set those classes). Active page marked.
import { usePathname } from 'next/navigation';

export function SiteNav({ scanHref, pinsHref }: { scanHref: string; pinsHref: string }) {
  const path = usePathname() ?? '/';
  const items = [
    { href: scanHref, base: '/scan', label: 'SCAN' },
    { href: pinsHref, base: '/pins', label: 'PINS' },
    { href: '/demo/', base: '/demo', label: 'TESTNET DEMO' },
    { href: '/proof/', base: '/proof', label: 'PROOF' },
    { href: '/docs/', base: '/docs', label: 'DOCS' },
  ];
  return (
    <nav id="nav" aria-label="Main"><div className="wrap">
      <a className="logo" href="/"><svg width="26" height="26" viewBox="0 0 26 26" fill="none" aria-hidden="true"><path d="M13 2l10 5v12l-10 5-10-5V7z M3 7l10 5 10-5M13 12v12" stroke="#FF4F9A" strokeWidth="2" /></svg>PINLOCK</a>
      <div className="navl mono">{items.map((it) => {
        const on = path === it.base || path.startsWith(`${it.base}/`);
        return <a key={it.base} href={it.href} aria-current={on ? 'page' : undefined}>{it.label}</a>;
      })}</div>
      <a className="btn cream mag" href={scanHref}>Scan an asset →</a>
    </div></nav>
  );
}
