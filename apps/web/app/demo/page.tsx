import '../site.css';
import '../inner.css';
import './demo.css';
import { readData } from '../../lib/files';
import { utcDate } from '../../lib/format';
import { testnetLabels } from '../../lib/labels';
import { Footer } from '../../components/Footer';
import { Addr } from '../../components/Addr';
import { InnerScript } from '../../components/InnerScript';
import { PageFooter } from '../../components/PageFooter';
import { DemoHero } from '../../components/demo/DemoHero';
import { DemoStory } from '../../components/demo/DemoStory';
import type { Frame, Kind } from '../../components/demo/Stage';

type Expected = { outcome: string; error?: { code: number; name: string }; value?: string };
type Step = { step: string; what: string; hash: string; ledger: number; expected: Expected; actual?: string; note?: string; url: string };
type Section = {
  date: string; ledger: number; contracts: Record<string, string>; delay_seconds: number; steps: Step[]; state?: string;
  live_checks?: { what: string; expected: Expected }[];
  deposit_cost_3_pins?: { cpu_instructions_declared: number; fee_charged_stroops?: number; tx?: string };
};
type Proofs = { network: string; replay?: Section; persistent?: Section; persistent_deep?: Section };

const ROLE: Record<string, string> = { vault_demo: 'vault-demo', oracle: 'oracle', oracle_relay: 'relay oracle', source: 'rate source', token_sac: 'PLD token (SAC)', governance: 'governance' };
const fmt = (n: number) => n.toLocaleString('en-US');
const short = (h?: string) => (h ? `${h.slice(0, 8)}…` : '…');
const txShort = (h: string) => `${h.slice(0, 6)}…${h.slice(-4)}`;
const num = (re: RegExp, s?: string) => { const m = s?.match(re); return m ? Number(m[1]) : undefined; };
const secs = (s: number) => (s >= 3600 ? `${s / 3600} h` : `${s} s`);

/** One stage frame per recorded step of the replay, derived from the steps and setup notes. */
function frames(r: Section): { ready: Frame; list: Frame[] } {
  const setup = r.steps.filter((s) => s.step === 'setup');
  const steps = r.steps.filter((s) => s.step !== 'setup');
  const v1 = setup.find((s) => /upload oracle v1/i.test(s.what))?.note;
  const v2 = setup.find((s) => /upload oracle v2/i.test(s.what))?.note;
  const rate1 = num(/rate (\d+)/, setup.find((s) => /deploy oracle/i.test(s.what))?.what) ?? 0;
  const minted = num(/mint (\d+)/i, setup.find((s) => /mint/i.test(s.what))?.what) ?? 0;
  const delay = secs(r.delay_seconds);
  let bal = minted, rate = rate1, code = v1, pin = v1, over = 'v1', up = false;
  const ready: Frame = {
    n: 0, kind: 'ready', ledger: fmt(setup.at(-1)?.ledger ?? r.ledger), url: setup.at(-1)?.url ?? '', txLabel: `setup: ${setup.length} transactions`,
    bal: fmt(bal), balNote: 'minted at setup', vaultSt: 'Pins set', pin: short(pin), pinTone: '', over, rate: String(rate), code: short(code), oracleUp: false,
    gov: 'off', govNote: 'idle', amount: '', title: 'Ready', text: '', tone: '',
  };
  const list = steps.map((s, i): Frame => {
    const amt = num(/(\d+) PLD/, s.what) ?? 0;
    const failed = s.expected.outcome !== 'success';
    let kind: Kind; let title: string; let text: string; let tone: Frame['tone'] = 'ok'; let vaultSt: string; let balNote: string;
    let pinTone: Frame['pinTone'] = ''; let gov: Frame['gov'] = 'off'; let govNote = 'idle';
    if (failed) {
      const m = s.note?.match(/user PLD (\d+) -> (\d+)/);
      kind = 'bad'; tone = 'bad'; pinTone = 'bad';
      vaultSt = `#${s.expected.error?.code} ${s.expected.error?.name}`;
      balNote = m ? `${m[1]} → ${m[2]}, nothing moved` : 'nothing moved';
      title = 'The next deposit is refused';
      text = `One ledger later the same deposit fails on-chain with #${s.expected.error?.code} ${s.expected.error?.name}, read from the failed transaction's own diagnostic events. The pin no longer matches the oracle's code, so no PLD moved.`;
    } else if (/upgrad/i.test(s.what)) {
      kind = 'up'; tone = 'up'; pinTone = 'stale'; up = true; over = 'v2'; code = v2;
      rate = num(/rate now (\d+)/, s.note) ?? rate;
      vaultSt = 'Pin is now stale'; balNote = 'unchanged';
      title = 'The oracle is upgraded';
      text = `Its admin swaps in new code: ${short(v1)} becomes ${short(v2)}, and the rate becomes ${rate}. The vault still has the old code pinned.`;
    } else if (/queue/i.test(s.what)) {
      kind = 'q'; tone = 'up'; pinTone = 'q'; gov = 'run'; govNote = `${delay} notice`;
      vaultSt = 'Re-pin queued'; balNote = 'unchanged';
      title = 'Governance queues a re-pin';
      text = `The new code is queued as the pin. It only takes effect after the ${delay} notice period, so users see it coming.`;
    } else if (/withdraw/i.test(s.what)) {
      kind = 'wd'; bal += amt; pinTone = up && pin !== code ? 'bad' : ''; vaultSt = 'Withdraw accepted'; balNote = `+${amt}`;
      title = 'Withdrawals keep working';
      text = `While deposits are refused, the user takes ${amt} PLD back out.`;
    } else {
      const repin = /re-pin/i.test(s.what);
      if (repin) { pin = code; gov = 'full'; govNote = 'promoted'; }
      kind = repin ? 'repin' : 'dep'; bal -= amt; vaultSt = 'Accepted'; balNote = `−${amt}`;
      title = repin ? `Deposits resume at ${rate}` : `Deposit ${amt} PLD`;
      text = repin
        ? 'After the notice period the new pin is promoted. It matches the oracle again, and the deposit goes through.'
        : `The vault checks its pins before it uses the oracle. They match, so the deposit goes through at rate ${rate}.`;
    }
    const pinText = kind === 'q' ? `${short(code)} queued` : pinTone === 'bad' ? `${short(pin)} ≠ ${short(code)}` : short(pin);
    return {
      n: i + 1, kind, ledger: fmt(s.ledger), url: s.url, txLabel: `${failed ? 'failed tx' : 'tx'} ${txShort(s.hash)}`,
      bal: fmt(bal), balNote, vaultSt, pin: pinText, pinTone, over, rate: String(rate), code: short(code), oracleUp: up && pin !== code,
      gov, govNote, amount: String(amt), title, text, tone,
    };
  });
  return { ready, list };
}

export const metadata = { title: 'Demo · Pinlock' };

export default function Demo() {
  const p = readData<Proofs>('testnet.json');
  const labels = testnetLabels();
  const r = p?.replay;
  const d = p?.persistent_deep;
  if (!r) return <div className="demopage"><section className="dhero"><div className="wrap"><p className="warn">proofs/testnet.json not found: run <code>npm run demo:testnet</code>.</p></div></section><InnerScript /></div>;

  const { ready, list } = frames(r);
  const steps = r.steps.filter((s) => s.step !== 'setup');
  const fi = steps.findIndex((s) => s.expected.outcome !== 'success');
  const fail = steps[fi];
  const L = fmt(fail.ledger);
  const prefix = L.slice(0, -2);
  const last = Number(L.slice(-2));
  const chips = steps.slice(Math.max(0, fi - 2), fi + 1).map((s) => ({
    ledger: fmt(s.ledger),
    label: s.expected.outcome !== 'success' ? 'deposit refused' : /upgrad/i.test(s.what) ? 'oracle upgraded' : /deposit/i.test(s.what) ? 'deposit accepted' : s.what,
    tone: (s.expected.outcome !== 'success' ? 'bad' : /upgrad/i.test(s.what) ? 'up' : 'ok') as 'ok' | 'up' | 'bad',
  }));
  const moved = fail.note?.match(/user PLD (\d+) -> (\d+)/);
  const head = `Replay of the ${utcDate(r.date)} run · vault-demo · notice period ${secs(r.delay_seconds)}`;
  const deep = d?.steps.filter((s) => s.step !== 'setup') ?? [];
  const dsetup = d?.steps.filter((s) => s.step === 'setup') ?? [];
  const cost = d?.deposit_cost_3_pins;
  const srcV1 = (d as unknown as { wasm?: Record<string, string> })?.wasm?.source_v1;
  const srcV2 = (d as unknown as { wasm?: Record<string, string> })?.wasm?.source_v2;

  return (
    <div className="demopage">
      <section className="dhero">
        <div className="wrap">
          <div>
            <p className="mono dk" data-load style={{ ['--i' as string]: 0 }}>● Demo · real testnet transactions · {utcDate(r.date)}</p>
            <DemoHero prefix={prefix} last={last} chips={chips} />
          </div>
          <div>
            <h1 data-load style={{ ['--i' as string]: 2 }}>A deposit failed on&#8209;chain one ledger after the oracle it pinned was upgraded.</h1>
            <dl className="facts-d" data-load style={{ ['--i' as string]: 3 }}>
              <dt>error</dt><dd className="e">#{fail.expected.error?.code} {fail.expected.error?.name}</dd>
              <dt>user PLD</dt><dd className="mono">{moved ? `${moved[1]} → ${moved[2]}, nothing moved` : 'nothing moved'}</dd>
              <dt>read from</dt><dd>the failed transaction&apos;s own diagnostic events</dd>
              <dt>tx</dt><dd><a className="mono" href={fail.url} target="_blank" rel="noreferrer">{txShort(fail.hash)} on stellar.expert ↗</a></dd>
            </dl>
            <a href="#story" className="cue" data-load style={{ ['--i' as string]: 4 }}>Replay the run, step by step <i aria-hidden="true">↓</i></a>
          </div>
        </div>
      </section>

      <DemoStory ready={ready} frames={list} head={head} delay={secs(r.delay_seconds)} refusedAt={fi + 1} />

      {d && (
        <section className="dsec dark" data-sec>
          <div className="wrap">
            <div className="dintro" data-rv="left">
              <p className="mono dk2">Second run · {utcDate(d.date)} · a permanent vault, notice period {secs(d.delay_seconds)}, never re-pinned</p>
              <h2>The oracle didn&apos;t change. Its source did.</h2>
              <p className="dl">Here the oracle is a relay that can&apos;t be upgraded. It reads its rate from another contract, and that one was upgraded. The relay&apos;s code is identical, yet <code>B.rate()</code> now returns {d.live_checks?.find((c) => /rate\(\)/.test(c.what))?.expected.value ?? 'the new rate'}. The vault pinned the source too, so the deposit was refused.</p>
            </div>
            <div className="dgrid2">
              <div className="stack">
                <div className="lay a" data-rv="pop" style={{ ['--i' as string]: 1 }}><div><b>vault-demo</b><span className="mono">A · the contract users call</span></div><span className="mono st">pins token, oracle B and source C</span></div>
                <div className="dlink" data-rv style={{ ['--i' as string]: 1 }}><span className="mono">calls rate()</span></div>
                <div className="lay b" data-rv="pop" style={{ ['--i' as string]: 2 }}><div><b>oracle B</b><span className="mono">relay · immutable · reads C</span></div><span className="mono st okt">✓ code unchanged · pin matches</span></div>
                <div className="dlink hot" data-rv style={{ ['--i' as string]: 2 }}><span className="mono">reads rate() from</span></div>
                <div className="lay c" data-rv="pop" style={{ ['--i' as string]: 3 }}><div><b>source C</b><span className="mono">where the rate comes from · upgradeable</span></div><span className="mono st badt">✗ upgraded after pinning{srcV1 && srcV2 ? ` · ${short(srcV1)} → ${short(srcV2)}` : ''}</span></div>
              </div>
              <div>
                <h3 data-rv style={{ ['--i' as string]: 2 }}>The run, ledger by ledger</h3>
                {deep.map((s, i) => {
                  const bad = s.expected.outcome !== 'success';
                  const res = bad ? `#${s.expected.error?.code} refused` : /upgrad/i.test(s.what) ? (s.note ?? 'upgraded') : 'accepted';
                  return (
                    <div key={s.hash} className="drow" data-rv style={{ ['--i' as string]: i + 3 }}>
                      <span className="mono">{fmt(s.ledger)}</span>
                      <span>{s.what.replace(/: (accepted|REFUSED on-chain.*)$/i, '')}</span>
                      <a className={`mono ${bad ? 'badt' : /upgrad/i.test(s.what) ? 'upt' : 'okt'}`} href={s.url} target="_blank" rel="noreferrer">{res} ↗</a>
                    </div>
                  );
                })}
                <p className="small dnote" data-rv style={{ ['--i' as string]: 8 }}>Each row links to its transaction on stellar.expert. <a href={`/pins/?q=${d.contracts.vault_demo}`}>See this vault&apos;s dependency tree →</a></p>
              </div>
            </div>
          </div>
        </section>
      )}

      {d && (
        <section className="dsec cream" data-sec data-light>
          <div className="wrap dgrid3">
            <div>
              <p className="mono dk2" data-rv="left">Not a recording: re-proven by simulation each time you run it</p>
              <h2 data-rv="left">Still refusing, right now</h2>
              <p className="dl" data-rv style={{ ['--i' as string]: 1 }}>The permanent vault was never re-pinned. Anyone can re-run these read-only checks against testnet:</p>
              <div className="cmd" data-rv style={{ ['--i' as string]: 2 }}><span>$</span> npm run verify:live</div>
              <div className="checks">
                {d.live_checks?.map((c, i) => {
                  const ok = c.expected.outcome === 'success';
                  // "check(token): pin matches" → check(token) | pin matches; "B.rate() now returns …" → B.rate() | returns 105
                  const colon = c.what.indexOf(': ');
                  const fn = colon > 0 ? c.what.slice(0, colon) : c.what.split(' ')[0];
                  const said = colon > 0 ? c.what.slice(colon + 2) : '';
                  return (
                    <div key={c.what} className="ckrow" data-rv style={{ ['--i' as string]: i + 3 }}>
                      <b className={ok ? 'okt' : 'badt'}>{ok ? '✓' : '✗'}</b>
                      <span className="mono">{fn}</span>
                      <span className={ok ? '' : 'badt'}>{ok ? (c.expected.value ? `returns ${c.expected.value}` : said || 'ok') : `refused · #${c.expected.error?.code} ${c.expected.error?.name}`}</span>
                    </div>
                  );
                })}
              </div>
              {p?.persistent?.live_checks && (
                <p className="small dnote" data-rv style={{ ['--i' as string]: 9 }}>
                  A second permanent vault, with the oracle pinned directly, is re-checked the same way: its oracle check and its deposit both still fail with #{p.persistent.live_checks.find((c) => c.expected.error)?.expected.error?.code}.
                </p>
              )}
            </div>
            <div>
              {cost && (
                <div className="costcard" data-rv="pop" style={{ ['--i' as string]: 3 }}>
                  <p className="mono">What a deposit that checks 3 pins costs</p>
                  <div className="big">{fmt(cost.cpu_instructions_declared)}</div>
                  <div className="mono sm">CPU instructions declared, of a 100,000,000 limit</div>
                  <div className="meter" aria-hidden="true"><i style={{ width: `${Math.max(0.6, cost.cpu_instructions_declared / 1e6)}%` }} /></div>
                  {cost.fee_charged_stroops ? <div className="fee"><b>{(cost.fee_charged_stroops / 1e7).toFixed(4)} XLM</b><span className="mono">fee, {fmt(cost.fee_charged_stroops)} stroops</span></div> : null}
                  {cost.tx && <a className="mono" href={`https://stellar.expert/explorer/testnet/tx/${cost.tx}`} target="_blank" rel="noreferrer">deposit tx {txShort(cost.tx)} ↗</a>}
                </div>
              )}
              <p className="scope" data-rv style={{ ['--i' as string]: 4 }}>
                <b>What this protects.</b> For a Wasm dependency like this oracle, the pin is on its code. For an asset contract (SAC), Pinlock pins its admin address and the admin&apos;s code instead.
                It protects new deposits and calls only, not funds the vault already holds: an issuer can still freeze or claw those back without any call from the vault.
              </p>
              <details className="dd" data-rv style={{ ['--i' as string]: 5 }}>
                <summary>Contracts and setup transactions</summary>
                <h4>Replay ({utcDate(r.date)})</h4>
                <div className="addrs">{Object.entries(r.contracts).map(([k, a]) => <Addr key={k} a={a} net="testnet" label={ROLE[k] ?? labels[a] ?? k} />)}</div>
                <ul>{r.steps.filter((x) => x.step === 'setup').map((x) => <li key={x.hash}>{x.what}: <a href={x.url} target="_blank" rel="noreferrer">{x.hash.slice(0, 12)}…</a></li>)}</ul>
                <h4>Permanent vault ({utcDate(d.date)})</h4>
                <div className="addrs">{Object.entries(d.contracts).map(([k, a]) => <Addr key={k} a={a} net="testnet" label={ROLE[k] ?? labels[a] ?? k} />)}</div>
                <ul>{dsetup.map((x) => <li key={x.hash}>{x.what}: <a href={x.url} target="_blank" rel="noreferrer">{x.hash.slice(0, 12)}…</a></li>)}</ul>
              </details>
            </div>
          </div>
        </section>
      )}

      <PageFooter note={<Footer net="testnet" />} />
      <InnerScript />
    </div>
  );
}
