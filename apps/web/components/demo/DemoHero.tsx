'use client';
import { useEffect, useRef, useState } from 'react';

type Chip = { ledger: string; label: string; tone: 'ok' | 'up' | 'bad' };

/** Hero counter: the ledger's last two digits roll up to the refused ledger, the chips for the ledgers
 *  before it light up in turn, then the REFUSED stamp lands. Starts when it is on screen; with reduced
 *  motion (and before JS) it shows the end state. */
export function DemoHero({ prefix, last, chips }: { prefix: string; last: number; chips: Chip[] }) {
  const from = last - 4;
  const [v, setV] = useState(last);
  const [stamp, setStamp] = useState(true);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || !box.current) return;
    setV(from); setStamp(false);
    let iv: ReturnType<typeof setInterval> | undefined;
    let t1: ReturnType<typeof setTimeout> | undefined;
    let t2: ReturnType<typeof setTimeout> | undefined;
    const io = new IntersectionObserver((es) => {
      if (!es[0].isIntersecting) return;
      io.disconnect();
      t1 = setTimeout(() => {
        iv = setInterval(() => setV((x) => {
          if (x + 1 >= last) { clearInterval(iv); t2 = setTimeout(() => setStamp(true), 320); }
          return Math.min(last, x + 1);
        }), 520);
      }, 900);
    }, { threshold: 0.4 });
    io.observe(box.current);
    return () => { io.disconnect(); clearInterval(iv); clearTimeout(t1); clearTimeout(t2); };
  }, [from, last]);

  const digits = Array.from({ length: 5 }, (_, i) => String(from + i).padStart(2, '0'));
  const firstChip = last - chips.length + 1;
  return (
    <div ref={box}>
      <div className="odo-box" data-load style={{ ['--i' as string]: 1 }}>
        <div className="odo-top"><span className="mono">ledger</span><span className={`stamp${stamp ? '' : ' off'}`} aria-hidden="true">REFUSED</span></div>
        <div className="odo" aria-label={`ledger ${prefix}${last}`}>
          {prefix}<span className="roll" aria-hidden="true"><span className="strip" style={{ transform: `translateY(-${(v - from) * 0.9}em)` }}>{digits.map((d) => <span key={d}>{d}</span>)}</span></span>
        </div>
      </div>
      <div className="mini" data-load style={{ ['--i' as string]: 3 }}>
        {chips.map((c, i) => <span key={c.ledger} className={`t-${c.tone}${v >= firstChip + i ? ' on' : ''}`}><b>{c.ledger}</b>{c.label}</span>)}
      </div>
    </div>
  );
}
