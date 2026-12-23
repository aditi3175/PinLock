'use client';
// Home hero: the interlock control panel. vault -> oracle -> source drawn as a circuit.
// Loop (about 8 s): 0 locked, calls run · 1 source upgraded (hash changes) · 2 tripped, #7007 refused ·
// 3 re-pin waits out the delay · 4 locked again on the reviewed code.
// Two switches let the visitor do it by hand (that pauses the loop). Pausable; under
// prefers-reduced-motion it holds the final frame. #hero-phase=N freezes a frame (screenshots).
// Hashes are the testnet deep-dependency vault's real source Wasm (v1 -> v2, proofs/testnet.json persistent_deep.wasm).
import { useEffect, useRef, useState } from 'react';

const V1 = '7e30ee1a', V2 = 'f262da54';
const STEPS = [
  { ms: 2000, label: 'Calls flow: vault → oracle → source, every pin matches' },
  { ms: 1400, label: 'The source is upgraded: its code hash changes' },
  { ms: 2200, label: 'The vault refuses: #7007 CodeChanged, no funds move' },
  { ms: 1300, label: 'Governance re-pins after the delay' },
  { ms: 1500, label: 'Reviewed: calls flow again' },
];
const STATE = ['all locked · calls running', 'code changed', 'tripped · calls stopped', 're-pin waiting on the delay', 'all locked · calls running'];
const MSG = [
  'Every dependency matches its pin. Deposits run.',
  'The rate source was upgraded: its code hash changed.',
  'Deposit refused: #7007 CodeChanged. No funds moved.',
  'Governance re-pins after the delay. Withdrawals stay open.',
  'Reviewed: calls flow again.',
];

function Wire({ bad, live }: { bad: boolean; live: boolean }) {
  return <div className={`cp-wire${bad ? ' bad' : ''}`} aria-hidden="true">{live && <><i /><i /></>}</div>;
}

export function ControlPanel() {
  const [phase, setPhase] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [still, setStill] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const m = /hero-phase=(\d)/.exec(location.hash);
    if (m) { setPhase(Math.min(4, Number(m[1]))); setPlaying(false); setStill(true); return; }
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const apply = () => { if (mq.matches) { setPlaying(false); setPhase(4); } };
    apply(); mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, []);

  useEffect(() => {
    if (!playing) return;
    timer.current = setTimeout(() => setPhase((p) => (p + 1) % STEPS.length), STEPS[phase].ms);
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [phase, playing]);

  const upgraded = phase >= 1, tripped = phase === 2, waiting = phase === 3, repinned = phase >= 3;
  const running = phase === 0 || phase === 4;
  const srcBad = phase === 1 || phase === 2;
  const tone = tripped || phase === 1 ? 'bad' : waiting ? 'warn' : 'ok';
  const lamp = (bad: boolean, warn = false) => <span className={`lamp ${bad ? 'bad' : warn ? 'warn' : 'ok'}`} aria-hidden="true" />;
  const byHand = (p: number) => { setPlaying(false); setPhase(p); };

  return (
    <figure className="cp" aria-labelledby="cp-cap" data-phase={phase} data-still={still || undefined}>
      <div className="cp-head">
        <span>Circuit 1 · deposit</span>
        <span className={`cp-state ${tone}`} aria-live="polite">{lamp(tone === 'bad', tone === 'warn')}{STATE[phase]}</span>
        <button type="button" className="cp-pause" aria-pressed={!playing} onClick={() => setPlaying((v) => !v)}>
          {playing ? '❚❚ pause' : '▶ play'}
        </button>
      </div>

      <div className="cp-circuit">
        <div className={`cp-box${tripped ? ' bad' : ''}`}>
          <div className="cp-box-top"><span className="cp-name">Vault</span>{lamp(tripped, waiting)}</div>
          <div className="cp-role">vault-demo · pins all three</div>
          <div className="cp-hash">{tripped ? '#7007 CodeChanged' : repinned && !waiting ? `${V2} · re-pinned ✓` : `pin ${repinned ? V2 : V1}…`}</div>
        </div>
        <Wire bad={tripped} live={running} />
        <div className="cp-box">
          <div className="cp-box-top"><span className="cp-name">Oracle</span>{lamp(false)}</div>
          <div className="cp-role">relay oracle · can&apos;t be upgraded</div>
          <div className="cp-hash">code unchanged ✓</div>
        </div>
        <Wire bad={srcBad} live={running} />
        <div className={`cp-box${srcBad ? ' bad' : ''}${phase === 1 ? ' flick' : ''}`}>
          <div className="cp-box-top"><span className="cp-name">Source</span>{lamp(srcBad)}</div>
          <div className="cp-role">rate source · upgradeable</div>
          <div className="cp-hash">{!upgraded ? `v1 · pinned ✓ ${V1}` : repinned ? `v2 · re-pinned ✓ ${V2}` : `upgraded → v2 ✗ ${V2}`}</div>
        </div>
      </div>

      <div className="cp-foot">
        <button type="button" className="cp-switch dark" onClick={() => byHand(2)} aria-pressed={tripped}>
          <small>Switch 1</small>Upgrade the rate source
        </button>
        <button type="button" className="cp-switch" onClick={() => { byHand(3); setTimeout(() => setPhase(4), 1300); }}>
          <small>Switch 2</small>Review and re-pin after the delay
        </button>
        <div className={`cp-msg ${tone === 'ok' ? '' : tone}`}>{MSG[phase]}</div>
      </div>

      <ol className="cp-steps" aria-label="How Pinlock works">
        {STEPS.map((s, i) => (
          <li key={i} className={i === phase ? `now${i === 1 || i === 2 ? ' bad' : ''}` : i < phase ? 'done' : ''}><b>{i + 1}</b>{s.label}</li>
        ))}
      </ol>
      <p className="sr-only">A vault calls an oracle, which reads a rate source. The source is upgraded; the vault&apos;s pin on it no longer matches, so the deposit is refused with error 7007.</p>
      <figcaption id="cp-cap" className="small muted cp-caption">Same transaction: the check runs right before the call, so no funds move.</figcaption>
    </figure>
  );
}
