import '../site.css';
import '../inner.css';
import './features.css';
import { readData } from '../../lib/files';
import { PageFooter } from '../../components/PageFooter';
import { InnerScript } from '../../components/InnerScript';
import { ModeSwitch } from '../../components/features/ModeSwitch';

export const metadata = { title: 'Features · Pinlock' };

// Features: the two limits to know and the two options to use. Each is a full-screen section with its own
// picture. Values come from proofs/testnet.json (the warn and registry runs); wording follows docs/CLAIMS.md.

type Step = { step: string; what: string; ledger: string | number; hash?: string; url?: string; note?: string };
type Run = { steps: Step[]; names?: Record<string, string>; delay_seconds?: number; fast_repin?: { tx: string } };
type Rec = { warn?: Run; registry?: Run };

const short = (h: string) => `${h.slice(0, 8)}`;
const num = (x: string | number) => Number(x).toLocaleString('en-US');

const INDEX = [
  { id: 'scope', kind: 'Limit', title: 'New calls only' },
  { id: 'roles', kind: 'Limit', title: 'Roles go unseen' },
  { id: 'warn', kind: 'Option', title: 'Warn mode' },
  { id: 'registry', kind: 'Option', title: 'Pin by name' },
];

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
        <div className="wrap ft-hero-in">
          <div>
            <p className="mono ft-k" data-load>● Features</p>
            <h1 data-load style={{ ['--i' as string]: 1 }}>Two limits.<br /><span>Two options.</span></h1>
          </div>
          <div className="ft-ix">
            {INDEX.map((x, i) => (
              <a key={x.id} href={`#${x.id}`} className={`ft-ix-a ${x.kind === 'Limit' ? 'lim' : 'opt'}`} data-load style={{ ['--i' as string]: i + 2 }}>
                <em className="mono">{x.kind}</em><b>{x.title}</b><span aria-hidden="true">↓</span>
              </a>
            ))}
          </div>
        </div>
      </section>

      <section className="ft-s cream" id="scope" data-sec data-light>
        <div className="wrap ft-row">
          <div className="ft-txt">
            <p className="mono ft-tag lim">Limit</p>
            <h2 data-rv="left">It guards new calls. Not funds already held.</h2>
            <p data-rv style={{ ['--i' as string]: 1 }}>For an asset, Pinlock checks every new call through your contract. A freeze or clawback of funds your contract already holds is out of its reach.</p>
          </div>
          <div className="ft-pic ft-vault" data-rv="pop" style={{ ['--i' as string]: 2 }} aria-hidden="true">
            <div className="ft-in"><span className="mono">deposit() · swap()</span><b>checked against the pins</b></div>
            <div className="ft-box">
              <b>your contract</b>
              <div className="ft-held"><span className="mono">funds already held</span><b>a freeze or clawback still reaches these</b></div>
            </div>
          </div>
        </div>
      </section>

      <section className="ft-s dark" id="roles" data-sec>
        <div className="wrap ft-row rev">
          <div className="ft-txt">
            <p className="mono ft-tag lim">Limit</p>
            <h2 data-rv="left">Roles change without a code change.</h2>
            <p data-rv style={{ ['--i' as string]: 1 }}>Roles stored inside an admin contract can move while its code stays the same, so pins can&apos;t see them. Pinlock Scan shows them. Re-run it to see changes.</p>
            <a className="btn pink" href="/scan/" data-rv style={{ ['--i' as string]: 2 }}>Open Scan</a>
          </div>
          <div className="ft-pic ft-admin" data-rv="pop" style={{ ['--i' as string]: 2 }} aria-hidden="true">
            <b>admin contract</b>
            <div className="ft-r pin"><span className="mono">code</span><span className="mono">pinned · unchanged</span></div>
            {['minter', 'blocklister', 'pauser'].map((r) => (
              <div key={r} className="ft-r role"><span className="mono">{r}</span><span className="mono">can change · pins don&apos;t see it</span></div>
            ))}
          </div>
        </div>
      </section>

      <section className="ft-s cream" id="warn" data-sec data-light>
        <div className="wrap ft-row">
          <div className="ft-txt">
            <p className="mono ft-tag opt">Option</p>
            <h2 data-rv="left">Adopt it in warn mode first.</h2>
            <p data-rv style={{ ['--i' as string]: 1 }}>Per dependency, a change can let the call through with an event instead of refusing it. Try the switch.</p>
            {warnOk && mm && (
              <a className="ft-rec mono" href={warnOk.url} target="_blank" rel="noreferrer" data-rv style={{ ['--i' as string]: 2 }}>
                Proven on-chain: a deposit went through at ledger {num(warnOk.ledger)} with one mismatch, code {short(mm.expected.Code)} → {short(mm.observed.Code)} ↗
              </a>
            )}
          </div>
          <div className="ft-pic" data-rv="pop" style={{ ['--i' as string]: 2 }}>
            <ModeSwitch event="PinlockMismatch" />
          </div>
        </div>
      </section>

      <section className="ft-s dark" id="registry" data-sec>
        <div className="wrap ft-row rev">
          <div className="ft-txt">
            <p className="mono ft-tag opt">Option</p>
            <h2 data-rv="left">Pin by name and version.</h2>
            <p data-rv style={{ ['--i' as string]: 1 }}><code>pin_named</code> pins the hash a Stellar Registry publishes for a version, and the registry too. <code>repin_named</code> moves to the next version.</p>
            <p className="ft-note" data-rv style={{ ['--i' as string]: 2 }}>The fast re-pin is proven on testnet against our own instance of the unmodified Stellar Registry v0.9.0 contract.</p>
          </div>
          <div className="ft-pic ft-reg" data-rv="pop" style={{ ['--i' as string]: 2 }} aria-hidden="true">
            {name && <div className="ft-ver mono"><b>{name}</b><span>1.0.0</span><i>→</i><span className="new">1.1.0</span></div>}
            <div className="ft-lane fast"><span className="mono">managed registry</span><b>re-pinned at once</b>{fast && <small className="mono">ledger {num(fast.ledger)}</small>}</div>
            <div className="ft-lane slow"><span className="mono">no manager</span><b>queued, waits out the delay</b>{slow && <small className="mono">ledger {num(slow.ledger)}</small>}</div>
          </div>
        </div>
      </section>

      <PageFooter />
      <InnerScript />
    </div>
  );
}
