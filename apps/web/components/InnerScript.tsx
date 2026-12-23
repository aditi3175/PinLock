'use client';
// Inner pages: the same interaction layer as the home design (nav state over dark/cream, magnetic buttons,
// card tilt on hover, reveal-on-scroll). Respects prefers-reduced-motion like the home page.
import { useEffect } from 'react';

export function InnerScript() {
  useEffect(() => {
    const off: (() => void)[] = [];
    const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const nav = document.getElementById('nav'), sheet = document.getElementById('sheet'), end = document.getElementById('end');
    const onScroll = () => {
      nav?.classList.toggle('solid', scrollY > 20);
      // /proof: border under the search + filter bar only while it is stuck under the nav
      document.querySelectorAll<HTMLElement>('.searchbar').forEach((b) => b.classList.toggle('stuck', getComputedStyle(b).position === 'sticky' && b.getBoundingClientRect().top <= 77 && scrollY > 0));
      if (sheet && end) nav?.classList.toggle('light', sheet.getBoundingClientRect().top < 76 && end.getBoundingClientRect().top > innerHeight * 0.4);
    };
    addEventListener('scroll', onScroll, { passive: true }); onScroll(); off.push(() => removeEventListener('scroll', onScroll));
    const bind = (el: HTMLElement, ev: string, fn: (e: PointerEvent) => void) => { el.addEventListener(ev, fn as EventListener); off.push(() => el.removeEventListener(ev, fn as EventListener)); };
    if (!RM && matchMedia('(hover:hover)').matches) {
      document.querySelectorAll<HTMLElement>('.mag').forEach((b) => { bind(b, 'pointermove', (e) => { const r = b.getBoundingClientRect(); b.style.transform = `translate(${(e.clientX - r.left - r.width / 2) * 0.25}px,${(e.clientY - r.top - r.height / 2) * 0.35}px)`; }); bind(b, 'pointerleave', () => { b.style.transform = ''; }); });
      // tilt: cards on the sheet (links and panels), not details/disclosure cards or table wrappers
      document.querySelectorAll<HTMLElement>('.isheet .card:not(details):not(.notilt)').forEach((c) => { bind(c, 'pointermove', (e) => { const r = c.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5; c.style.transform = `perspective(900px) rotateX(${-y * 4}deg) rotateY(${x * 5}deg) translateY(-4px)`; }); bind(c, 'pointerleave', () => { c.style.transform = ''; }); });
    }
    const io = new IntersectionObserver((es) => es.forEach((en) => { if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); } }), { threshold: 0.2 });
    document.querySelectorAll('.rv').forEach((x) => (RM ? x.classList.add('in') : io.observe(x))); off.push(() => io.disconnect());
    return () => off.forEach((f) => f());
  }, []);
  return null;
}
