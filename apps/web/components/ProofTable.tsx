'use client';
import { useMemo, useState } from 'react';
import type { Claim } from '../lib/claims';
import { inline, REPO } from '../lib/md';

/** Where an evidence token can be opened: a URL, a commit, or the repo file it names. */
function tokenHref(t: string): string | null {
  const i = t.indexOf(':');
  const kind = t.slice(0, i), arg = t.slice(i + 1);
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

export function ProofTable({ claims, groups }: { claims: Claim[]; groups: string[] }) {
  const [q, setQ] = useState('');
  const [only, setOnly] = useState<string | null>(null);
  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return claims.filter((c) => {
      if (only && c.group !== only) return false;
      const hay = `${c.id} ${c.group} ${c.claim} ${c.where} ${c.evidence.join(' ')} ${c.recheck}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  }, [q, claims, only]);
  return (
    <div>
      <div className="searchbar">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search claims, e.g. 7007, Blend, registry, cost"
          aria-label="Search claims" />
        <span className="small muted" aria-live="polite">{shown.length} of {claims.length} claims</span>
        <div className="chips" role="group" aria-label="Filter by group">
          <button type="button" aria-pressed={only === null} onClick={() => setOnly(null)}>All</button>
          {groups.map((g) => <button key={g} type="button" aria-pressed={only === g} onClick={() => setOnly(only === g ? null : g)}>{g}</button>)}
        </div>
      </div>
      {groups.map((g) => {
        const rows = shown.filter((c) => c.group === g);
        if (!rows.length) return null;
        return (
          <section key={g}>
            <h2>{g} <span className="small faint">({rows.length})</span></h2>
            <div className="claims" key={`${g}-${only ?? ''}-${q}`}>
              {rows.map((c) => (
                <div className="claim" key={c.id} id={c.id}>
                  <div className="claim-id"><a href={`#${c.id}`}>{c.id}</a><span className="claim-pass">evidence checked</span></div>
                  <div className="claim-text">{inline(c.claim, 'docs', c.id)}
                    <div className="tiny faint" style={{ marginTop: 4 }}>Stated in: {c.where}</div></div>
                  <div className="claim-ev">
                    <div className="k">Evidence</div>
                    {c.evidence.map((t, j) => {
                      const h = tokenHref(t);
                      return <div key={j} className="tok">{h ? <a href={h} target="_blank" rel="noreferrer"><code>{t}</code></a> : <code>{t}</code>}</div>;
                    })}
                  </div>
                  <div className="claim-re">
                    <div className="k">Re-check</div>
                    <div className="small">{c.recheck && c.recheck !== '—' ? inline(c.recheck, 'docs', `${c.id}r`) : <span className="faint">covered by verify:claims</span>}</div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        );
      })}
      {!shown.length && <p className="muted">No claim matches “{q}”.</p>}
    </div>
  );
}
