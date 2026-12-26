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
import { fromClaim, readRepo, siteClaims } from '../lib/claims';

// Home page (the X-ray design): the hero scans one contract and shows what it runs on (the real testnet vault),
// then what Pinlock adds to a contract, the evidence, and the three calls.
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
type Steps = { persistent_deep?: { date: string; steps: { step: string; what: string; ledger: number; expected: { outcome: string; error?: { code: number; name: string } }; note?: string }[] } };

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

/** The X-ray diagram: vault on the left, its direct dependencies in a column, the indirect one beside its parent. */
function Diagram({ t, plain }: { t: NonNullable<ReturnType<typeof tree>>; plain?: boolean }) {
  const W = 300, H = 96, VX = 30, VY = 162, CX = 450, RX = 860;
  const ys = t.direct.length === 1 ? [VY] : [60, 264];
  const mid = (y: number) => y + H / 2;
  return (
    <svg className="xd" viewBox="0 0 1190 420" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
      {!plain && <>
        {t.direct.map((_, i) => <path key={i} d={`M${VX + W} ${mid(VY)} C${VX + W + 60} ${mid(VY)} ${CX - 60} ${mid(ys[i])} ${CX} ${mid(ys[i])}`} />)}
        {t.deep && <path d={`M${CX + W} ${mid(ys[ys.length - 1])} L${RX} ${mid(ys[ys.length - 1])}`} />}
        {t.direct.map((x, i) => (
          <g key={x.addr} transform={`translate(${CX} ${ys[i]})`}>
            <rect width={W} height={H} rx="18" />
            <text className="n" x="22" y="36">{x.name}</text>
            <text className="a" x="22" y="58">{x.addr} · {x.via}</text>
            <text className="h" x="22" y="80">{x.pin}</text>
          </g>
        ))}
        {t.deep && (
          <g transform={`translate(${RX} ${ys[ys.length - 1]})`}>
            <rect width={W} height={H} rx="18" />
            <text className="n" x="22" y="36">{t.deep.name}</text>
            <text className="a" x="22" y="58">{t.deep.addr} · indirect</text>
            <text className="h" x="22" y="80">{t.deep.pin}</text>
          </g>
        )}
      </>}
      <g className="v" transform={`translate(${VX} ${VY})`}>
        <rect width={W} height={H} rx="20" />
        <text className="n" x="24" y="44">{t.vault.name}</text>
        <text className="a" x="24" y="70">{plain ? 'the contract users call' : `${t.vault.addr} · pins ${t.vault.n} of ${t.vault.of}`}</text>
      </g>
    </svg>
  );
}

export default function Home() {
  const idx = readData<Index>('index.json');
  const { shown: all } = siteClaims(SHOW_FINDINGS);
  const tests = fromClaim(all, 'B6', '481');
  const extra = fromClaim(all, 'B6', '7 new Pinlock tests').split(' ')[0];
  const cost = fromClaim(all, 'B8', '+3.0%');
  const pct = fromClaim(all, 'M2', '(80%)').replace(/[()]/g, '');
  const depth = fromClaim(all, 'M2', 'up to 4 levels').replace('up to ', '');
  const nSteps = (readRepo('docs/INTEGRATE.md').match(/^## \d+\./gm) ?? []).length;
  const t = tree(testnetLabels());
  const deepRun = readData<Steps>('testnet.json')?.persistent_deep;
  const refused = deepRun?.steps.find((s) => s.step !== 'setup' && s.expected.outcome !== 'success');
  const moved = refused?.note?.match(/user PLD (\d+) -> (\d+)/);
  return (
    <div className="homepage">
      <section className="xh" id="top">
        <div className="wrap xh-top">
          <p className="mono xh-k" data-load>● Soroban library · running on testnet</p>
          <h1 data-load style={{ ['--i' as string]: 1 }}>You see one contract. <span>It runs on many.</span></h1>
        </div>
        {t && (
          <div className="xh-band" data-load style={{ ['--i' as string]: 2 }}>
            <div className="xh-plain"><Diagram t={t} plain /></div>
            <div className="xh-xray"><Diagram t={t} /></div>
            <span className="xh-beam" aria-hidden="true" />
            <p className="sr-only">{t.vault.name} pins {t.vault.of} contracts: {t.direct.map((x) => `${x.name} (${x.pin})`).join(', ')}{t.deep ? `, and ${t.deep.name} behind it (${t.deep.pin}), which it never calls directly` : ''}.</p>
          </div>
        )}
        <div className="wrap xh-low">
          <div data-load style={{ ['--i' as string]: 3 }}>
            <p className="xh-lead">Pinlock pins the code of the contracts on the path, and refuses the call when one changes, until governance reviews it.</p>
            <div className="xh-cta"><a className="btn pink" href="/demo/">See it refuse on testnet →</a><a className="btn ghost" href="/docs/">Integrate</a></div>
          </div>
          <div className="xh-stat" data-load style={{ ['--i' as string]: 4 }}>
            <b>{pct}</b><span>of pinnable dependencies are indirect, up to {depth} deep</span>
            <small className="mono">3 major Stellar DeFi protocols · mainnet · Dec 20, 2026</small>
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

      <section className="xs dark" data-sec>
        <div className="wrap">
          <h2 data-rv="left">The evidence.</h2>
          <div className="ev">
            {refused && (
              <a className="ev-l" href="/demo/" data-rv style={{ ['--i' as string]: 1, ['--rot' as string]: '-1.2deg' }}>
                <span className="ev-t mono">Testnet · vault-demo · {deepRun ? new Date(deepRun.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : ''}</span>
                <b>#{refused.expected.error?.code}</b>
                <p>The oracle didn&apos;t change; its rate source did. The deposit failed on-chain.</p>
                <dl className="mono"><dt>ledger</dt><dd>{refused.ledger.toLocaleString('en-US')}</dd>{moved && <><dt>PLD</dt><dd>{moved[1]} → {moved[2]}, nothing moved</dd></>}<dt>still refusing</dt><dd>npm run verify:live</dd></dl>
              </a>
            )}
            <a className="ev-l" href="/proof/#B6" data-rv style={{ ['--i' as string]: 2, ['--rot' as string]: '1deg' }}>
              <span className="ev-t mono">Blend v2 fork · not deployed</span>
              <b>{tests}</b>
              <p>Blend&apos;s own tests, unchanged and passing with Pinlock in. New borrows refused, liquidations kept.</p>
              <dl className="mono"><dt>Pinlock tests</dt><dd>+{extra}</dd><dt>guarded borrow</dt><dd>{cost} CPU</dd><dt>note</dt><dd>Blend does not use or endorse Pinlock</dd></dl>
            </a>
          </div>
        </div>
      </section>

      <section className="xs cream" data-sec data-light>
        <div className="wrap add">
          <div>
            <h2 data-rv="left">Three calls. Nothing to deploy.</h2>
            <p className="add-p" data-rv style={{ ['--i' as string]: 1 }}>Pinlock runs inside your contract, against its own storage.</p>
            <a className="btn ink" href="/docs/" data-rv style={{ ['--i' as string]: 2 }}>Integrate in {nSteps} steps →</a>
          </div>
          <pre className="add-code" data-rv style={{ ['--i' as string]: 1 }}><b>pinlock::init</b>(&amp;env, governance, delay)?;{'\n'}<b>pinlock::pin</b>(&amp;env, &amp;oracle)?;{'\n'}<em>{'// right before the call:'}</em>{'\n'}<b>pinlock::require_pinned</b>(&amp;env);</pre>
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
