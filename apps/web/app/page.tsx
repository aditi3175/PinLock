import type { ReactNode } from 'react';
import type { PowerRow } from '@pinlock/core/browser';
import { readData } from '../lib/files';
import { SHOW_FINDINGS, TESTNET_DEEP_VAULT, TESTNET_VAULT } from '../lib/flags';
import { Addr } from '../components/Addr';
import { txLink } from '../lib/explorer';

type Index = { assets: { code: string; ledger: number; sac?: { address: string; admin: string | null }; table: PowerRow[] }[] };
type Run = { refusal?: { tx: string; code: number; name: string }; ledger: number; contracts: Record<string, string> };
type Proofs = { replay?: Run; persistent?: Run; persistent_deep?: Run };

// Headline rows: proven, and either 1 on-chain key or an upgrade/mint/role power.
function headline(rows: PowerRow[]) {
  return rows
    .filter((x) => x.status === 'proven' && !x.power.startsWith('SAC:'))
    .filter((x) => x.keys === '1 key' || /upgrade|mint|grant_role|blocklist/.test(x.fn))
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
  const deep = p?.persistent_deep;
  return (
    <div>
      <section className="hero">
        <div>
          <div className="eyebrow">Stellar · Soroban · dependency safety</div>
          <h1>Pinlock: your Soroban contract refuses to call a dependency, even a deep one, that changed since you reviewed it.</h1>
          <p className="lead">
            Pinlock pins the code (or, for an asset contract, its admin) of the contracts yours calls and the ones they call,
            and refuses on-chain when one of them changes. Its companion, Pinlock Scan, shows who can change a Stellar asset or contract,
            proven by simulation, and plans which dependencies to pin.
          </p>
          <div className="row">
            <a className="btn primary" href="/demo/">See the on-chain refusal →</a>
            <a className="btn" href={`/pins/?q=${TESTNET_DEEP_VAULT}`}>Dependency tree</a>
            <a className="btn" href={SHOW_FINDINGS ? '/scan/?q=asset A' : '/scan/'}>Scan an asset</a>
          </div>
        </div>
        <div className="diagram-card"><ChainDiagram /><ChainDiagram vertical /></div>
      </section>

      <div className="grid g3">
        <div className="card bad-card">
          <span className="badge b-bad">refused on-chain</span>
          <h3 style={{ marginTop: 10 }}>Deposit refused on testnet</h3>
          <p className="small muted">The vault&apos;s oracle was upgraded after it was pinned. The next deposit failed in its own transaction with{' '}
            <code>#{refusal?.code ?? 7007} {refusal?.name ?? 'CodeChanged'}</code>; no funds moved.</p>
          <div className="row small">
            {refusal && <a href={txLink(refusal.tx, 'testnet')} target="_blank" rel="noreferrer">Failed tx {refusal.tx.slice(0, 8)}… ↗</a>}
            <a href="/demo/">Timeline →</a>
          </div>
        </div>
        <div className="card bad-card">
          <span className="badge b-bad">deep dependency caught</span>
          <h3 style={{ marginTop: 10 }}>Oracle unchanged, its source upgraded</h3>
          <p className="small muted">The oracle can&apos;t be upgraded and still passes its check. The contract it reads from was upgraded, so the vault refuses anyway.</p>
          <div className="row small">
            <a href={`/pins/?q=${TESTNET_DEEP_VAULT}`}>See the tree →</a>
            {deep?.refusal && <a href={txLink(deep.refusal.tx, 'testnet')} target="_blank" rel="noreferrer">Failed tx ↗</a>}
          </div>
        </div>
        <a className="card" href={SHOW_FINDINGS ? '/scan/?q=asset A' : '/scan/'}>
          <span className="badge b-accent">live, read-only</span>
          <h3 style={{ marginTop: 10 }}>Scan any Stellar asset</h3>
          <p className="small muted">Enter <span className="mono">CODE:ISSUER</span> or a contract id. Your browser simulates each sensitive call against mainnet RPC and shows who must sign, with on-chain key counts.</p>
          <span className="go">Open Scan →</span>
        </a>
      </div>

      {SHOW_FINDINGS && <>
      <h2>Findings from mainnet</h2>
      <p className="small muted">
        Proven by simulation with recording auth (nothing signed or sent). Each card shows the ledger it was read at;
        <b> Re-check live</b> re-runs the scan in your browser against public RPC. These are trust models, often by design and sometimes publicly disclosed; they are not bug reports.
      </p>
      <div className="cards">
        {idx?.assets.map((a) => (
          <div className="card" key={a.code}>
            <h3>{a.code}</h3>
            <div className="small muted">snapshot recorded by ledger {a.ledger}{a.sac?.admin && <> · SAC admin <Addr a={a.sac.admin} net="mainnet" /></>}</div>
            <ul className="small">
              {headline(a.table).map((x, i) => (
                <li key={i}>
                  <b>{x.power}</b>: needs {x.signers.map((s) => <Addr key={s} a={s} net="mainnet" />)}{' '}
                  <span className={`badge ${x.keys === '1 key' ? 'b-warn' : 'b-out'}`}>{x.keys === '1 key' ? '1 on-chain key' : x.keys}</span>
                </li>
              ))}
            </ul>
            <div className="row" style={{ marginTop: 10 }}>
              <a href={`/scan/?q=${a.code}`}>Full table</a>
              <a href={`/scan/?q=${a.code}&live=1`}>Re-check live</a>
            </div>
          </div>
        ))}
      </div>
      </>}

      <h2>What Pinlock does and doesn&apos;t do</h2>
      <div className="grid g3">
        <div className="card ok-card">
          <span className="badge b-ok">does</span>
          <h3 style={{ marginTop: 10 }}>Refuses changed dependencies</h3>
          <p className="small muted">Your contract refuses a dependency whose Wasm code changed, or (for asset contracts) whose admin or admin code changed, until governance re-pins after a fixed delay. Indirect dependencies too, with <code>require_pinned</code>.</p>
        </div>
        <div className="card warn-card">
          <span className="badge b-warn">scope</span>
          <h3 style={{ marginTop: 10 }}>New calls, not funds already held</h3>
          <p className="small muted">For asset contracts it protects <b>new calls</b> through your contract (deposits, swaps). It can&apos;t stop a freeze or clawback of funds your contract already holds.</p>
        </div>
        <div className="card">
          <span className="badge b-grey">doesn&apos;t</span>
          <h3 style={{ marginTop: 10 }}>See roles inside admin contracts</h3>
          <p className="small muted">Roles stored inside an admin contract (minter, blocklister, pauser) change without any code or admin change. Pins can&apos;t see those; Pinlock Scan shows them. Re-run it to see changes.</p>
        </div>
      </div>
      <div className="grid2" style={{ marginTop: 14 }}>
        <div className="card">
          <span className="badge b-out">adopt safely</span>
          <h3 style={{ marginTop: 10 }}>Warn mode</h3>
          <p className="small muted">Per dependency: a change lets the call through and emits a <code>PinlockMismatch</code> event instead of refusing. Switching to enforce is immediate; switching back to warn waits out the delay. Proven on testnet: a deposit went through with the event in its own transaction.</p>
        </div>
        <div className="card">
          <span className="badge b-out">Stellar Registry</span>
          <h3 style={{ marginTop: 10 }}>Pin by name and version</h3>
          <p className="small muted"><code>pin_named</code> pins the hash a Registry publishes for a name and version, and pins the registry too. <code>repin_named</code> moves to the next published version at once in a managed registry, otherwise through the delay. The fast re-pin is proven on testnet against our own instance of the unmodified Stellar Registry v0.9.0 contract; on the official registry, the fast path applies to names its manager has approved. On the official registry we proved pin by name, the delayed re-pin and the refusal of an unpublished version.</p>
        </div>
      </div>
      <div className="card" style={{ marginTop: 14 }}>
        <span className="badge b-out">real protocol</span>
        <h3 style={{ marginTop: 10 }}>Blend v2 fork: oracle pinned</h3>
        <p className="small muted"><b>SDK bump</b> (contract logic unchanged; tests and one test mock updated only for SDK API changes, +441/−396 lines; 481/481 pass) <b>+ Pinlock integration</b> (+92 lines in the pool, +197 lines of new tests, no upstream line changed; the same 481 pass, plus 4 new tests: 485/485). A pool that opts in refuses a price read from a changed oracle (<code>#7007</code>) until a delayed re-pin, or warns with <code>PinlockMismatch</code>. Same borrow: +3.0% CPU instructions, +112 stroops (SDK fee estimate). A demonstration in our repo, not deployed; Blend does not use or endorse Pinlock.</p>
      </div>
      <p className="tiny faint" style={{ marginTop: 18 }}>
        Testnet examples: <Addr a={TESTNET_DEEP_VAULT} net="testnet" label="deep-dependency vault" /> · <Addr a={TESTNET_VAULT} net="testnet" label="vault-demo" />
      </p>
    </div>
  );
}
