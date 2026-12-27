'use client';
import { useEffect, useRef, useState } from 'react';
import { Stage, type Frame } from './Stage';
import { horizonFor } from '../../lib/explorer';

/** The replay as a pinned scroll story: the section sticks under the nav, and scrolling moves one
 *  transaction ahead at a time. Only the current step's text shows; the stage plays that step.
 *  Phones (≤900px): not pinned, all steps listed, the stage shows the refusal. */
/** Chapter of a step: before the refused transaction, the refusal itself, or what follows it. */
const phase = (n: number, refusedAt: number) => (n < refusedAt ? 'Before' : n === refusedAt ? 'The refusal' : 'What happens next');

export function DemoStory({ ready, frames, head, delay, refusedAt }: { ready: Frame; frames: Frame[]; head: string; delay: string; refusedAt: number }) {
  const [step, setStep] = useState(0);
  const sec = useRef<HTMLElement>(null);
  const N = frames.length;

  useEffect(() => {
    const narrow = matchMedia('(max-width: 900px)');
    const NAV = 76;
    const on = () => {
      const el = sec.current;
      if (!el) return;
      if (narrow.matches) { setStep(refusedAt); return; }
      const r = el.getBoundingClientRect();
      if (r.top > innerHeight * 0.35) { setStep(0); return; }
      const total = Math.max(1, r.height - (innerHeight - NAV));
      const p = Math.min(0.9999, Math.max(0, (NAV - r.top) / total));
      setStep(1 + Math.floor(p * N));
    };
    on();
    addEventListener('scroll', on, { passive: true });
    addEventListener('resize', on);
    narrow.addEventListener('change', on);
    return () => { removeEventListener('scroll', on); removeEventListener('resize', on); narrow.removeEventListener('change', on); };
  }, [N, refusedAt]);

  const cur = Math.max(1, step);
  const f = step === 0 ? ready : frames[step - 1];
  return (
    <section ref={sec} id="story" className="storysec" data-light style={{ ['--n' as string]: N }}>
      <div className="pinbox" data-sec>
        <div className="wrap">
          <div className="sthead">
            <h2 data-rv="left">{N} transactions, one vault</h2>
            <div className="progress-k" data-rv style={{ ['--i' as string]: 1 }}>
              <span className="mono">{phase(cur, refusedAt)} · step {cur} of {N}</span>
              <span className="prog" aria-hidden="true">{frames.map((x) => <i key={x.n} className={`${x.n < cur ? 'done' : x.n === cur ? 'now' : ''}${x.n === refusedAt || x.n === refusedAt + 1 ? ' gap' : ''}`} />)}</span>
            </div>
          </div>
          <div className="dgrid">
            <div data-rv="pop" style={{ ['--i' as string]: 2 }}><Stage f={f} head={head} delay={delay} /></div>
            <div className="chaps" data-rv style={{ ['--i' as string]: 3 }}>
              {frames.map((x) => (
                <div key={x.n} className={`chap${x.n === cur ? ' cur' : x.n < cur ? ' past' : ''}${x.kind === 'bad' ? ' badc' : ''}`} aria-hidden={x.n === cur ? undefined : true}>
                  <p className={`mono ck t-${x.tone}`}>{phase(x.n, refusedAt)} · ledger {x.ledger}</p>
                  <h3>{x.title}</h3>
                  <p className="cx">{x.text}</p>
                  {x.url && <a className="mono" href={x.url} target="_blank" rel="noreferrer" tabIndex={x.n === cur ? undefined : -1}>{x.kind === 'bad' ? 'Failed transaction' : 'Transaction'} on stellar.expert ↗</a>}
                  {horizonFor(x.url) && <a className="mono hz" href={horizonFor(x.url)!} target="_blank" rel="noreferrer" tabIndex={x.n === cur ? undefined : -1}>Horizon ↗</a>}
                </div>
              ))}
            </div>
          </div>
          <p className="hint" data-rv style={{ ['--i' as string]: 4 }}>Keep scrolling: each scroll moves one transaction ahead.</p>
        </div>
      </div>
    </section>
  );
}
