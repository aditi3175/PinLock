import '../site.css';
import '../inner.css';
import { PageShell } from '../../components/PageShell';
import { readData } from '../../lib/files';
import { utcDate } from '../../lib/format';
import { testnetLabels } from '../../lib/labels';
import { Footer } from '../../components/Footer';
import { Addr } from '../../components/Addr';

type Expected = { outcome: string; error?: { code: number; name: string }; value?: string };
type Step = { step: string; what: string; hash: string; ledger: number; expected: Expected; actual?: string; note?: string; url: string };
type Section = {
  date: string; ledger: number; contracts: Record<string, string>; delay_seconds: number; steps: Step[]; state?: string;
  live_checks?: { what: string; expected: Expected }[];
  deposit_cost_3_pins?: { cpu_instructions_declared: number; fee_charged_stroops?: number; tx?: string };
};
type Proofs = { network: string; replay?: Section; persistent?: Section; persistent_deep?: Section };

const ROLE: Record<string, string> = { vault_demo: 'vault-demo', oracle: 'oracle', oracle_relay: 'relay oracle', source: 'rate source', token_sac: 'PLD token (SAC)', governance: 'governance' };

function icon(s: Step) {
  if (s.expected.outcome !== 'success') return { c: 'bad', i: '✕' };
  if (/upgrad/i.test(s.what)) return { c: 'info', i: '⬆' };
  if (/queue/i.test(s.what)) return { c: 'info', i: '⏱' };
  if (/withdraw/i.test(s.what)) return { c: 'ok', i: '↩' };
  return { c: 'ok', i: '✓' };
}

function Timeline({ steps }: { steps: Step[] }) {
  return (
    <ol className="timeline">
      {steps.map((s) => {
        const ic = icon(s);
        const refused = s.expected.outcome !== 'success';
        return (
          <li key={s.hash} data-reveal>
            <span className={`dot ${ic.c}`} aria-hidden="true">{ic.i}</span>
            <div className={`card ${refused ? 'bad-card' : ''}`}>
              <div className="tiny faint">Step {s.step} · ledger {s.ledger}</div>
              {refused
                ? <>
                    <div className="err-headline">Error #{s.expected.error?.code} {s.expected.error?.name}</div>
                    <div><b>{s.what}</b></div>
                  </>
                : <div className="row" style={{ gap: 8 }}><b>{s.what}</b><span className="badge b-ok">{/deposit|withdraw/i.test(s.what) ? 'accepted' : 'succeeded'}</span></div>}
              {s.note && <div className="small muted" style={{ marginTop: 4 }}>{s.note}</div>}
              <div className="small" style={{ marginTop: 6 }}>
                <a href={s.url} target="_blank" rel="noreferrer">{refused ? 'Failed transaction' : 'Transaction'} {s.hash.slice(0, 10)}… ↗</a>
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function Contracts({ c, labels }: { c: Record<string, string>; labels: Record<string, string> }) {
  return (
    <div className="row small" style={{ gap: '8px 18px' }}>
      {Object.entries(c).map(([k, a]) => <Addr key={k} a={a} net="testnet" label={ROLE[k] ?? labels[a] ?? k} />)}
    </div>
  );
}

function Setup({ s }: { s: Section }) {
  const setup = s.steps.filter((x) => x.step === 'setup');
  return (
    <details className="small" style={{ marginTop: 10 }}><summary>Setup transactions ({setup.length})</summary>
      <ul>{setup.map((x) => <li key={x.hash}>{x.what}: <a href={x.url} target="_blank" rel="noreferrer">{x.hash.slice(0, 12)}…</a></li>)}</ul>
    </details>
  );
}

function LiveChecks({ s }: { s: Section }) {
  if (!s.live_checks?.length) return null;
  return (
    <ul className="small" style={{ listStyle: 'none', padding: 0, margin: '10px 0 0' }}>
      {s.live_checks.map((c) => (
        <li key={c.what} style={{ margin: '6px 0' }}>
          {c.expected.outcome === 'success'
            ? <span className="badge b-ok">{c.expected.value ? `returns ${c.expected.value}` : 'ok'}</span>
            : <span className="badge b-bad">#{c.expected.error?.code} {c.expected.error?.name}</span>}
          {c.what}
        </li>
      ))}
    </ul>
  );
}

export const metadata = { title: 'Testnet demo · Pinlock' };

export default function Demo() {
  const p = readData<Proofs>('testnet.json');
  const labels = testnetLabels();
  const r = p?.replay;
  const d = p?.persistent_deep;
  return (
    <PageShell label="Testnet · real signed transactions" title="The oracle changed, so the vault refused" note={<Footer net="testnet" />}
      lead={<p>
        A vault pinned its oracle&apos;s code; the oracle was then upgraded (rate 100 → 105). The next deposit failed <b>on-chain</b> with{' '}
        <b className="bad">#7007 CodeChanged</b> before any funds moved, and deposits resumed only after governance re-pinned and the notice period passed.
      </p>}>

      {!r && <p className="warn">proofs/testnet.json not found: run <code>npm run demo:testnet</code>.</p>}
      {r && <>
        <p className="small muted">Run {utcDate(r.date)} · testnet ledger {r.ledger} · re-check any time with <code>npm run verify:live</code></p>
        <Timeline steps={r.steps.filter((s) => s.step !== 'setup')} />
        <h3 style={{ marginTop: 28 }}>Contracts</h3>
        <Contracts c={r.contracts} labels={labels} />
        <Setup s={r} />
      </>}

      {d && <>
        <h2>Deep dependency: the oracle didn&apos;t change, its source did</h2>
        <div className="summary">
          The vault&apos;s oracle can&apos;t be upgraded and still matches its pin. The contract it reads its rate from was upgraded, and the vault pinned that one too,
          so the deposit was refused on-chain with <b className="bad">#7007</b>. Without that indirect pin the new rate would have gone through unnoticed.
        </div>
        <p className="small muted">Run {utcDate(d.date)} · testnet ledger {d.ledger} · delay {d.delay_seconds / 3600} h · permanent instance, never re-pinned</p>
        <Timeline steps={d.steps.filter((s) => s.step !== 'setup')} />
        <div className="grid g2" style={{ marginTop: 16 }}>
          <div className="card">
            <h3>Live now (re-proven by simulation)</h3>
            <LiveChecks s={d} />
            <div className="small" style={{ marginTop: 10 }}><a href={`/pins/?q=${d.contracts.vault_demo}`}>See its dependency tree →</a></div>
          </div>
          <div className="card">
            <h3>Contracts</h3>
            <Contracts c={d.contracts} labels={labels} />
            {d.deposit_cost_3_pins && <p className="small muted" style={{ marginTop: 12 }}>
              A whole deposit checking 3 pins declared a {d.deposit_cost_3_pins.cpu_instructions_declared.toLocaleString('en-US')} CPU-instruction limit (100M allowed)
              {d.deposit_cost_3_pins.fee_charged_stroops ? <> and paid {(d.deposit_cost_3_pins.fee_charged_stroops / 1e7).toFixed(4)} XLM in fees</> : null}.</p>}
            <Setup s={d} />
          </div>
        </div>
      </>}

      <h2>Persistent instance</h2>
      {p?.persistent
        ? <div className="card">
            <div className="row small"><Addr a={p.persistent.contracts.vault_demo} net="testnet" label="vault-demo" /><span className="muted">{p.persistent.state}</span></div>
            <div className="small muted" style={{ marginTop: 4 }}>Deployed {utcDate(p.persistent.date)} · testnet ledger {p.persistent.ledger}</div>
            <LiveChecks s={p.persistent} />
            <div className="small muted" style={{ marginTop: 8 }}>These are re-proven by simulation on every <code>npm run verify:live</code>, with no transaction history needed.</div>
          </div>
        : <p className="small muted">Not deployed yet (<code>npm run deploy:testnet</code>).</p>}

      <div className="note small">
        <b>Scope.</b> For a Wasm dependency like this oracle, the pin is on its code. For an asset contract (SAC), Pinlock pins its admin address and the admin&apos;s code instead,
        and it protects <b>new deposits and calls only</b>, not funds the vault already holds: an issuer can still freeze or claw back those without any call from the vault.
      </div>
    </PageShell>
  );
}
