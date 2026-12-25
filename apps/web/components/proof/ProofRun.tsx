'use client';
// Proof hero: one tile per claim, grouped by topic. On load the tiles are counted off one by one, the
// way verify:claims walks the ledger; the counter follows. Before JS and with reduced motion: all shown.
import { useEffect, useState } from 'react';

export type RunGroup = { name: string; ids: string[] };

export function ProofRun({ groups, pieces }: { groups: RunGroup[]; pieces: number }) {
  const total = groups.reduce((n, g) => n + g.ids.length, 0);
  const [n, setN] = useState(total);

  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    setN(0);
    let raf = 0;
    const t0 = performance.now() + 700;
    const dur = 2200;
    const tick = (t: number) => {
      const p = Math.min(1, Math.max(0, (t - t0) / dur));
      setN(Math.round(total * (1 - Math.pow(1 - p, 2))));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [total]);

  let k = 0;
  return (
    <div className="pf-run">
      <div className="pf-groups">
        {groups.map((g, gi) => (
          <div key={g.name} className="pf-g" data-load style={{ ['--i' as string]: gi + 3 }}>
            <div className="pf-gh"><b>{g.name}</b><span className="mono">{g.ids.length}</span></div>
            <div className="pf-tiles" style={{ ['--c' as string]: Math.min(g.ids.length, 8) }}>
              {g.ids.map((id) => {
                const on = k++ < n;
                return <a key={id} href={`#${id}`} className={`pf-t${on ? ' on' : ''}`} title={id} aria-label={`Claim ${id}`}><span>{id}</span></a>;
              })}
            </div>
          </div>
        ))}
      </div>
      <div className="pf-term mono" data-load style={{ ['--i' as string]: 10 }}>
        <span className="pf-cmd">$ npm run verify:claims</span>
        <span className="pf-out"><b>{n}</b> / {total} claims · {pieces} pieces of evidence · exits 1 if any is missing</span>
      </div>
    </div>
  );
}
