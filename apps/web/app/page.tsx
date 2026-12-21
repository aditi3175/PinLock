import type { ReactNode } from 'react';
import type { PowerRow } from '@pinlock/core/browser';
import { readData } from '../lib/files';
import { SHOW_FINDINGS, TESTNET_DEEP_VAULT, TESTNET_VAULT } from '../lib/flags';
import { Addr } from '../components/Addr';
import { IssuerNotes } from '../components/IssuerNotes';
import { FeatureDetails } from '../components/FeatureDetails';
import { WhoUses, WhyNew } from '../components/Positioning';
import { claims, fromClaim, siteClaims } from '../lib/claims';

type Index = { assets: { code: string; ledger: number; sac?: { address: string; admin: string | null }; table: PowerRow[] }[] };
type Run = { refusal?: { tx: string; code: number; name: string }; ledger: number; contracts: Record<string, string> };
type Proofs = { replay?: Run; persistent?: Run; persistent_deep?: Run };

// One on-chain key is enough (on the cheapest way to authorise; older snapshots: the label).
const oneKey = (x: PowerRow) => (x.minKeys === undefined ? x.keys === '1 key' : x.minKeys === 1);

// Headline rows: proven, and either 1 on-chain key or an upgrade/mint/role power.
function headline(rows: PowerRow[]) {
  return rows
    .filter((x) => x.status === 'proven' && !x.power.startsWith('SAC:'))
    .filter((x) => oneKey(x) || /upgrade|mint|grant_role|blocklist/.test(x.fn))
    .slice(0, 6);
}

/** Vault -> Oracle -> Source. The source flips to "upgraded" (red), then the vault refuses. CSS-animated, final state under reduced motion.
 *  Horizontal on wide screens, stacked on phones (same drawing, different positions). */
function ChainDiagram({ vertical = false }: { vertical?: boolean }) {
  const W = 160, H = 90;
  const pos = vertical ? [[70, 30], [70, 190], [70, 350]] : [[10, 70], [200, 70], [390, 70]];
  const titles = ['VAULT', 'ORACLE', 'SOURCE'];
  const subs = ['pins all three', "can't be upgraded", 'upgradeable'];
  const cx = (i: number) => pos[i][0] + W / 2, cy = (i: number) => pos[i][1] + H / 2;
  const edge = (i: number) => vertical
    ? { x1: cx(i), y1: pos[i][1] + H, x2: cx(i), y2: pos[i + 1][1] - 6 }
    : { x1: pos[i][0] + W, y1: cy(i), x2: pos[i + 1][0] - 4, y2: cy(i) };
  const label = (i: number) => vertical
    ? <><text x={pos[i][0] - 8} y={cy(i) - 4} textAnchor="end" fontSize="11" fill="#9aa3b5" fontWeight="600" letterSpacing=".08em">{titles[i]}</text>
        <text x={pos[i][0] - 8} y={cy(i) + 12} textAnchor="end" fontSize="10.5" fill="#6b7385">{['pins all 3', 'immutable', 'upgradeable'][i]}</text></>
    : <><text x={cx(i)} y={pos[i][1] - 14} textAnchor="middle" fontSize="13" fill="#9aa3b5" fontWeight="600" letterSpacing=".08em">{titles[i]}</text>
        <text x={cx(i)} y={pos[i][1] + H + 38} textAnchor="middle" fontSize="12" fill="#6b7385">{subs[i]}</text></>;
  const box = (i: number, cls: string, fill: string, name: string, body: ReactNode) => (
    <g>
      <rect className={cls} x={pos[i][0]} y={pos[i][1]} width={W} height={H} rx="14" fill={fill} stroke="#34d399" strokeWidth="2" />
      <text x={cx(i)} y={pos[i][1] + 34} textAnchor="middle" fontSize="15" fill="#e8ebf2" fontWeight="700">{name}</text>
      {body}
    </g>
  );
  const ty = (i: number) => pos[i][1] + 60;
  return (
    <svg className={`diagram ${vertical ? 'v' : 'h'}`} viewBox={vertical ? '0 0 300 470' : '0 0 560 250'} role="img"
      aria-label="A vault calls an oracle, which reads a rate source. The source is upgraded; the vault's pin on it no longer matches, so the deposit is refused with error 7007.">
      <defs>
        <marker id={`arr${vertical ? 'v' : 'h'}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0,0 L10,5 L0,10 z" fill="#5b6478" />
        </marker>
      </defs>
      {[0, 1, 2].map(label)}
      <line {...edge(0)} stroke="#3a4458" strokeWidth="2.5" markerEnd={`url(#arr${vertical ? 'v' : 'h'})`} />
      <line className="d-edge" {...edge(1)} stroke="#3a4458" strokeWidth="2.5" markerEnd={`url(#arr${vertical ? 'v' : 'h'})`} />
      {box(0, 'd-vault', '#1b2a24', 'vault-demo', <>
        <text className="d-okmsg" x={cx(0)} y={ty(0)} textAnchor="middle" fontSize="13" fill="#34d399">deposit ✓</text>
        <g className="d-refused">
          <text x={cx(0)} y={ty(0)} textAnchor="middle" fontSize="13" fill="#f87171" fontWeight="700">deposit refused</text>
          <text x={cx(0)} y={ty(0) + 18} textAnchor="middle" fontSize="12" fill="#f87171" fontFamily="ui-monospace, Menlo, monospace">#7007 CodeChanged</text>
        </g></>)}
      {box(1, '', '#161b26', 'relay oracle', <text x={cx(1)} y={ty(1)} textAnchor="middle" fontSize="13" fill="#34d399">code unchanged ✓</text>)}
      {box(2, 'd-src', '#1b2a24', 'rate source', <>
        <text className="d-src-t1" x={cx(2)} y={ty(2)} textAnchor="middle" fontSize="13" fill="#34d399">v1 · pinned ✓</text>
        <text className="d-src-t2" x={cx(2)} y={ty(2)} textAnchor="middle" fontSize="13" fill="#f87171" fontWeight="700">upgraded → v2 ✗</text></>)}
      <text x={vertical ? 150 : 280} y={vertical ? 462 : 228} textAnchor="middle" fontSize={vertical ? 11.5 : 12.5} fill="#9aa3b5">
        {vertical ? 'Checked in the same transaction: no funds move.' : 'Same transaction: the check runs right before the call, so no funds move.'}</text>
    </svg>
  );
}

export default function Home() {
  const idx = readData<Index>('index.json');
  const p = readData<Proofs>('testnet.json');
  const refusal = p?.replay?.refusal ?? p?.persistent_deep?.refusal;
  // Every number in the strip is read from a docs/CLAIMS.md row (the build fails if the row stops saying it).
  const { shown: all, held } = siteClaims(SHOW_FINDINGS);
  const ledger = claims(); // the whole ledger: the same counts npm run verify prints
  const testnet = all.filter((c) => c.id.startsWith('T')); // the "Testnet" group of the ledger
  const pieces = ledger.reduce((n, c) => n + c.evidence.length, 0);
  const stats = [
    { v: fromClaim(all, 'B6', '481'), l: 'Blend v2 tests unchanged and passing with Pinlock, plus 5 new Pinlock tests (fork of 0bf9b74d22)', href: '/proof/#B6' },
    { v: fromClaim(all, 'B8', '+3.0%'), l: 'CPU instructions on a guarded Blend borrow (pool Wasm +29.7%)', href: '/proof/#B8' },
    { v: String(testnet.length), l: 'testnet proofs (failed transactions read back, live refusals re-run by npm run verify:live)', href: `/proof/#${testnet[0].id}` },
    { v: String(ledger.length), l: 'claims, each pointing to its evidence', href: '/proof/',
      title: `${pieces} pieces of evidence, checked by npm run verify:claims${held ? `; ${held} claims about named issuers held back until published` : ''}. Details on /proof.` },
  ] as { v: string; l: string; href: string; title?: string }[];
  return (
    <div>
      <section className="hero">
        <div>
          <div className="eyebrow">Stellar · Soroban · dependency safety</div>
          <h1>Pinlock</h1>
          <p className="lead hero-sub">Your contract&apos;s behaviour changes when anything it depends on changes, even several levels deep. Pinlock makes it refuse until you review.</p>
          <p className="small muted"><b>How:</b> it pins the contracts your contract calls, and the ones they call, and refuses on-chain when one of them changes, until governance re-pins after a fixed delay.</p>
          <div className="row">
            <a className="btn primary" href="/demo/">See the on-chain refusal →</a>
            <a className="btn" href={`/pins/?q=${TESTNET_DEEP_VAULT}`}>Dependency tree</a>
            <a className="btn" href={SHOW_FINDINGS ? '/scan/?q=asset A' : '/scan/'}>Scan an asset</a>
          </div>
        </div>
        <div className="diagram-card"><ChainDiagram /><ChainDiagram vertical /></div>
      </section>

      <section className="stats" aria-label="Key numbers">
        {stats.map((s) => (
          <a key={s.href} className="stat" href={s.href} title={s.title}><span className="stat-v">{s.v}</span><span className="stat-l">{s.l}</span><span className="stat-go">evidence →</span></a>
        ))}
      </section>

      <WhyNew />
      <WhoUses />

      <div className="grid g3" style={{ marginTop: 28 }}>
        <a className="card mini bad-card" href="/demo/">
          <span className="badge b-bad">refused on-chain</span>
          <h3>Deposit refused on testnet</h3>
          <p className="small muted">Oracle upgraded after pinning: the next deposit failed with <code>#{refusal?.code ?? 7007}</code>. No funds moved.</p>
          <span className="go">Details →</span>
        </a>
        <a className="card mini bad-card" href={`/pins/?q=${TESTNET_DEEP_VAULT}`}>
          <span className="badge b-bad">deep dependency caught</span>
          <h3>Oracle&apos;s source upgraded</h3>
          <p className="small muted">The oracle passes its check, but the contract it reads from was upgraded, so the vault refuses.</p>
          <span className="go">Details →</span>
        </a>
        <a className="card mini " href={SHOW_FINDINGS ? '/scan/?q=asset A' : '/scan/'}>
          <span className="badge b-accent">live, read-only</span>
          <h3>Scan any Stellar asset</h3>
          <p className="small muted">Who must sign each sensitive call, proven by simulation against mainnet RPC.</p>
          <span className="go">Open Scan →</span>
        </a>
      </div>

      {SHOW_FINDINGS && <>
      <h2>Findings from mainnet</h2>
      <p className="small muted">
        Proven by simulation with recording auth (nothing signed or sent). Each card shows the ledger it was read at;
        <b> Re-check live</b> re-runs the scan in your browser against public RPC. These are trust models, often by design and sometimes publicly disclosed; they are not bug reports.
      </p>
      <IssuerNotes />
      <div className="cards">
        {idx?.assets.map((a) => (
          <div className="card" key={a.code}>
            <h3>{a.code}</h3>
            <div className="small muted">snapshot recorded by ledger {a.ledger}{a.sac?.admin && <> · SAC admin <Addr a={a.sac.admin} net="mainnet" /></>}</div>
            <ul className="small">
              {headline(a.table).map((x, i) => (
                <li key={i}>
                  <b>{x.power}</b>: needs {x.signers.map((s) => <Addr key={s} a={s} net="mainnet" />)}{' '}
                  <span className={`badge ${oneKey(x) ? 'b-warn' : 'b-out'}`}>{oneKey(x) ? (x.keys.includes(' or ') ? '1 on-chain key (more than one way)' : '1 on-chain key') : x.keys}</span>
                </li>
              ))}
            </ul>
            <div className="row" style={{ marginTop: 10 }}>
              <a href={`/scan/?q=${a.code}`}>Full table</a>
              <a href={`/scan/?q=${a.code}&live=1`}>Re-check live</a>
            </div>
            <IssuerNotes code={a.code} general={false} />
          </div>
        ))}
      </div>
      </>}

      <h2>What Pinlock does and doesn&apos;t do</h2>
      <div className="grid g3">
        <a className="card mini ok-card" href="#refuses">
          <span className="badge b-ok">does</span>
          <h3>Refuses changed dependencies</h3>
          <p className="small muted">Changed code or asset admin is refused until a delayed re-pin, deep ones too.</p>
          <span className="go">Details →</span>
        </a>
        <a className="card mini warn-card" href="#scope">
          <span className="badge b-warn">scope</span>
          <h3>New calls, not funds already held</h3>
          <p className="small muted">It can&apos;t stop a freeze or clawback of funds your contract already holds.</p>
          <span className="go">Details →</span>
        </a>
        <a className="card mini " href="#roles">
          <span className="badge b-grey">doesn&apos;t</span>
          <h3>See roles inside admin contracts</h3>
          <p className="small muted">Roles inside an admin contract change without a code change. Scan shows them.</p>
          <span className="go">Details →</span>
        </a>
      </div>
      <div className="grid g3" style={{ marginTop: 16 }}>
        <a className="card mini " href="#warn">
          <span className="badge b-out">adopt safely</span>
          <h3>Warn mode</h3>
          <p className="small muted">A changed dependency lets the call through and emits <code>PinlockMismatch</code>.</p>
          <span className="go">Details →</span>
        </a>
        <a className="card mini " href="#registry">
          <span className="badge b-out">Stellar Registry</span>
          <h3>Pin by name and version</h3>
          <p className="small muted">Pin the hash a Registry publishes for a name and version.</p>
          <span className="go">Details →</span>
        </a>
        <a className="card mini " href="#blend">
          <span className="badge b-out">real protocol</span>
          <h3>Blend v2 fork: oracle pinned</h3>
          <p className="small muted">Fork of Blend v2 at <code>0bf9b74d22</code>: a changed oracle refuses new borrows, never liquidations. 481 Blend tests unchanged + 5 new pass. Not deployed; not endorsed by Blend.</p>
          <span className="go">Details →</span>
        </a>
      </div>
      <h2 id="details">Details</h2>
      <p className="small muted">The full wording behind each card. Evidence for every statement: <a href="/proof/">Proof</a>.</p>
      <div className="details-stack"><FeatureDetails /></div>

      <p className="tiny faint" style={{ marginTop: 18 }}>
        Testnet examples: <Addr a={TESTNET_DEEP_VAULT} net="testnet" label="deep-dependency vault" /> · <Addr a={TESTNET_VAULT} net="testnet" label="vault-demo" />
      </p>
    </div>
  );
}
