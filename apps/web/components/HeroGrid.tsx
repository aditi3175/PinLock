'use client';
// Home hero background, ported from outreach/private/design/pinlock-hero-grid.html: a blueprint grid
// (48px cells, 36px on phones) with a radial fade at the edges, a darker area behind the text, and a
// brighter copy of the grid that follows the pointer. Purely decorative (aria-hidden).
import { useEffect, useRef } from 'react';

export function HeroGrid() {
  const spot = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const s = spot.current, hero = s?.parentElement;
    if (!s || !hero) return;
    const move = (e: PointerEvent) => {
      const r = hero.getBoundingClientRect();
      s.style.setProperty('--mx', `${e.clientX - r.left}px`);
      s.style.setProperty('--my', `${e.clientY - r.top}px`);
    };
    hero.addEventListener('pointermove', move);
    return () => hero.removeEventListener('pointermove', move);
  }, []);
  return (
    <>
      <div className="hg-grid" aria-hidden="true" />
      <div className="hg-spot" ref={spot} aria-hidden="true" />
      <div className="hg-calm" aria-hidden="true" />
    </>
  );
}
