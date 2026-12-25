// Proof hero: what the proof is made of. One row per topic: how many claims, and a bar of the evidence
// behind them by kind. A row opens that topic in the finder below (#topic-<n>).
import type { Claim } from '../../lib/claims';

export const KINDS = [
  { key: 'tests', name: 'Tests', of: ['test', 'ts', 'blend', 'count'] },
  { key: 'chain', name: 'Testnet and mainnet records', of: ['proof', 'agg'] },
  { key: 'repo', name: 'Repo files, text and history', of: ['grep', 'file', 'absent', 'absentgit', 'gitdiff', 'commit', 'blendtree', 'npm', 'calc'] },
  { key: 'web', name: 'Web sources', of: ['url'] },
] as const;

const kindOf = (t: string) => KINDS.find((k) => (k.of as readonly string[]).includes(t.slice(0, t.indexOf(':'))))?.key ?? 'repo';

export function ProofTopics({ claims, groups }: { claims: Claim[]; groups: string[] }) {
  const rows = groups.map((g) => {
    const cs = claims.filter((c) => c.group === g);
    const ev = cs.flatMap((c) => c.evidence);
    return { g, n: cs.length, total: ev.length, by: KINDS.map((k) => ev.filter((t) => kindOf(t) === k.key).length) };
  }).filter((r) => r.n);
  const max = Math.max(...rows.map((r) => r.total));
  return (
    <div className="pf-tp">
      <div className="pf-legend" data-load style={{ ['--i' as string]: 3 }}>
        {KINDS.map((k) => <span key={k.key}><i className={`k-${k.key}`} />{k.name}</span>)}
      </div>
      <ol className="pf-rows">
        {rows.map((r, i) => (
          <li key={r.g} data-load style={{ ['--i' as string]: i + 4 }}>
            <a href={`#topic-${groups.indexOf(r.g)}`} className="pf-tr">
              <b className="pf-tn">{r.g}</b>
              <span className="pf-tc"><b>{r.n}</b> {r.n === 1 ? 'claim' : 'claims'}</span>
              <span className="pf-bar" style={{ ['--w' as string]: r.total / max, ['--d' as string]: `${i * 120 + 700}ms` }}
                aria-label={`Evidence: ${KINDS.map((k, j) => (r.by[j] ? `${k.name.toLowerCase()} ${r.by[j]}` : '')).filter(Boolean).join(', ')}`}>
                {r.by.map((v, j) => v ? <i key={j} className={`k-${KINDS[j].key}`} style={{ flexGrow: v }} title={`${v} · ${KINDS[j].name}`} /> : null)}
              </span>
              <span className="pf-te mono">{r.total}</span>
            </a>
          </li>
        ))}
      </ol>
    </div>
  );
}
