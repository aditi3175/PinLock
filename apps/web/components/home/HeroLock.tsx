'use client';
// Home hero: the whole idea in one device. A vault pins an oracle and the rate source behind it.
// "Upgrade the rate source" swaps its code (7e30ee1a → f262da54, the testnet hashes) and the vault's next
// deposit is refused with #7007; "Review and re-pin" runs the notice period and deposits resume.
// It plays itself until someone presses a button. Reduced motion: no autoplay, instant steps.
import { useEffect, useRef, useState } from 'react';

type Phase = 'ok' | 'upgrading' | 'refused' | 'queued' | 'repinned';
const OLD = '7e30ee1a', NEW = 'f262da54';
const HEX = '0123456789abcdef';

export function HeroLock() {
  const [ph, setPh] = useState<Phase>('ok');
  const [hash, setHash] = useState(OLD);
  const [pinned, setPinned] = useState(OLD);
  const run = useRef(0);
  const auto = useRef(true);
  const rm = useRef(false);

  const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, rm.current ? 0 : ms));

  async function upgrade(id: number) {
    setPh('upgrading');
    const end = performance.now() + (rm.current ? 0 : 900);
    while (performance.now() < end) {
      if (id !== run.current) return;
      setHash(Array.from({ length: 8 }, () => HEX[Math.floor(Math.random() * 16)]).join(''));
      await wait(55);
    }
    setHash(NEW);
    await wait(500);
    if (id === run.current) setPh('refused');
  }
  async function repin(id: number) {
    setPh('queued');
    await wait(2000);
    if (id !== run.current) return;
    setPinned(NEW); setPh('repinned');
  }
  function reset() { setPh('ok'); setHash(OLD); setPinned(OLD); }

  useEffect(() => {
    rm.current = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (rm.current) return;
    let alive = true;
    (async () => {
      await wait(2400);
      while (alive && auto.current) {
        const id = ++run.current;
        reset(); await wait(1600); if (!auto.current || id !== run.current) break;
        await upgrade(id); await wait(2600); if (!auto.current || id !== run.current) break;
        await repin(id); await wait(2600);
      }
    })();
    return () => { alive = false; run.current++; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const onUp = () => { auto.current = false; const id = ++run.current; reset(); upgrade(id); };
  const onPin = () => { auto.current = false; repin(++run.current); };

  const step = ph === 'ok' ? 0 : ph === 'upgrading' || ph === 'refused' ? 1 : 2;
  const srcTone = ph === 'ok' || ph === 'repinned' ? (ph === 'repinned' ? 'good' : '') : ph === 'upgrading' ? 'amber' : ph === 'queued' ? 'amber' : 'red';
  const vaultTone = ph === 'refused' ? 'red' : ph === 'queued' ? 'amber' : ph === 'repinned' ? 'good' : '';
  const status = {
    ok: '✓ deposit accepted · every pin matches',
    upgrading: '… the rate source is upgraded',
    refused: '✕ deposit refused on-chain · no funds moved',
    queued: '… governance queues the re-pin · notice period running',
    repinned: '✓ reviewed and re-pinned · deposits run again',
  }[ph];

  return (
    <div className={`hl ph-${ph}`} data-load style={{ ['--i' as string]: 7 }}>
      <ol className="hl-steps" aria-label="What Pinlock does">
        {['Pin what you reviewed', 'A change is refused', 'Re-pin after notice'].map((t, i) => (
          <li key={t} className={i === step ? 'now' : i < step ? 'done' : ''}><b>{i + 1}</b>{t}</li>
        ))}
      </ol>
      <div className="hl-row" aria-hidden="true">
        <Node name="Vault" sub={ph === 'refused' ? '#7007 CodeChanged' : ph === 'queued' ? 're-pin queued' : 'pins all three'} tone={vaultTone} lock={ph === 'refused' ? 'shut' : 'open'} stamp={ph === 'refused'} />
        <span className={`hl-ln${ph === 'ok' || ph === 'repinned' ? ' flow' : ''}${ph === 'refused' ? ' back' : ''}`}><i /></span>
        <Node name="Oracle" sub={ph === 'refused' || ph === 'upgrading' ? 'reads a changed source' : 'can’t be upgraded'} tone={ph === 'refused' ? 'amber' : ''} icon="clock" />
        <span className={`hl-ln${ph === 'ok' || ph === 'repinned' ? ' flow' : ''}${ph === 'refused' ? ' back' : ''}`}><i /></span>
        <Node name="Rate source" sub={<><span className="mono">{hash}</span>{ph === 'upgrading' || ph === 'refused' || ph === 'queued' ? <> · pinned {pinned}</> : ' · pinned'}</>} tone={srcTone} icon="bars" />
      </div>
      <div className="hl-ctl">
        <p className={`hl-st ${ph === 'refused' ? 'bad' : ph === 'ok' || ph === 'repinned' ? 'good' : 'wait'}`} role="status" aria-live="polite">{status}</p>
        <span className={`hl-bar${ph === 'queued' ? ' run' : ''}`} aria-hidden="true"><i /></span>
        <div className="hl-b">
          <button type="button" className="btn cream" onClick={onUp} disabled={ph === 'upgrading' || ph === 'refused' || ph === 'queued'}>Upgrade the rate source</button>
          <button type="button" className="btn ghost" onClick={onPin} disabled={ph !== 'refused'}>Review and re-pin</button>
        </div>
      </div>
    </div>
  );
}

function Node({ name, sub, tone, lock, icon, stamp }: { name: string; sub: React.ReactNode; tone: string; lock?: 'open' | 'shut'; icon?: 'clock' | 'bars'; stamp?: boolean }) {
  return (
    <div className={`hl-n ${tone}`}>
      {stamp !== undefined && <span className={`hl-stamp${stamp ? ' on' : ''}`}>#7007</span>}
      <svg viewBox="0 0 32 32" className="hl-i" aria-hidden="true">
        {lock && <><rect x="8" y="14" width="16" height="12" rx="2.5" /><path className={`sh ${lock}`} d="M11 14v-3.5a5 5 0 0 1 10 0V14" /></>}
        {icon === 'clock' && <><circle cx="16" cy="16" r="9" /><path d="M16 11v5l3.5 2.5" /></>}
        {icon === 'bars' && <><path d="M9 24v-6M14 24V12M19 24v-9M24 24V8" /></>}
      </svg>
      <b>{name}</b>
      <span>{sub}</span>
    </div>
  );
}
