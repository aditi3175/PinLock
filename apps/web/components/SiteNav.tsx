'use client';
// Site header from the approved home design, on every page: transparent on the dark band, blurred dark after
// scrolling, light while over the cream sheet (InnerScript sets those classes). Active page marked.
// Scan is the pill button, not a text link. Below 860px the page links move into a menu (button + panel).
import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { REPO, SHOW_GITHUB } from '../lib/flags';

export function SiteNav({ pinsHref }: { pinsHref: string }) {
  const path = usePathname() ?? '/';
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const items = [
    { href: pinsHref, base: '/pins', label: 'PINS' },
    { href: '/demo/', base: '/demo', label: 'DEMO' },
    { href: '/proof/', base: '/proof', label: 'PROOF' },
    { href: '/docs/', base: '/docs', label: 'DOCS' },
  ];
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); btn.current?.focus(); } };
    const away = (e: PointerEvent) => { const t = e.target as Node; if (!panel.current?.contains(t) && !btn.current?.contains(t)) setOpen(false); };
    const wide = () => { if (innerWidth > 860) setOpen(false); };
    addEventListener('keydown', key); addEventListener('pointerdown', away); addEventListener('resize', wide);
    return () => { removeEventListener('keydown', key); removeEventListener('pointerdown', away); removeEventListener('resize', wide); };
  }, [open]);
  const links = (cls?: string) => <>{items.map((it) => {
    const on = path === it.base || path.startsWith(`${it.base}/`);
    return <a key={it.base} className={cls} href={it.href} aria-current={on ? 'page' : undefined}>{it.label}</a>;
  })}{SHOW_GITHUB && <a className={cls} href={REPO}>GITHUB</a>}</>;
  return (
    <nav id="nav" aria-label="Main" className={open ? 'open' : undefined}><div className="wrap">
      <a className="logo" href="/"><svg width="26" height="26" viewBox="0 0 26 26" fill="none" aria-hidden="true"><path d="M13 2l10 5v12l-10 5-10-5V7z M3 7l10 5 10-5M13 12v12" stroke="#FF4F9A" strokeWidth="2" /></svg>PINLOCK</a>
      <div className="navl mono">{links()}</div>
      <a className="btn cream mag" href="/scan/">Scan an asset →</a>
      <button ref={btn} type="button" className="navb" aria-expanded={open} aria-controls="navmenu" aria-label={open ? 'Close menu' : 'Menu'} onClick={() => setOpen((o) => !o)}>
        <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">{open
          ? <path d="M4 4l12 12M16 4L4 16" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          : <path d="M3 6h14M3 14h14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />}</svg>
      </button>
    </div>
      <div ref={panel} id="navmenu" className="navm mono" hidden={!open}><div className="wrap">{links('navm-a')}</div></div>
    </nav>
  );
}
