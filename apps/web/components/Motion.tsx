'use client';
// One small observer for the whole site (no motion library):
//  - [data-reveal]: fades/slides in once when it enters the viewport (CSS does the motion, <= 300 ms).
//  - [data-countup]: counts up once to the number already in the HTML, then restores that exact text.
//  - header.top gets .scrolled after the page scrolls (blurred background).
// Under prefers-reduced-motion everything is shown immediately and numbers don't count.
import { useEffect } from 'react';

const parse = (s: string) => {
  const m = /^([^0-9]*)([0-9][0-9,]*(?:\.[0-9]+)?)(.*)$/.exec(s);
  if (!m) return null;
  const n = Number(m[2].replace(/,/g, ''));
  return { pre: m[1], n, post: m[3], dec: (m[2].split('.')[1] ?? '').length, comma: m[2].includes(',') };
};

function countUp(el: HTMLElement) {
  const final = el.dataset.countup ?? el.textContent ?? '';
  const p = parse(final);
  if (!p) return;
  const t0 = performance.now(), dur = 900;
  const fmt = (v: number) => {
    const s = v.toFixed(p.dec);
    return p.comma ? Number(s).toLocaleString('en-US', { minimumFractionDigits: p.dec, maximumFractionDigits: p.dec }) : s;
  };
  const step = (t: number) => {
    const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
    el.textContent = k < 1 ? `${p.pre}${fmt(p.n * e)}${p.post}` : final; // the last frame is the exact original text
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

export function Motion() {
  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    document.documentElement.classList.add('js');
    const header = document.querySelector('header.top');
    const onScroll = () => header?.classList.toggle('scrolled', window.scrollY > 8);
    onScroll(); window.addEventListener('scroll', onScroll, { passive: true });

    const items = Array.from(document.querySelectorAll<HTMLElement>('[data-reveal], [data-countup]'));
    if (reduced || !('IntersectionObserver' in window)) {
      items.forEach((el) => el.classList.add('in'));
      return () => window.removeEventListener('scroll', onScroll);
    }
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        const el = e.target as HTMLElement;
        el.classList.add('in');
        if (el.dataset.countup !== undefined) countUp(el);
        io.unobserve(el);
      }
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.12 });
    items.forEach((el) => io.observe(el));
    return () => { io.disconnect(); window.removeEventListener('scroll', onScroll); };
  }, []);
  return null;
}
