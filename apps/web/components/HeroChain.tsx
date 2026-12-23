'use client';
// Hero: vault -> oracle -> source, the Pinlock story as a loop.
// Phases: 0 calls flow · 1 source upgraded (hash changes) · 2 lock snaps, refused #7007 · 3 re-pin after the delay · 4 unlocked.
// Pausable; under prefers-reduced-motion it holds the final frame. Hashes are the testnet deep-dependency
// vault's real source Wasm (v1 -> v2, proofs/testnet.json persistent_deep.wasm).
import { useEffect, useRef, useState } from 'react';

const STEPS = [
  { at: 0, ms: 1900, label: 'Calls flow: vault → oracle → source, every pin matches' },
  { at: 1, ms: 1300, label: 'The source is upgraded: its code hash changes' },
  { at: 2, ms: 2000, label: 'The vault refuses: #7007 CodeChanged, no funds move' },
  { at: 3, ms: 1300, label: 'Governance re-pins after the delay' },
  { at: 4, ms: 1500, label: 'Reviewed: calls flow again' },
];
const V1 = '7e30ee1a', V2 = 'f262da54';

function Lock({ x, y, open }: { x: number; y: number; open: boolean }) {
  return (
    <g className={`h-lock ${open ? 'open' : 'shut'}`} transform={`translate(${x} ${y})`} aria-hidden="true">
      <path className="h-shackle" d="M5 11 V7 a6 6 0 0 1 12 0 V11" fill="none" strokeWidth="2.4" strokeLinecap="round" />
      <rect x="2" y="10" width="18" height="14" rx="3.5" />
      <circle cx="11" cy="17" r="2" className="h-keyhole" />
    </g>
  );
}

function Chain({ phase, vertical }: { phase: number; vertical: boolean }) {
  const W = 168, H = 96;
  const pos = vertical ? [[66, 24], [66, 196], [66, 368]] : [[8, 74], [204, 74], [400, 74]];
  const cx = (i: number) => pos[i][0] + W / 2, cy = (i: number) => pos[i][1] + H / 2;
  const edge = (i: number) => vertical
    ? { x1: cx(i), y1: pos[i][1] + H + 4, x2: cx(i), y2: pos[i + 1][1] - 4 }
    : { x1: pos[i][0] + W + 4, y1: cy(i), x2: pos[i + 1][0] - 4, y2: cy(i) };
  const upgraded = phase >= 1, refused = phase === 2 || phase === 3, repinned = phase >= 3;
  const srcHash = upgraded ? V2 : V1, pinHash = repinned ? V2 : V1;
  const titles = ['VAULT', 'ORACLE', 'SOURCE'];
  const subs = vertical ? ['pins all 3', 'immutable', 'upgradeable'] : ['pins all three', "can't be upgraded", 'upgradeable'];
  const node = (i: number, name: string, state: 'ok' | 'bad' | 'idle', body: React.ReactNode) => (
    <g className={`h-node ${state}`}>
      <rect x={pos[i][0]} y={pos[i][1]} width={W} height={H} rx="14" />
      <text x={cx(i)} y={pos[i][1] + 30} textAnchor="middle" className="h-name">{name}</text>
      {body}
      {vertical
        ? <><text x={pos[i][0] - 10} y={cy(i) - 4} textAnchor="end" className="h-title">{titles[i]}</text>
            <text x={pos[i][0] - 10} y={cy(i) + 12} textAnchor="end" className="h-sub">{subs[i]}</text></>
        : <><text x={cx(i)} y={pos[i][1] - 14} textAnchor="middle" className="h-title">{titles[i]}</text>
            <text x={cx(i)} y={pos[i][1] + H + 22} textAnchor="middle" className="h-sub">{subs[i]}</text></>}
    </g>
  );
  const flowing = phase === 0 || phase === 4;
  return (
    <svg className={`hero-chain ${vertical ? 'v' : 'h'}`} viewBox={vertical ? '0 0 300 480' : '0 0 576 236'} aria-hidden="true">
      {[0, 1].map((i) => (
        <g key={i} className={`h-edge ${flowing ? 'flow' : ''} ${i === 1 && refused ? 'bad' : ''}`}>
          <line {...edge(i)} className="h-edge-base" />
          <line {...edge(i)} className="h-edge-pulse" />
        </g>
      ))}
      {node(0, 'vault-demo', refused ? 'bad' : 'ok', <>
        <text x={cx(0)} y={pos[0][1] + 52} textAnchor="middle" className="h-mono faint">pin {pinHash}…</text>
        {refused
          ? <text x={cx(0)} y={pos[0][1] + 76} textAnchor="middle" className="h-mono bad strong">#7007 CodeChanged</text>
          : <text x={cx(0)} y={pos[0][1] + 76} textAnchor="middle" className="h-msg ok">deposit ✓</text>}
      </>)}
      {node(1, 'relay oracle', 'ok', <text x={cx(1)} y={pos[1][1] + 64} textAnchor="middle" className="h-msg ok">code unchanged ✓</text>)}
      {node(2, 'rate source', upgraded && !repinned ? 'bad' : 'ok', <>
        <text x={cx(2)} y={pos[2][1] + 52} textAnchor="middle" className={`h-mono ${phase === 1 ? 'flicker' : ''}`}>{srcHash}…</text>
        <text x={cx(2)} y={pos[2][1] + 76} textAnchor="middle" className={`h-msg ${upgraded && !repinned ? 'bad strong' : 'ok'}`}>
          {!upgraded ? 'v1 · pinned ✓' : repinned ? 'v2 · re-pinned ✓' : 'upgraded → v2 ✗'}</text>
      </>)}
      <Lock x={vertical ? pos[0][0] + W - 30 : pos[0][0] + W - 30} y={pos[0][1] - 30} open={!refused} />
    </svg>
  );
}

export function HeroChain() {
  const [phase, setPhase] = useState(0);
  const [paused, setPaused] = useState(false);
  const [reduced, setReduced] = useState(false);
  const [still, setStill] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const apply = () => setReduced(mq.matches);
    apply(); mq.addEventListener('change', apply);
    const m = /hero-phase=(\d)/.exec(window.location.hash); // fixed frame for screenshots
    if (m) { setPhase(Number(m[1])); setPaused(true); setStill(true); }
    return () => mq.removeEventListener('change', apply);
  }, []);
  useEffect(() => {
    if (reduced) { setPhase(STEPS.length - 1); return; }
    if (paused) return;
    timer.current = setTimeout(() => setPhase((p) => (p + 1) % STEPS.length), STEPS[phase].ms);
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [phase, paused, reduced]);

  return (
    <figure className="hero-figure" data-phase={phase} data-still={still || undefined}>
      <div className="hero-figure-top">
        <span className="eyebrow-sm">How Pinlock works</span>
        {!reduced && (
          <button type="button" className="icon-btn" onClick={() => setPaused((p) => !p)} aria-pressed={paused}
            aria-label={paused ? 'Play the animation' : 'Pause the animation'}>{paused ? '▶ play' : '❚❚ pause'}</button>
        )}
      </div>
      <p className="sr-only">A vault calls an oracle, which reads a rate source. The source is upgraded; the vault&apos;s pin on it no longer matches, so the deposit is refused with error 7007.</p>
      <Chain phase={phase} vertical={false} />
      <Chain phase={phase} vertical />
      <ol className="hero-steps" aria-label="What the animation shows">
        {STEPS.map((s) => <li key={s.at} className={s.at === phase ? 'now' : s.at < phase ? 'done' : ''}>{s.label}</li>)}
      </ol>
      <figcaption className="tiny faint">Same transaction: the check runs right before the call, so no funds move.</figcaption>
    </figure>
  );
}
