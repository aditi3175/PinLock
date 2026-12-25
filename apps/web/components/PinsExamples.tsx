'use client';
// The three testnet vault-demo examples, with their path and what the recorded snapshot shows.
import { useSearchParams } from 'next/navigation';
import type { CSSProperties } from 'react';

type Dot = [string, 'in' | 'ok' | 'bad' | 'warn'];
export function PinsExamples({ items, defaultQ }: { items: { q: string; title: string; dots: Dot[]; result: string; tone: 'bad' | 'warn' }[]; defaultQ: string }) {
  const q = (useSearchParams().get('q') ?? defaultQ).trim();
  return (
    <div className="pex">
      <p className="mono pex-k" data-load style={{ ['--i' as string]: 2 } as CSSProperties}>Testnet examples</p>
      {items.map((x, i) => (
        <a key={x.q} href={`/pins/?q=${x.q}`} className={`pex-a${x.q === q ? ' on' : ''}`} aria-current={x.q === q ? 'true' : undefined} onClick={() => { try { sessionStorage.setItem('pl-go', x.q); } catch { /* storage off */ } }} data-load style={{ ['--i' as string]: 3 + i } as CSSProperties}>
          <span className="pex-h"><b>{x.title}</b><span className={`mono ${x.tone}`}>{x.result}</span></span>
          <span className="pex-c" aria-hidden="true">{x.dots.map(([lab, st], j) => (
            <span key={j} className="pex-d">{j > 0 && <i className={st === 'bad' ? 'bad' : ''} />}<span className={`dot ${st}`} /><span className="mono">{lab}</span></span>))}</span>
        </a>
      ))}
    </div>
  );
}
