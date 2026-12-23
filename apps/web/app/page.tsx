import './home.css';
import type { PowerRow } from '@pinlock/core/browser';
import { readData } from '../lib/files';
import { SHOW_FINDINGS, TESTNET_DEEP_VAULT } from '../lib/flags';
import { isPublished } from '../lib/published';
import { Addr } from '../components/Addr';
import { IssuerNotes } from '../components/IssuerNotes';
import { HomeScript } from '../components/home/HomeScript';
import { fromClaim, siteClaims } from '../lib/claims';

// Home page, ported 1:1 from the approved design (outreach/private/design/pinlock-home-design.html).
// Every number is read from a docs/CLAIMS.md row (the build fails if the row stops saying it).

type Index = { assets: { code: string; ledger: number; sac?: { address: string; admin: string | null }; table: PowerRow[] }[] };

const oneKey = (x: PowerRow) => (x.minKeys === undefined ? x.keys === '1 key' : x.minKeys === 1);
function headline(rows: PowerRow[]) {
  return rows
    .filter((x) => x.status === 'proven' && !x.power.startsWith('SAC:'))
    .filter((x) => oneKey(x) || /upgrade|mint|grant_role|blocklist/.test(x.fn))
    .slice(0, 6);
}

// "+3.0%" -> data-to="3.0" data-f="1" data-p="+" data-s="%" (the count-up ends on the exact text)
function counter(v: string) {
  const m = /^([^0-9]*)([0-9]+(?:\.([0-9]+))?)(.*)$/.exec(v);
  return m ? { 'data-to': m[2], 'data-f': String(m[3]?.length ?? 0), 'data-p': m[1] || undefined, 'data-s': m[4] || undefined } : {};
}

const WORDS = ['Changed', 'code', 'waits', 'for', 'your'];

export default function Home() {
  const idx = readData<Index>('index.json');
  const { shown: all, held } = siteClaims(SHOW_FINDINGS);
  const tests = fromClaim(all, 'B6', '481');
  const cost = fromClaim(all, 'B8', '+3.0%');
  const trips = fromClaim(all, 'T17', '7 on-chain refusals').split(' ')[0];
  const claims = String(all.length);
  const scanHref = isPublished('asset A') ? '/scan/?q=asset A' : '/scan/';
  const nums = [
    { v: tests, l: 'Blend v2 tests unchanged and passing in the fork, plus 7 Pinlock tests', href: '/proof/#B6' },
    { v: cost, l: 'CPU instructions on a guarded Blend borrow (pool Wasm +29.7%)', href: '/proof/#B8' },
    { v: trips, l: 'on-chain refusals: failed testnet transactions, archived and re-checkable', href: '/proof/#T17' },
    { v: claims, l: 'claims, each pointing to its evidence', href: '/proof/', note: held ? `${held} more about named issuers held back until published` : undefined },
  ];
  return (
    <>
      <section className="dark" id="top">
        <div className="wrap hero2">
          <div className="htext">
            <span className="mono fade" style={{ color: 'var(--pink)', animationDelay: '.1s' }}>● SOROBAN LIBRARY · LIVE ON STELLAR TESTNET</span>
            <h1 aria-label="Changed code waits for your review.">
              {WORDS.map((w, i) => <span key={w}><span className="w" aria-hidden="true"><span style={{ animationDelay: `${0.15 + i * 0.08}s` }}>{w}</span></span>{' '}</span>)}
              <span className="w" aria-hidden="true"><span style={{ animationDelay: '.55s' }}>review<b style={{ color: 'var(--pink)' }}>.</b></span></span>
            </h1>
            <div className="row fade" style={{ animationDelay: '.95s' }}>
              <a className="btn pink mag" href="/demo/">See the on-chain refusal →</a>
              <a className="btn ghost mag" href={`/pins/?q=${TESTNET_DEEP_VAULT}`}>Dependency tree</a>
            </div>
            <div className="stats fade" style={{ animationDelay: '1.1s' }}>
              <div><b>{trips}</b><span>on-chain refusals</span></div>
              <div><b>{tests}</b><span>Blend tests passing in the fork</span></div>
              <div><b>{claims}</b><span>claims with evidence</span></div>
            </div>
          </div>
          <div className="viz fade" id="viz" style={{ animationDelay: '.4s' }}>
            <canvas id="net" role="img" aria-label="A network of Soroban contracts. A vault pins an oracle and the rate source behind it. When the rate source is upgraded, the vault refuses with #7007 CodeChanged until governance re-pins." />
            <div className="lbl" id="l0"><b>Vault</b><span id="s0">pins all three</span></div>
            <div className="lbl" id="l1"><b>Oracle</b><span id="s1">can&apos;t be upgraded</span></div>
            <div className="lbl" id="l2"><b>Rate source</b><span id="s2">7e30ee1a · pinned</span></div>
            <div className="ctl">
              <div className="res" id="res" role="status" aria-live="polite">✓ deposit accepted · every pin matches</div>
              <div className="tbar"><i id="tbar" /></div>
              <div className="fb">
                <button className="btn cream" id="bUp" type="button">Upgrade the rate source</button>
                <button className="btn ghost" id="bPin" type="button" disabled>Review and re-pin</button>
              </div>
            </div>
          </div>
        </div>
      </section>

      <div className="sheet" id="sheet">
        <section className="wrap" style={{ paddingTop: 120 }}>
          <span className="mono k rv">● HOW IT WORKS</span>
          <h2 className="bigh rv" style={{ marginTop: 18, maxWidth: '11em' }}>Three moves. All <span style={{ whiteSpace: 'nowrap' }}>on-chain.</span></h2>
        </section>
        <section className="scrolly wrap" id="scrolly">
          <div className="sticky">
            <div className="cmp" aria-hidden="true">
              <span className="cl">PINNED CODE HASH</span><span className="ch" id="cp">7e30ee1a</span>
              <span className="ceq" id="ceq">=</span>
              <span className="cl">LIVE CODE HASH</span><span className="ch" id="cl">7e30ee1a</span>
              <div className="cv" id="cv">✓ MATCH · THE CALL RUNS</div>
              <div className="ct"><i id="ct" /></div>
              <span className="cl" id="ctl" style={{ marginTop: 6 }}>notice period</span>
            </div>
            <div className="steps">
              <div className="step on" data-i="0"><span className="mono">STEP 1</span><h3>Pin what you reviewed</h3><p>Your contract stores the code hash of each dependency, or the admin of an asset.</p></div>
              <div className="step" data-i="1"><span className="mono">STEP 2</span><h3>A code change trips it</h3><p>If a pinned contract is upgraded, the next guarded call is refused. No funds move.</p></div>
              <div className="step" data-i="2"><span className="mono">STEP 3</span><h3>Governance re-pins it</h3><p>After review and a notice period, the new code is pinned and calls run again.</p></div>
              <div className="bar"><i id="pbar" /></div>
            </div>
          </div>
        </section>

        <section className="wrap" style={{ padding: '80px 28px 40px' }}>
          <span className="mono k rv">● PROOF, NOT PROMISES</span>
          <div className="nums rv" style={{ marginTop: 24 }}>
            {nums.map((n) => (
              <a key={n.href} className="num" href={n.href}><b {...counter(n.v)}>{n.v}</b><span>{n.l}</span>{n.note && <span>{n.note}</span>}<em>evidence →</em></a>
            ))}
          </div>
        </section>

        <section className="wrap grid2" style={{ padding: '60px 28px' }}>
          <div className="blend rv">
            <span className="mono" style={{ color: 'var(--pink)' }}>● REAL PROTOCOL · BLEND V2 FORK</span>
            <h2>New borrows refused. Liquidations keep running.</h2>
            <div style={{ borderTop: '1px solid var(--line)' }}>
              <div className="br no"><span>New borrow</span><b>REFUSED · #7007</b></div>
              <div className="br"><span>Health check</span><b>RUNS</b></div>
              <div className="br"><span>Liquidation</span><b>RUNS</b></div>
              <div className="br"><span>Auctions</span><b>RUN</b></div>
            </div>
            <p style={{ margin: 0, fontSize: 14, color: 'var(--mute)' }}>The cost: until governance re-pins, liquidations run at the changed oracle&apos;s prices, so a bad oracle can still liquidate healthy positions. Fork only, not deployed. Blend does not use or endorse Pinlock.</p>
          </div>
          <div className="cards">
            <div className="card tilt rv"><span className="mono k" style={{ fontSize: 12 }}>NEW ON SOROBAN</span><h3>Asset contracts have no Wasm to hash</h3><p>So Pinlock pins the asset&apos;s admin, and the admin&apos;s own code.</p></div>
            <div className="card tilt rv"><span className="mono k" style={{ fontSize: 12 }}>NEW ON SOROBAN</span><h3>Deep dependencies</h3><p>If you pin C, a change of C is refused even though B&apos;s own check passes.</p></div>
            <div className="card tilt rv"><span className="mono k" style={{ fontSize: 12 }}>NEW ON SOROBAN</span><h3>Who must sign is proven</h3><p>Scan simulates each sensitive call. Unchecked functions are listed.</p></div>
            <div className="card tilt rv"><span className="mono k" style={{ fontSize: 12 }}>NEW ON SOROBAN</span><h3>Each layer for what it sees</h3><p>On-chain pins refuse code changes. CI catches re-points when it runs.</p></div>
          </div>
        </section>

        <section className="wrap grid2" style={{ padding: SHOW_FINDINGS ? '60px 28px 40px' : '60px 28px 160px' }}>
          <a className="card tilt rv" href="/docs/" style={{ padding: 44 }}><span className="mono k">● WHO IT&apos;S FOR</span><h2 style={{ fontSize: 'clamp(36px,3.6vw,54px)', margin: '16px 0 14px' }}>Protocol teams</h2><p style={{ fontSize: 17 }}>Add the library. Your contract refuses calls when a pinned dependency changes.</p><p style={{ marginTop: 18, fontWeight: 700, color: 'var(--ink)' }}>Integrate →</p></a>
          <a className="card tilt rv" href={scanHref} style={{ padding: 44 }}><span className="mono k">● WHO IT&apos;S FOR</span><h2 style={{ fontSize: 'clamp(36px,3.6vw,54px)', margin: '16px 0 14px' }}>Curators and risk teams</h2><p style={{ fontSize: 17 }}>Run Scan and the Action in a scheduled CI job, so a change fails a job instead of going unnoticed.</p><p style={{ marginTop: 18, fontWeight: 700, color: 'var(--ink)' }}>Scan an asset →</p></a>
        </section>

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

      <section className="end dark" id="end">
        <div style={{ padding: '120px 0 40px', overflow: 'hidden' }} aria-hidden="true">
          <div className="huge" id="huge">{[0, 1, 2, 3].map((i) => <span key={i}>Watch it refuse<b>.</b></span>)}</div>
        </div>
        <div className="wrap" style={{ paddingBottom: 60, position: 'relative' }}>
          <p className="sr-only">Watch it refuse.</p>
          <div className="row rv" style={{ maxWidth: 620 }}>
            <a className="btn pink mag" href="/demo/">Open the testnet demo →</a>
            <a className="btn ghost mag" href="/proof/">Check every claim</a>
          </div>
          <div className="mono" style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, marginTop: 80, paddingTop: 28, borderTop: '1px solid var(--line)', color: 'var(--mute)', fontSize: 12 }}>
            <span>PINLOCK · STELLAR HACKS: FULL ORBIT</span>
          </div>
        </div>
      </section>
      <HomeScript />
    </>
  );
}
