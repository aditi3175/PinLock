import './site.css';
import './home.css';
import type { PowerRow } from '@pinlock/core/browser';
import { readData } from '../lib/files';
import { SHOW_FINDINGS, TESTNET_DEEP_VAULT } from '../lib/flags';
import { isPublished } from '../lib/published';
import { Addr } from '../components/Addr';
import { IssuerNotes } from '../components/IssuerNotes';
import { HeroLock } from '../components/home/HeroLock';
import { InnerScript } from '../components/InnerScript';
import { fromClaim, readRepo, siteClaims } from '../lib/claims';

// Home page: hero (headline + the pin/refuse/re-pin device), the Blend fork, where to start, end marquee.
// Every number is read from a docs/CLAIMS.md row (the build fails if the row stops saying it).

type Index = { assets: { code: string; ledger: number; sac?: { address: string; admin: string | null }; table: PowerRow[] }[] };

const oneKey = (x: PowerRow) => (x.minKeys === undefined ? x.keys === '1 key' : x.minKeys === 1);
function headline(rows: PowerRow[]) {
  return rows
    .filter((x) => x.status === 'proven' && !x.power.startsWith('SAC:'))
    .filter((x) => oneKey(x) || /upgrade|mint|grant_role|blocklist/.test(x.fn))
    .slice(0, 6);
}

const WORDS = ['Changed', 'code', 'waits', 'for', 'your', 'review.'];

export default function Home() {
  const idx = readData<Index>('index.json');
  const { shown: all } = siteClaims(SHOW_FINDINGS);
  const tests = fromClaim(all, 'B6', '481');
  const cost = fromClaim(all, 'B8', '+3.0%');
  const trips = fromClaim(all, 'T17', '7 on-chain refusals').split(' ')[0];
  const nSteps = (readRepo('docs/INTEGRATE.md').match(/^## \d+\./gm) ?? []).length;
  const scanHref = isPublished('asset A') ? '/scan/?q=asset A' : '/scan/';
  const groups = [
    { who: 'You build a protocol', go: [
      { name: 'Demo', href: '/demo/', line: 'A real deposit, refused on-chain.', meta: `${trips} on-chain refusals, archived` },
      { name: 'Docs', href: '/docs/', line: 'Add Pinlock to your contract.', meta: `${nSteps} steps` },
      { name: 'Pins', href: `/pins/?q=${TESTNET_DEEP_VAULT}`, line: 'The pins a contract should set.', meta: 'and what they can’t see' },
    ] },
    { who: 'You assess risk', go: [
      { name: 'Scan', href: scanHref, line: 'Who can change an asset.', meta: 'proven by simulation, nothing signed' },
      { name: 'Proof', href: '/proof/', line: 'Every claim, with its evidence.', meta: `${all.length} claims` },
    ] },
  ];
  let row = 0;
  return (
    <div className="homepage">
      <section className="hm-hero" id="top">
        <div className="wrap">
          <p className="mono hm-k" data-load>● Soroban library · running on testnet</p>
          <h1 className="hm-h" aria-label="Changed code waits for your review.">
            {WORDS.map((w, i) => <span key={w} className="hm-w" aria-hidden="true" data-load style={{ ['--i' as string]: i + 1 }}>{w === 'review.' ? <>review<b>.</b></> : w}</span>)}
          </h1>
          <div className="hm-low">
            <div className="hm-l">
              <p className="hm-lead" data-load style={{ ['--i' as string]: 7 }}>Your contract pins the code of the contracts it calls. When that code changes, the call is refused until governance reviews it.</p>
              <div className="hm-cta" data-load style={{ ['--i' as string]: 8 }}>
                <a className="btn pink" href="/demo/">See it refuse on testnet →</a>
                <a className="btn ghost" href="/docs/">Integrate</a>
              </div>
            </div>
            <HeroLock />
          </div>
        </div>
      </section>

      <section className="hm-sec cream" data-sec data-light>
        <div className="wrap hm-blend">
          <div>
            <p className="mono hm-k2" data-rv="left">Tested on a real protocol · Blend v2 fork</p>
            <h2 data-rv="left">New borrows refused. Liquidations keep running.</h2>
            <div className="hm-rows">
              {[['New borrow', 'refused · #7007', 'no'], ['Health check', 'runs', ''], ['Liquidation', 'runs', ''], ['Auctions', 'run', '']].map(([a, b, c], i) => (
                <div key={a} className={`hm-r ${c}`} data-rv="left" style={{ ['--i' as string]: i + 1 }}><span>{a}</span><b className="mono">{b}</b></div>
              ))}
            </div>
            <p className="hm-note" data-rv style={{ ['--i' as string]: 6 }}>Until governance re-pins, liquidations run at the changed oracle&apos;s prices. Fork only, not deployed. Blend does not use or endorse Pinlock.</p>
          </div>
          <div className="hm-nums">
            <a href="/proof/#B6" className="hm-n" data-rv="pop" style={{ ['--i' as string]: 2 }}><b>{tests}</b><span>Blend tests unchanged and passing in the fork, plus 7 Pinlock tests</span></a>
            <a href="/proof/#B8" className="hm-n" data-rv="pop" style={{ ['--i' as string]: 3 }}><b>{cost}</b><span>CPU instructions on a guarded borrow</span></a>
          </div>
        </div>
      </section>

      <section className="hm-sec dark hm-go" data-sec>
        <div className="wrap">
          <h2 data-rv="left">Where to start</h2>
          {groups.map((g) => (
            <div key={g.who} className="hm-g">
              <p className="mono hm-who" data-rv="left">{g.who}</p>
              {g.go.map((x) => (
                <a key={x.name} href={x.href} className="hm-go-a" data-rv="left" style={{ ['--i' as string]: row++ }}>
                  <b className="hm-gn">{x.name}</b>
                  <span className="hm-gl">{x.line}<small className="mono">{x.meta}</small></span>
                  <i aria-hidden="true">→</i>
                </a>
              ))}
            </div>
          ))}
          <a className="hm-lim" href="/features/#what-it-does" data-rv>What Pinlock does and doesn&apos;t do →</a>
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

      <section className="hm-end" id="end">
        <a href="/demo/" className="hm-mq" aria-label="Watch it refuse: open the demo">
          <span className="huge" aria-hidden="true">{[0, 1, 2, 3].map((i) => <span key={i}>Watch it refuse<b>.</b></span>)}</span>
        </a>
        <div className="wrap hm-foot mono"><span>PINLOCK · STELLAR HACKS: FULL ORBIT</span></div>
      </section>
      <InnerScript />
    </div>
  );
}
