import '../site.css';
import '../inner.css';
import './features.css';
import { readData } from '../../lib/files';
import { PageFooter } from '../../components/PageFooter';
import { InnerScript } from '../../components/InnerScript';
import { ModeSwitch } from '../../components/features/ModeSwitch';
import { RegistrySim } from '../../components/features/RegistrySim';

export const metadata = { title: 'Features · Pinlock' };

// Features: the hero shows what pins see and what is out of their reach (the two limits); the cream section
// holds the two ways to adopt it (warn mode, registry pins), each one you can try. Values come from proofs/testnet.json (the warn and registry runs); wording follows docs/CLAIMS.md.

type Step = { step: string; what: string; ledger: string | number; hash?: string; url?: string; note?: string };
type Run = { steps: Step[]; names?: Record<string, string>; delay_seconds?: number; fast_repin?: { tx: string } };
type Rec = { warn?: Run; registry?: Run };

const short = (h: string) => `${h.slice(0, 8)}`;
const num = (x: string | number) => Number(x).toLocaleString('en-US');

export default function Features() {
  const rec = readData<Rec>('testnet.json');
  const warnOk = rec?.warn?.steps.find((s) => /ACCEPTED in warn mode/.test(s.what));
  const mm = (warnOk as (Step & { expected?: { mismatches?: { expected: { Code: string }; observed: { Code: string } }[] } }) | undefined)?.expected?.mismatches?.[0];
  const reg = rec?.registry;
  const name = reg?.steps.find((s) => /^publish .* 1\.0\.0 on our registry/.test(s.what))?.what.match(/publish (\S+) 1\.0\.0/)?.[1];
  const fast = reg?.steps.find((s) => /accepted AT ONCE/.test(s.what));
  const slow = reg?.steps.find((s) => /NOT fast/.test(s.what));
  return (
    <div className="featpage">
      <section className="ft-hero">
        <div className="wrap">
          <p className="mono ft-k" data-load>● Features</p>
          <h1 data-load style={{ ['--i' as string]: 1 }}>What pins see. <span>What they don&apos;t.</span></h1>
          <div className="ft-sight">
            <div className="ft-in" data-load style={{ ['--i' as string]: 2 }}>
              <span className="ft-ring" aria-hidden="true" />
              <p className="mono ft-zl">pins see</p>
              <ul>
                <li data-load style={{ ['--i' as string]: 3 }}>the code of each pinned dependency, direct or deep</li>
                <li data-load style={{ ['--i' as string]: 4 }}>an asset&apos;s admin and its admin&apos;s code</li>
                <li data-load style={{ ['--i' as string]: 5 }}>new calls that check them: deposits, swaps</li>
              </ul>
            </div>
            <div className="ft-edge" aria-hidden="true" data-load style={{ ['--i' as string]: 6 }}><span className="mono">the edge</span></div>
            <div className="ft-out">
              <p className="mono ft-zl" data-load style={{ ['--i' as string]: 6 }}>out of their reach</p>
              <div className="ft-o" data-load style={{ ['--i' as string]: 7 }}>
                <b>Funds already held</b>
                <span>A freeze or clawback of funds your contract already holds.</span>
              </div>
              <div className="ft-o" data-load style={{ ['--i' as string]: 8 }}>
                <b>Roles inside an admin contract</b>
                <span>Minter, blocklister, pauser can move with no code change. Scan shows them; re-run it to see changes.</span>
                <a className="mono" href="/scan/">Open Scan →</a>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="ft-s cream" data-sec data-light>
        <div className="wrap">
          <h2 data-rv="left">Two ways to adopt it.</h2>
          <div className="ft-two">
            <div className="ft-p" id="warn" data-rv style={{ ['--i' as string]: 1 }}>
              <div className="ft-ph"><b>Warn mode</b><span>Let a changed dependency through with an event, while you watch.</span></div>
              <ModeSwitch event="PinlockMismatch" />
              {warnOk && mm && (
                <a className="ft-rec mono" href={warnOk.url} target="_blank" rel="noreferrer">
                  On-chain: a deposit went through at ledger {num(warnOk.ledger)} with one mismatch, {short(mm.expected.Code)} → {short(mm.observed.Code)} ↗
                </a>
              )}
            </div>
            <div className="ft-p" id="registry" data-rv style={{ ['--i' as string]: 2 }}>
              <div className="ft-ph"><b>Pin by name</b><span><code>pin_named</code> pins the hash a Stellar Registry publishes for a version, and the registry too.</span></div>
              {name && <RegistrySim name={name} from="1.0.0" to="1.1.0" fast={fast ? num(fast.ledger) : undefined} slow={slow ? num(slow.ledger) : undefined} />}
              <p className="ft-rec mono">The fast re-pin is proven on testnet against our own instance of the unmodified Stellar Registry v0.9.0 contract.</p>
            </div>
          </div>
        </div>
      </section>

      <PageFooter />
      <InnerScript />
    </div>
  );
}
