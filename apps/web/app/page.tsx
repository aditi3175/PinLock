import { short } from '@pinlock/core/browser';
import type { PowerRow } from '@pinlock/core/browser';
import { readData } from '../lib/files';
import { SHOW_FINDINGS, TESTNET_VAULT } from '../lib/flags';

type Index = { assets: { code: string; ledger: number; sac?: { address: string; admin: string | null }; table: PowerRow[] }[] };

// Headline rows: proven, and either 1 on-chain key or an upgrade/mint/role power.
function headline(rows: PowerRow[]) {
  return rows
    .filter((x) => x.status === 'proven' && !x.power.startsWith('SAC:'))
    .filter((x) => x.keys === '1 key' || /upgrade|mint|grant_role|blocklist/.test(x.fn))
    .slice(0, 6);
}

export default function Home() {
  const idx = readData<Index>('index.json');
  return (
    <div>
      <h1>Who can change the Stellar contracts you depend on?</h1>
      <p className="lead">
        Pinlock Scan follows an asset from its issuer to its asset contract, the admin contract behind it, and the roles inside,
        then proves by simulation who must sign each sensitive call and how many on-chain keys that takes.
        The Pinlock library lets your contract refuse to call a dependency whose code or admin changed since you reviewed it.
      </p>
      <div className="row" style={{ marginBottom: 8 }}>
        <a className="btn" href={SHOW_FINDINGS ? '/scan/?q=asset A' : '/scan/'}>Scan an asset</a>
        <a className="btn" href={SHOW_FINDINGS ? '/pins/?q=C…' : `/pins/?q=${TESTNET_VAULT}`}>Pins for a contract</a>
        <a className="btn" href="/demo/">See a refusal on testnet</a>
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
            <div className="small muted">snapshot recorded by ledger {a.ledger}{a.sac?.admin && <> · SAC admin <span className="mono">{short(a.sac.admin)}</span></>}</div>
            <ul className="small">
              {headline(a.table).map((x, i) => (
                <li key={i}>
                  <b>{x.power}</b>: needs <span className="mono">{x.signers.map(short).join(' + ')}</span>{' '}
                  <span className="chip">{x.keys === '1 key' ? '1 on-chain key' : x.keys}</span>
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

      <h2>What Pinlock does and doesn't do</h2>
      <ul className="small">
        <li>A Pinlock pin makes your contract refuse a dependency whose Wasm code changed, or (for asset contracts) whose admin or admin code changed, until governance re-pins after a fixed delay.</li>
        <li>For asset contracts it protects <b>new calls</b> through your contract (deposits, swaps). It can't stop a freeze or clawback of funds your contract already holds.</li>
        <li>Roles stored inside an admin contract (minter, blocklister, pauser) change without any code or admin change. Pins can't see those; Pinlock Scan watches them.</li>
      </ul>
    </div>
  );
}
