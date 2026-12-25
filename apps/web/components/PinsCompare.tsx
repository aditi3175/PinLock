'use client';
// Pins hero: the pin itself, big. The hash the vault stored for one dependency against the code that is
// live now, in 8-character blocks, for the selected example (from its recorded snapshot). On load the
// live line scrambles and settles block by block; differing blocks turn red, then the verdict lands.
// Reduced motion (and before JS): the settled picture.
import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';

export type CompareItem = {
  q: string; name: string; addr: string; via: string; by: string;
  stored: string; live: string; match: boolean; verdict: string; caption: string;
};

const BLOCKS = 4;
const HEX = '0123456789abcdef';
const blocks = (h: string) => Array.from({ length: BLOCKS }, (_, i) => h.slice(i * 8, i * 8 + 8));
const noise = () => Array.from({ length: 8 }, () => HEX[Math.floor(Math.random() * 16)]).join('');

export function PinsCompare({ items, defaultQ }: { items: CompareItem[]; defaultQ: string }) {
  const q = (useSearchParams().get('q') ?? defaultQ).trim();
  const c = items.find((x) => x.q === q) ?? items[0];
  const [settled, setSettled] = useState(BLOCKS);
  const [mix, setMix] = useState<string[] | null>(null);

  useEffect(() => {
    if (!c || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    setSettled(0);
    const scr = setInterval(() => setMix(Array.from({ length: BLOCKS }, noise)), 60);
    const timers: ReturnType<typeof setTimeout>[] = [];
    for (let k = 1; k <= BLOCKS; k++) timers.push(setTimeout(() => setSettled(k), 900 + k * 260));
    timers.push(setTimeout(() => { clearInterval(scr); setMix(null); }, 900 + BLOCKS * 260 + 20));
    return () => { clearInterval(scr); timers.forEach(clearTimeout); };
  }, [c?.q]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!c) return null;
  const s = blocks(c.stored);
  const l = blocks(c.live);
  const done = settled >= BLOCKS;
  return (
    <div className={`cmp${c.match ? ' same' : ' diff'}`} aria-label={`${c.name}: stored pin ${c.stored}, live code ${c.live}. ${c.verdict}`}>
      <div className="cmp-h" data-load style={{ ['--i' as string]: 3 }}>
        <span className="cmp-n">{c.name}</span>
        <span className="mono">{c.addr}</span>
        <span className="mono cmp-v">{c.via} pin · set by {c.by}</span>
      </div>
      <div className="cmp-rows" data-load style={{ ['--i' as string]: 4 }} aria-hidden="true">
        <span className="lab mono">pinned</span>
        <span className="hx">{s.map((b, i) => <span key={i} className={!c.match && b !== l[i] ? 'b x' : 'b'}>{b}</span>)}<span className="b more">…</span></span>
        <span className="lab mono">live</span>
        <span className="hx live">{l.map((b, i) => {
          const set = i < settled;
          const cls = !set ? 'b spin' : c.match || b === s[i] ? 'b ok' : 'b x';
          return <span key={i} className={cls}>{set || !mix ? b : mix[i]}</span>;
        })}<span className="b more">…</span></span>
      </div>
      <div className="cmp-f" data-load style={{ ['--i' as string]: 5 }}>
        <span className={`verdict${done ? ' on' : ''}`}><b>{c.match ? '=' : '≠'}</b>{c.verdict}</span>
        <p>{c.caption}</p>
      </div>
    </div>
  );
}
