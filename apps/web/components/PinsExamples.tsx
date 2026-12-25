'use client';
// The three vault-demo examples as one row of tabs under the search; picking one opens its result.
import { useSearchParams } from 'next/navigation';
import type { CSSProperties } from 'react';

export type Example = { q: string; title: string };

export function PinsExamples({ items, defaultQ }: { items: Example[]; defaultQ: string }) {
  const q = (useSearchParams().get('q') ?? defaultQ).trim();
  return (
    <nav className="pex" aria-label="Examples" data-load style={{ ['--i' as string]: 4 } as CSSProperties}>
      <span className="mono pex-k">Examples</span>
      {items.map((x) => (
        <a key={x.q} href={`/pins/?q=${x.q}`} className={`pex-a${x.q === q ? ' on' : ''}`} aria-current={x.q === q ? 'true' : undefined}
          onClick={() => { try { sessionStorage.setItem('pl-go', x.q); } catch { /* storage off */ } }}>
          {x.title}
        </a>
      ))}
    </nav>
  );
}
