import type { PowerRow } from '@pinlock/core/browser';
import { readData } from '../lib/files';
import { SHOW_FINDINGS, TESTNET_DEEP_VAULT, TESTNET_VAULT } from '../lib/flags';
import { isPublished } from '../lib/published';
import { Addr } from '../components/Addr';
import { IssuerNotes } from '../components/IssuerNotes';
import { FeatureDetails } from '../components/FeatureDetails';
import { WhoUses, WhyNew } from '../components/Positioning';
import { ControlPanel } from '../components/ControlPanel';
import { fromClaim, siteClaims } from '../lib/claims';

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

export default function Home() {
  const idx = readData<Index>('index.json');
  const p = readData<Proofs>('testnet.json');
  const refusal = p?.replay?.refusal ?? p?.persistent_deep?.refusal;
  // Every number in the strip is read from a docs/CLAIMS.md row (the build fails if the row stops saying it).
  const { shown: all, held } = siteClaims(SHOW_FINDINGS);
  const stats = [
    { k: 'tests', v: fromClaim(all, 'B6', '481'), l: 'Blend v2 tests unchanged and passing in the fork, plus 7 Pinlock tests (fork of 0bf9b74d22)', href: '/proof/#B6' },
    { k: 'cost', v: fromClaim(all, 'B8', '+3.0%'), l: 'CPU instructions on a guarded Blend borrow (pool Wasm +29.7%)', href: '/proof/#B8' },
    { k: 'trips', v: fromClaim(all, 'T17', '7 on-chain refusals').split(' ')[0], l: 'on-chain refusals (failed testnet transactions, archived and re-checkable)', href: '/proof/#T17' },
    { k: 'claims', v: String(all.length), l: 'claims, each pointing to its evidence', href: '/proof/',
      note: held ? `${held} more about named issuers held back until published` : undefined },
  ] as { k: string; v: string; l: string; href: string; note?: string }[];
  return (
    <div>
      <section className="hero">
        <div>
          <div className="eyebrow">Pinlock · Stellar · Soroban · dependency safety</div>
          <h1>Nothing runs while anything <span className="bad">is unlocked.</span></h1>
        </div>
        <div>
          <p className="lead hero-sub">Your contract&apos;s behaviour changes when a contract it depends on is upgraded or changes hands, even several levels deep. Pinlock makes it refuse until you review.</p>
          <div className="row">
            <a className="btn primary" href="/demo/">See the on-chain refusal →</a>
            <a className="btn" href={`/pins/?q=${TESTNET_DEEP_VAULT}`}>Dependency tree</a>
            <a className="btn" href={isPublished('asset A') ? '/scan/?q=asset A' : '/scan/'}>Scan an asset</a>
          </div>
        </div>
      </section>

      <ControlPanel />

      <section className="stats" aria-label="Key numbers">
        {stats.map((s) => (
          <a key={s.href} className={`stat${s.k === 'trips' ? ' bad' : ''}`} href={s.href} data-reveal><span className="stat-k">readout · {s.k}</span><span className="stat-v" data-countup={s.v}>{s.v}</span><span className="stat-l">{s.l}</span>{s.note && <span className="stat-note">{s.note}</span>}<span className="stat-go">evidence →</span></a>
        ))}
      </section>

      <section className="rules" aria-label="How Pinlock behaves" data-reveal>
        <div><div className="k">01 · lock</div><h3>Pin what you reviewed</h3><p>The vault records the code of every contract it relies on: the oracle, and the rate source behind it.</p></div>
        <div><div className="k">02 · trip</div><h3>Any change trips it</h3><p>If any of that code changes, the next call stops with <code>#7007 CodeChanged</code>. No funds move.</p></div>
        <div><div className="k">03 · reset</div><h3>Only a person resets it</h3><p>Governance re-pins after a notice period. Withdrawals stay open meanwhile.</p></div>
      </section>

      <div data-reveal><WhyNew /></div>
      <div data-reveal><WhoUses /></div>

      <div className="grid g3" style={{ marginTop: 28 }} data-reveal>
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
        <a className="card mini " href={isPublished('asset A') ? '/scan/?q=asset A' : '/scan/'}>
          <span className="badge b-accent">live, read-only</span>
          <h3>Scan any Stellar asset</h3>
          <p className="small muted">Who must sign each sensitive call, proven by simulation against mainnet RPC.</p>
          <span className="go">Open Scan →</span>
        </a>
      </div>

      {SHOW_FINDINGS && (idx?.assets.length ?? 0) > 0 && <>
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

      <section data-reveal>
      <h2 id="details">What Pinlock does and doesn&apos;t do</h2>
      <p className="small muted">Open a line for the full wording. Evidence for every statement: <a href="/proof/">Proof</a>.</p>
      <div className="details-stack"><FeatureDetails /></div>
      </section>

      <p className="tiny faint" style={{ marginTop: 18 }}>
        Testnet examples: <Addr a={TESTNET_DEEP_VAULT} net="testnet" label="deep-dependency vault" /> · <Addr a={TESTNET_VAULT} net="testnet" label="vault-demo" />
      </p>
    </div>
  );
}
