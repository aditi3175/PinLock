'use client';
// Pins hero: the selected example's call path as one big chain. A deposit travels from the vault,
// passes each contract whose pin matches, and either stops at the one that changed (#7007 stamp)
// or reaches a contract nothing pins ("goes through"). Paths and states come from the recorded
// snapshot (app/pins/page.tsx). Reduced motion (and before JS): the end state.
import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';

export type ChainNode = { name: string; addr: string; state: 'input' | 'ok' | 'bad' | 'open'; note: string };
export type Chain = { q: string; nodes: ChainNode[]; ghost?: { name: string; note: string }; end: 'bad' | 'through'; stamp: string; caption: string };

const HOP = 1100;

export function PinsChain({ items, defaultQ }: { items: Chain[]; defaultQ: string }) {
  const q = (useSearchParams().get('q') ?? defaultQ).trim();
  const c = items.find((x) => x.q === q) ?? items[0];
  const last = c ? c.nodes.length - 1 : 0;
  // at = the hop the deposit is on (line into node `at`); done = it arrived at the end, stamp shown
  const [at, setAt] = useState(last);
  const [done, setDone] = useState(true);
  const [run, setRun] = useState(0);

  useEffect(() => {
    if (!c || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    setAt(0); setDone(false);
    const t: ReturnType<typeof setTimeout>[] = [];
    const start = run === 0 ? 1300 : 300;
    for (let k = 1; k <= last; k++) t.push(setTimeout(() => setAt(k), start + k * HOP));
    t.push(setTimeout(() => setDone(true), start + last * HOP + 1050));
    return () => t.forEach(clearTimeout);
  }, [c?.q, run]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!c) return null;
  return (
    <div className={`chain end-${c.end}`} data-load style={{ ['--i' as string]: 4, ['--n' as string]: c.nodes.length }}>
      <div className="ch-row">
        {c.nodes.map((n, i) => {
          // a node lights once the deposit has arrived: the hop after it has started, or the run is done
          const reached = i === 0 || i < at || done;
          const live = i > 0 && i === at - 1 && !done;
          return (
            <div key={n.addr} className="ch-cell">
              {i > 0 && (
                <div className={`ch-ln${i <= at ? ' lit' : ''}${n.state === 'bad' ? ' red' : n.state === 'open' ? ' amb' : ''}`} aria-hidden="true">
                  {i === at && !done && <span key={`t${run}-${i}`} className="ch-tok">deposit</span>}
                </div>
              )}
              <div className={`ch-node s-${n.state}${reached ? ' hit' : ''}${live ? ' now' : ''}${i === last && done ? ' fin' : ''}`}>
                {i === last && c.ghost && (
                  <div className="ch-ghost"><b>{c.ghost.name}</b><span>{c.ghost.note}</span></div>
                )}
                {i === last && <span className={`ch-stamp${done ? ' on' : ''}`} aria-hidden="true">{c.stamp}</span>}
                <span className="ch-k mono">{n.state === 'input' ? 'the contract you call' : i === last ? (c.end === 'bad' ? 'stops here' : 'reached') : 'passes'}</span>
                <b className="ch-n">{n.name}</b>
                <span className="ch-a mono">{n.addr}</span>
                <span className="ch-s">{n.note}</span>
              </div>
            </div>
          );
        })}
      </div>
      <div className="ch-foot">
        <p>{c.caption}</p>
        <button type="button" className="ch-re" onClick={() => setRun((r) => r + 1)} disabled={!done}>↻ Replay</button>
      </div>
    </div>
  );
}
