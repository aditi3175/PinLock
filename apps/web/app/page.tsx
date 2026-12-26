import './site.css';
import './home.css';
import type { PowerRow } from '@pinlock/core/browser';
import { readData } from '../lib/files';
import { SHOW_FINDINGS } from '../lib/flags';
import { Addr } from '../components/Addr';
import { IssuerNotes } from '../components/IssuerNotes';
import { testnetLabels } from '../lib/labels';
import { PageFooter } from '../components/PageFooter';
import type { PinsData } from '../lib/types';
import { InnerScript } from '../components/InnerScript';
import { fromClaim, siteClaims } from '../lib/claims';
import { HeroGrid } from '../components/HeroGrid';
import { CallsCode } from '../components/CallsCode';

// Home page: the hero (headline, one line, the mainnet figure), then what Pinlock adds to a contract,
// the evidence, and the three calls.
// Every number is read from a docs/CLAIMS.md row (the build fails if the row stops saying it).

type Index = { assets: { code: string; ledger: number; sac?: { address: string; admin: string | null }; table: PowerRow[] }[] };

const oneKey = (x: PowerRow) => (x.minKeys === undefined ? x.keys === '1 key' : x.minKeys === 1);
function headline(rows: PowerRow[]) {
  return rows
    .filter((x) => x.status === 'proven' && !x.power.startsWith('SAC:'))
    .filter((x) => oneKey(x) || /upgrade|mint|grant_role|blocklist/.test(x.fn))
    .slice(0, 6);
}

const sh = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

type Node = { name: string; addr: string; pin: string; via: 'direct' | 'indirect' };
type Steps = { replay?: { steps: { what: string; note?: string; url?: string; expected: { outcome: string; error?: { code: number; name: string } } }[] }; persistent_deep?: { date: string; steps: { step: string; what: string; ledger: number; expected: { outcome: string; error?: { code: number; name: string } }; note?: string }[] } };

/** The deep testnet vault and the pins it holds, from its recorded snapshot. */
function tree(labels: Record<string, string>) {
  const d = readData<PinsData>('pins-testnet-deep.json');
  if (!d) return null;
  const nm = (a: string) => (labels[a] ?? sh(a)).replace(/ \(SAC\)$/, '');
  const node = (x: PinsData['plan']['pins'][number]): Node => {
    const v = x.stored?.found ? x.stored.value : null;
    const pin = !v ? 'not pinned' : v.pin === 'Code' ? `pin: code ${v.hash.slice(0, 8)}` : `pin: admin ${sh(v.admin ?? '')}`;
    return { name: nm(x.dep), addr: sh(x.dep), pin, via: x.via === 'indirect' ? 'indirect' : 'direct' };
  };
  const direct = d.plan.pins.filter((x) => x.via !== 'indirect');
  const deep = d.plan.pins.find((x) => x.via === 'indirect');
  return {
    vault: { name: nm(d.plan.input), addr: sh(d.plan.input), n: d.plan.pins.filter((x) => x.stored?.found).length, of: d.plan.pins.length },
    // the dependency the indirect one hangs off goes second, so its child sits beside it
    direct: direct.sort((a, b) => Number(a.dep === deep?.path[1]) - Number(b.dep === deep?.path[1])).map(node),
    deep: deep ? node(deep) : null,
  };
}

export default function Home() {
  const idx = readData<Index>('index.json');
  const { shown: all } = siteClaims(SHOW_FINDINGS);
  const tests = fromClaim(all, 'B6', '481');
  const extra = fromClaim(all, 'B6', '7 new Pinlock tests').split(' ')[0];
  const cost = fromClaim(all, 'B8', '+3.0%');
  const pct = fromClaim(all, 'M2', '(80%)').replace(/[()]/g, '');
  const depth = fromClaim(all, 'M2', 'up to 4 levels').replace('up to ', '');
  const blendCost = fromClaim(all, 'B7', "The cost: until governance re-pins, liquidations run at the changed oracle's prices, so a bad oracle can still liquidate healthy positions");
  fromClaim(all, 'T3', 'Deep case on testnet'); // the card below is T3's run
  const trips = fromClaim(all, 'T17', '7 on-chain refusals').split(' ')[0];
  const nClaims = all.length;
  const t = tree(testnetLabels());
  const deepRun = readData<Steps>('testnet.json')?.persistent_deep;
  const refused = deepRun?.steps.find((s) => s.step !== 'setup' && s.expected.outcome !== 'success');
  const moved = refused?.note?.match(/user PLD (\d+) -> (\d+)/);
  // the Three calls window: the replay's accepted deposit and its refused one (claims T1, L2)
  const rs = readData<Steps>('testnet.json')?.replay?.steps ?? [];
  const accepted = rs.find((s) => /^deposit \d+ PLD: accepted$/.test(s.what));
  const refusal = rs.find((s) => s.expected.outcome === 'failed' && s.expected.error);
  const still = refusal?.note?.match(/user PLD (\d+) -> (\d+)/);
  if (!accepted || !refusal?.expected.error || !still || still[1] !== still[2]) throw new Error('testnet.json replay: accepted/refused deposit steps not found');
  const okLine = `→ deposit ${accepted.what.match(/\d+/)![0]} PLD · pins match · ok`;
  const noLine = `→ oracle upgraded · deposit · Error(Contract, #${refusal.expected.error.code}) ${refusal.expected.error.name} · no funds moved`;
  return (
    <div className="homepage">
      <section className="xh" id="top">
        <HeroGrid />
        <div className="xh-in">
          <p className="xh-k" data-load>Soroban library</p>
          <h1 data-load style={{ ['--i' as string]: 1 }}>You see one contract.<span className="l2">It runs on many.</span></h1>
          <div data-load style={{ ['--i' as string]: 3 }}>
            <p className="xh-lead">Pinlock pins the code of every contract yours depends on, even indirectly, and refuses the call when one changes, until governance reviews it.</p>
            <div className="xh-cta"><a className="btn pink" href="/demo/">See it refuse →</a><a className="btn ghost" href="/docs/">Integrate</a></div>
          </div>
          <div className="xh-stat" data-load style={{ ['--i' as string]: 4 }}>
            <p className="s1"><b>{pct}</b> of pinnable dependencies are indirect, up to {depth} deep</p>
            <p className="s2">3 major Stellar DeFi protocols · mainnet · Dec 20, 2026</p>
          </div>
        </div>
      </section>

      <section className="xs bp" data-sec data-light>
        <div className="wrap">
          <h2 data-rv="left">What Pinlock adds to your contract.</h2>
          <div className="bp-grid">
            <div className="bp-col l">
              <div className="bp-c" data-rv="left" style={{ ['--i' as string]: 1 }}><em className="mono">pins</em><b>The code you reviewed</b><span>One stored hash per dependency, direct or indirect. For an asset: its admin.</span></div>
              <div className="bp-c" data-rv="left" style={{ ['--i' as string]: 2 }}><em className="mono">governance</em><b>A notice period</b><span>Set once, at least an hour. A new pin only lands after it.</span></div>
            </div>
            <div className="bp-card" data-rv="pop">
              <b>your vault</b>
              <div className="r g"><span className="mono">deposit()</span><span className="mono">checks pins</span></div>
              <div className="r w"><span className="mono">withdraw()</span><span className="mono">never blocked</span></div>
              <div className="r"><span className="mono">pinned set</span><span className="mono">{t ? `${t.vault.of} contracts` : 'per dependency'}</span></div>
              <div className="r"><span className="mono">governance</span><span className="mono">+ delay</span></div>
            </div>
            <div className="bp-col r">
              <div className="bp-c" data-rv style={{ ['--i' as string]: 3 }}><em className="mono">check</em><b>In the same transaction</b><span>Nothing can change between “checked” and “called”. A refusal moves no funds.</span></div>
              <div className="bp-c" data-rv style={{ ['--i' as string]: 4 }}><em className="mono">exits</em><b>Users can always leave</b><span>Guard what adds risk. vault-demo&apos;s withdraw is never guarded.</span></div>
            </div>
          </div>
        </div>
      </section>

      <section className="xs dark ev-s" data-sec>
        <div className="wrap">
          <div className="ev-h">
            <h2 data-rv="left">The evidence.</h2>
            <div className="ev-n" data-rv style={{ ['--i' as string]: 3 }}>
              <a href="/proof/#T17"><b>{trips}</b><span>on-chain refusals</span></a>
              <a href="/proof/"><b>{nClaims}</b><span>claims, each pointing to its evidence</span></a>
            </div>
          </div>
          <div className="ev">
            {refused && (
              <div className="ev-l" data-rv style={{ ['--i' as string]: 1, ['--rot' as string]: '-1.2deg' }}>
                <span className="ev-t mono">Deep vault · testnet · {deepRun ? new Date(deepRun.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : ''}</span>
                <b>#{refused.expected.error?.code}</b>
                <p>The oracle didn&apos;t change; its rate source did. The deposit failed on-chain.</p>
                <dl className="mono"><dt>ledger</dt><dd>{refused.ledger.toLocaleString('en-US')}</dd>{moved && <><dt>PLD</dt><dd>{moved[1]} → {moved[2]}, nothing moved</dd></>}<dt>still refusing</dt><dd>npm run verify:live</dd></dl>
                <div className="ev-a mono"><a href="/proof/#T3">claim T3 →</a><a href="/demo/">the replay →</a></div>
              </div>
            )}
            <div className="ev-l" data-rv style={{ ['--i' as string]: 2, ['--rot' as string]: '1deg' }}>
              <span className="ev-t mono">Fork of Blend v2 at 0bf9b74d22 · not deployed</span>
              <b>{tests}</b>
              <p>Blend&apos;s own tests, unchanged and passing with Pinlock in. New borrows refused, liquidations kept.</p>
              <p className="ev-c">{blendCost}.</p>
              <dl className="mono"><dt>Pinlock tests</dt><dd>+{extra}</dd><dt>guarded borrow</dt><dd>{cost} CPU</dd><dt>note</dt><dd>Blend does not use or endorse Pinlock</dd></dl>
              <div className="ev-a mono"><a href="/proof/#B6">{tests} + {extra} tests: B6 →</a><a href="/proof/#B8">{cost} CPU: B8 →</a></div>
            </div>
          </div>
        </div>
      </section>

      <section className="xs calls" data-sec data-light id="calls">
        <div className="wrap">
          <div className="calls-top">
            <div>
              <p className="calls-k" data-rv="left">● Integrate</p>
              <h2 data-rv="left">Three calls.<br />Nothing to deploy.</h2>
              <p className="calls-p" data-rv style={{ ['--i' as string]: 1 }}>Pinlock is a library. It runs inside your contract, against its own storage. No new contract.</p>
              <a className="btn ink" href="/docs/" data-rv style={{ ['--i' as string]: 2 }}>Integration guide →</a>
            </div>
            <CallsCode ok={okLine} no={noLine} txUrl={refusal.url} />
          </div>
          <div className="chips" data-rv style={{ ['--i' as string]: 3 }}>
            <a className="chip" href="/proof/#B8"><b>{cost} CPU</b> on a guarded borrow (Blend v2 fork) <i>B8 →</i></a>
            <a className="chip" href="/proof/#B6"><b>{tests}</b> Blend tests unchanged and passing on the fork <i>B6 →</i></a>
            <a className="chip" href="/proof/#T17"><b>{trips}</b> on-chain refusals, re-checkable <i>T17 →</i></a>
          </div>
        </div>
      </section>

      <section className="xs dark who" data-sec>
        <div className="wrap">
          <h2 data-rv="left">Who it&apos;s for.</h2>
          <div className="who-g">
            <div className="who-c" data-rv style={{ ['--i' as string]: 1 }}>
              <em className="mono">Protocol teams</em>
              <b>The library.</b>
              <span>Pin what your contract calls and guard the calls that open risk.</span>
            </div>
            <div className="who-c" data-rv style={{ ['--i' as string]: 2 }}>
              <em className="mono">Curators and risk teams</em>
              <b>Pinlock Scan and the pinlock-check Action.</b>
              <span>No integration needed. Run Scan before listing an asset or protocol, and the Action in a scheduled CI job.</span>
            </div>
            <a className="who-scan" href="/scan/" data-rv style={{ ['--i' as string]: 3 }}>
              <em className="mono">Pinlock Scan</em>
              <b>Who must sign is proven, not guessed.</b>
              <span>Each sensitive call is simulated with recording auth, so the network names who must sign.</span>
              <i className="mono">Open Scan →</i>
            </a>
          </div>
          <div className="who-f" data-rv style={{ ['--i' as string]: 4 }}>
            <p>Monitoring services (e.g. OpenZeppelin Monitor / Defender, Forta) alert on upgrades and admin changes; Pinlock refuses on-chain, in the same transaction.</p>
            <a className="mono" href="/docs/#step-9">What Pinlock does and doesn&apos;t do →</a>
          </div>
        </div>
      </section>

      <div className="hm-find">
        {SHOW_FINDINGS && (idx?.assets.length ?? 0) > 0 && (
          <section className="wrap" style={{ padding: '40px 28px 160px' }}>
            <span className="mono k">● FINDINGS FROM MAINNET</span>
            <p style={{ maxWidth: '46em' }}>Proven by simulation with recording auth (nothing signed or sent). Each card shows the ledger it was read at; <b>Re-check live</b> re-runs the scan in your browser against public RPC. These are trust models, often by design and sometimes publicly disclosed; they are not bug reports.</p>
            <IssuerNotes />
            <div className="cards">
              {idx?.assets.map((a) => (
                <div className="card" key={a.code}>
                  <h3>{a.code}</h3>
                  <p>snapshot recorded by ledger {a.ledger}{a.sac?.admin && <> · SAC admin <Addr a={a.sac.admin} net="mainnet" /></>}</p>
                  <ul>
                    {headline(a.table).map((x, i) => (
                      <li key={i}><b>{x.power}</b>: needs {x.signers.map((s) => <Addr key={s} a={s} net="mainnet" />)} {oneKey(x) ? (x.keys.includes(' or ') ? '1 on-chain key (more than one way)' : '1 on-chain key') : x.keys}</li>
                    ))}
                  </ul>
                  <p><a href={`/scan/?q=${a.code}`}>Full table</a> · <a href={`/scan/?q=${a.code}&live=1`}>Re-check live</a></p>
                  <IssuerNotes code={a.code} general={false} />
                </div>
              ))}
            </div>
          </section>
        )}
      </div>

      <PageFooter />
      <InnerScript />
    </div>
  );
}
