'use client';
// The three vault-demo examples as small moving diagrams of what each recorded run shows:
// deep (passes the unchanged oracle, stops at the upgraded rate source), direct (stops at the
// upgraded oracle), re-point (the relay now reads an unpinned source; the call goes through).
// The selected example loops; the others play on hover or focus. Reduced motion: still pictures.
import { useSearchParams } from 'next/navigation';
import type { CSSProperties } from 'react';

export type Example = { q: string; kind: 'deep' | 'direct' | 'repoint'; title: string; result: string; tone: 'bad' | 'warn'; sub: string };

function Track({ kind }: { kind: Example['kind'] }) {
  if (kind === 'repoint') {
    return (
      <span className="pxt fork" aria-hidden="true">
        <i className="ln l1" /><i className="ln la" /><i className="ln lb" />
        <span className="nd n0"><i className="dot in" />vault</span>
        <span className="nd n1"><i className="dot warn" />relay</span>
        <span className="nd na"><i className="dot off" />source A<em>pinned</em></span>
        <span className="nd nb"><i className="dot warn" />source B<em>not pinned</em></span>
        <span className="pkt" />
        <span className="hit warn">goes through</span>
      </span>
    );
  }
  const deep = kind === 'deep';
  return (
    <span className={`pxt ${kind}`} aria-hidden="true">
      <i className="ln l1" />{deep && <i className="ln l2" />}
      <span className="nd n0"><i className="dot in" />vault</span>
      {deep && <span className="nd n1 pass"><i className="dot ok" />oracle<em>✓ unchanged</em></span>}
      <span className="nd nend"><i className="dot bad" />{deep ? 'rate source' : 'oracle'}<em>upgraded</em></span>
      <span className="pkt" />
      <span className="hit bad">#7007</span>
    </span>
  );
}

export function PinsExamples({ items, defaultQ }: { items: Example[]; defaultQ: string }) {
  const q = (useSearchParams().get('q') ?? defaultQ).trim();
  return (
    <div className="pex">
      <p className="mono pex-k" data-load style={{ ['--i' as string]: 2 } as CSSProperties}>Examples</p>
      {items.map((x, i) => (
        <a key={x.q} href={`/pins/?q=${x.q}`} className={`pex-a k-${x.kind}${x.q === q ? ' on' : ''}`} aria-current={x.q === q ? 'true' : undefined}
          onClick={() => { try { sessionStorage.setItem('pl-go', x.q); } catch { /* storage off */ } }} data-load style={{ ['--i' as string]: 3 + i } as CSSProperties}>
          <span className="pex-h"><b>{x.title}</b><span className={`mono pr ${x.tone}`}>{x.result}</span></span>
          <Track kind={x.kind} />
          <span className="pex-s">{x.sub}</span>
        </a>
      ))}
    </div>
  );
}
