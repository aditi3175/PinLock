'use client';
// The three vault-demo examples as one row of tabs. The selected one drives the chain under it
// (PinsChain) and the result further down.
import { useSearchParams } from 'next/navigation';
import type { CSSProperties } from 'react';

export type Example = { q: string; title: string; result: string; tone: 'bad' | 'warn' };

export function PinsExamples({ items, defaultQ }: { items: Example[]; defaultQ: string }) {
  const q = (useSearchParams().get('q') ?? defaultQ).trim();
  return (
    <nav className="pex" aria-label="Examples" data-load style={{ ['--i' as string]: 3 } as CSSProperties}>
      <span className="mono pex-k">Examples</span>
      {items.map((x) => (
        <a key={x.q} href={`/pins/?q=${x.q}`} className={`pex-a${x.q === q ? ' on' : ''}`} aria-current={x.q === q ? 'true' : undefined}>
          <b>{x.title}</b><span className={`mono pr ${x.tone}`}>{x.result}</span>
        </a>
      ))}
    </nav>
  );
}
