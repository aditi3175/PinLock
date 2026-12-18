import { readData } from '../../lib/files';
import { utcDate } from '../../lib/format';
import { Footer } from '../../components/Footer';

type Step = { step: string; what: string; hash: string; ledger: number; expected: { outcome: string; error?: { code: number; name: string } }; note?: string; url: string };
type Section = { date: string; ledger: number; contracts: { vault_demo: string; token_sac: string; oracle: string; governance: string }; delay_seconds: number; steps: Step[]; state?: string; live_checks?: { what: string; expected: Step['expected'] }[] };
type Proofs = { network: string; replay?: Section; persistent?: Section };

const ct = (c: string) => `https://stellar.expert/explorer/testnet/contract/${c}`;
const exp = (e: Step['expected']) => (e.outcome === 'success' ? <span className="ok">success</span> : <span className="bad">refused: Error #{e.error?.code} {e.error?.name}</span>);

export default function Demo() {
  const p = readData<Proofs>('testnet.json');
  const r = p?.replay;
  const main = r?.steps.filter((s) => s.step !== 'setup') ?? [];
  return (
    <div>
      <h1>Pinlock on testnet: the oracle changed, so the vault refused</h1>
      <p className="lead">
        A vault depends on a price oracle. It pinned the oracle's code. The oracle was then upgraded (its rate changed from 100 to 105).
        The next deposit was <b>refused on-chain</b> with <code>Error(Contract, #7007) CodeChanged</code>, in the same transaction, before any funds moved.
        Withdrawals kept working. After governance reviewed the new code and the notice period passed, deposits resumed.
      </p>
      {!r && <p className="warn">proofs/testnet.json not found: run <code>npm run demo:testnet</code>.</p>}
      {r && <>
        <p className="small muted">Run {utcDate(r.date)} · testnet ledger {r.ledger} · re-check any time with <code>npm run verify:live</code></p>
        <ol className="steps">
          {main.map((s) => (
            <li key={s.hash} className="card">
              <div className="row"><b>Step {s.step}.</b> {s.what} <span className="chip">expected: {exp(s.expected)}</span></div>
              {s.note && <div className="small muted">{s.note}</div>}
              <div className="small"><a href={s.url} target="_blank" rel="noreferrer">tx {s.hash.slice(0, 12)}…</a> · ledger {s.ledger}</div>
            </li>
          ))}
        </ol>
        <h2>Contracts</h2>
        <ul className="small mono">
          <li>vault-demo <a href={ct(r.contracts.vault_demo)}>{r.contracts.vault_demo}</a></li>
          <li>oracle <a href={ct(r.contracts.oracle)}>{r.contracts.oracle}</a></li>
          <li>token (SAC) <a href={ct(r.contracts.token_sac)}>{r.contracts.token_sac}</a></li>
          <li>governance {r.contracts.governance}</li>
        </ul>
        <details className="small"><summary>Setup transactions ({r.steps.length - main.length})</summary>
          <ul>{r.steps.filter((s) => s.step === 'setup').map((s) => <li key={s.hash}>{s.what}: <a href={s.url}>{s.hash.slice(0, 12)}…</a></li>)}</ul>
        </details>
      </>}

      <h2>Persistent instance</h2>
      {p?.persistent
        ? <div className="card small">
            <div>vault-demo <a className="mono" href={ct(p.persistent.contracts.vault_demo)}>{p.persistent.contracts.vault_demo}</a> · {p.persistent.state}</div>
            <div className="muted">Deployed {utcDate(p.persistent.date)} · testnet ledger {p.persistent.ledger}</div>
            <ul>{p.persistent.live_checks?.map((c) => <li key={c.what}>{c.what}: {exp(c.expected)}</li>)}</ul>
            <div className="muted">These are re-proven by simulation on every <code>npm run verify:live</code>, with no transaction history needed.</div>
          </div>
        : <p className="small muted">Not deployed yet (<code>npm run deploy:testnet</code>).</p>}

      <div className="note small">
        <b>Scope.</b> For a Wasm dependency like this oracle, the pin is on its code. For an asset contract (SAC), Pinlock pins its admin address and the admin's code instead,
        and it protects <b>new deposits and calls only</b>, not funds the vault already holds: an issuer can still freeze or claw back those without any call from the vault.
      </div>
      <Footer net="testnet" />
    </div>
  );
}
