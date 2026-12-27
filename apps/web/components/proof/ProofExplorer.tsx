'use client';
// Proof: find a claim. Topics on the left, one short line per claim in the middle, the selected claim's
// evidence on the right. A #ID in the URL (links from other pages, the hero tiles) selects that claim.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Claim } from '../../lib/claims';
import { inline } from '../../lib/md';
import { REPO, SHOW_GITHUB } from '../../lib/flags';

/** Where an evidence token can be opened: a URL, a commit, or the repo file it names. */
function tokenHref(t: string): string | null {
  const i = t.indexOf(':');
  const kind = t.slice(0, i), arg = t.slice(i + 1);
  if (!SHOW_GITHUB && (kind !== 'url' || arg.startsWith(REPO))) return null;
  if (kind === 'url') return arg;
  if (kind === 'commit') return `${REPO}/commit/${arg}`;
  if (kind === 'blendtree') return `${REPO}/tree/${arg.split('@')[1]}/integrations/blend-v2`;
  const file = ({
    test: () => `contracts/${arg.split('::')[0]}/src/test.rs`,
    ts: () => `packages/core/test/${arg.split(':')[0]}`,
    proof: () => 'proofs/testnet.json',
    agg: () => 'proofs/mainnet-pins.json',
    blend: () => 'proofs/blend-v2-tests.json',
    file: () => arg,
    grep: () => arg.slice(0, arg.indexOf(':')),
    absent: () => arg.slice(0, arg.indexOf(':')),
    absentgit: () => arg.slice(0, arg.indexOf(':')),
  } as Record<string, () => string>)[kind]?.();
  return file ? `${REPO}/blob/main/${file}` : null;
}

/** Evidence kind, in words. */
const KIND: Record<string, string> = {
  test: 'contract test', ts: 'TypeScript test', proof: 'testnet record', agg: 'mainnet scan', blend: 'Blend fork tests', blendtree: 'Blend fork',
  file: 'file', grep: 'text in a file', absent: 'not in a file', absentgit: 'not in git history', url: 'web page', commit: 'commit', gitdiff: 'git diff', npm: 'npm script', calc: 'recomputed', count: 'test count',
};

export function ProofExplorer({ claims, groups }: { claims: Claim[]; groups: string[] }) {
  const [q, setQ] = useState('');
  const [only, setOnly] = useState<string | null>(null);
  const [sel, setSel] = useState<string>(claims[0]?.id ?? '');
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);

  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return claims.filter((c) => {
      if (only && c.group !== only) return false;
      const hay = `${c.id} ${c.group} ${c.claim} ${c.where} ${c.evidence.join(' ')} ${c.recheck}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  }, [q, claims, only]);

  // #ID in the URL selects that claim and brings the finder into view.
  useEffect(() => {
    const go = () => {
      const id = decodeURIComponent(location.hash.slice(1));
      const t = /^topic-(\d+)$/.exec(id);
      if (t && groups[Number(t[1])]) {
        setQ(''); setOnly(groups[Number(t[1])]);
        setSel(claims.find((c) => c.group === groups[Number(t[1])])?.id ?? '');
        box.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        if (list.current) list.current.scrollTop = 0;
        return;
      }
      if (!claims.some((c) => c.id === id)) return;
      setOnly(null); setQ(''); setSel(id);
      box.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      requestAnimationFrame(() => {
        const row = list.current?.querySelector<HTMLElement>(`[data-id="${id}"]`);
        if (row && list.current) list.current.scrollTop = row.offsetTop - list.current.clientHeight / 3;
      });
    };
    go();
    addEventListener('hashchange', go);
    return () => removeEventListener('hashchange', go);
  }, [claims, groups]);

  const pick = (id: string) => { setSel(id); history.replaceState(null, '', `#${id}`); };
  const c = claims.find((x) => x.id === sel) ?? shown[0];
  const count = (g: string) => claims.filter((x) => x.group === g).length;

  return (
    <div className="pf-find" ref={box} id="find">
      <div className="pf-top">
        <h2 data-rv="left">Find a claim</h2>
        <label className="pf-search" data-rv style={{ ['--i' as string]: 1 }}>
          <span className="sr-only">Search claims</span>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search, e.g. 7007, cost, Blend" />
          <span className="mono" aria-live="polite">{shown.length}</span>
        </label>
      </div>
      <div className="pf-cols">
        <nav className="pf-topics" aria-label="Topics" data-rv style={{ ['--i' as string]: 2 }}>
          <button type="button" aria-pressed={only === null} onClick={() => setOnly(null)}>All <span className="mono">{claims.length}</span></button>
          {groups.filter(count).map((g) => (
            <button key={g} type="button" aria-pressed={only === g} onClick={() => setOnly(only === g ? null : g)}>{g} <span className="mono">{count(g)}</span></button>
          ))}
        </nav>
        <div className="pf-list" ref={list} role="listbox" aria-label="Claims" data-rv style={{ ['--i' as string]: 3 }}>
          {shown.map((x) => (
            <button key={x.id} type="button" role="option" aria-selected={x.id === c?.id} data-id={x.id} className="pf-row" onClick={() => pick(x.id)}>
              <span className="mono">{x.id}</span><span className="pf-txt">{x.claim.replace(/`/g, '')}</span>
            </button>
          ))}
          {!shown.length && <p className="pf-none">No claim matches “{q}”.</p>}
        </div>
        <article className="pf-card" aria-live="polite" data-rv style={{ ['--i' as string]: 4 }}>
          {c ? (
            <div key={c.id} className="pf-in">
              <div className="pf-id"><span className="mono">{c.id}</span><span>{c.group}</span></div>
              <p className="pf-claim">{inline(c.claim, 'docs', c.id)}</p>
              <h3>Evidence <span className="mono">{c.evidence.length}</span></h3>
              <ul className="pf-ev">
                {c.evidence.map((t, j) => {
                  const h = tokenHref(t);
                  const kind = KIND[t.slice(0, t.indexOf(':'))] ?? 'evidence';
                  const arg = t.slice(t.indexOf(':') + 1);
                  return (
                    <li key={j}>
                      <span className="pf-k">{kind}</span>
                      {h ? <a href={h} target="_blank" rel="noreferrer" className="mono">{arg} ↗</a> : <span className="mono">{arg}</span>}
                    </li>
                  );
                })}
              </ul>
              {c.recheck && c.recheck !== '—' && <><h3>Re-check it</h3><p className="pf-re">{inline(c.recheck, 'docs', `${c.id}r`)}</p></>}
              <p className="pf-where">Stated in {c.where}</p>
            </div>
          ) : <p className="pf-none">Pick a claim.</p>}
        </article>
      </div>
    </div>
  );
}
