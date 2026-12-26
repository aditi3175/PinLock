'use client';
// Shows the recorded snapshot if there is one, with a "Re-check live" button
// that re-runs the scan in this browser against public RPC.
import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';

type Props<T> = {
  defaultQ: string;
  snapshotFile: (q: string) => string | null;
  run: (q: string, onStep: (s: string) => void) => Promise<T>;
  render: (d: T) => ReactNode;
  placeholder: string;
  basePath: string;
  /** Named stages of a live run, matched against the step messages; the last stage is "done". */
  stages?: { label: string; match?: RegExp }[];
  /** Optional class on the root element (page-specific layout). */
  className?: string;
  /** Before a query: show the stage names without numbers, and no help sentence under them (the placeholder says it). */
  plainIdle?: boolean;
  /** id on the input, for a label outside the Loader. */
  inputId?: string;
  /** Element to scroll to after Open or a live re-check (default: the result just under the form). */
  resultId?: string;
  /** Recorded examples shown as "Try:" chips under the search; a chip fills the box and opens that scan. */
  tries?: string[];
};

/** Live-run progress: steps reported so far, elapsed time, and a bar against the usual 20–60 s. */
function Progress({ steps, started, stages }: { steps: string[]; started: number; stages?: Props<unknown>['stages'] }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, []);
  const s = Math.max(0, Math.round((now - started) / 1000));
  const pct = Math.min(94, (s / 60) * 100);
  return (
    <div className="progress" role="status" aria-live="polite">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <b>Scanning live in your browser…</b>
        <span className="mono small muted">{s}s · usually 20–60 s</span>
      </div>
      <div className="bar"><i style={{ left: 0, width: `${Math.max(4, pct)}%` }} /></div>
      {stages && (() => {
        let cur = 0;
        stages.forEach((st, i) => { if (st.match && steps.some((x) => st.match!.test(x))) cur = i; });
        return (
          <ol className="stages" aria-label="Scan stages">
            {stages.map((st, i) => (
              <li key={st.label} className={i < cur ? 'done' : i === cur ? 'now' : ''}>
                <span className={`lamp ${i < cur ? 'ok' : i === cur ? 'warn' : ''}`} aria-hidden="true" />
                {i + 1} · {st.label}{i < cur ? ' ✓' : ''}
              </li>
            ))}
          </ol>
        );
      })()}
      <ul className="steps-list">
        {steps.map((x, i) => (
          <li key={i} className={i === steps.length - 1 ? 'now' : ''}>{i === steps.length - 1 ? '◌' : <span className="ok">✓</span>} {x}</li>
        ))}
      </ul>
      <div className="tiny faint" style={{ marginTop: 6 }}>Read-only: simulations and ledger reads against public RPC. Nothing is signed or sent.</div>
    </div>
  );
}

export function Loader<T>({ defaultQ, snapshotFile, run, render, placeholder, basePath, stages, className, plainIdle, inputId, resultId, tries }: Props<T>) {
  const sp = useSearchParams();
  const q = (sp.get('q') ?? defaultQ).trim();
  const [data, setData] = useState<T | null>(null);
  const [step, setStep] = useState<string | null>(null);
  const [history, setHistory] = useState<string[]>([]);
  const started = useRef(0);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [input, setInput] = useState(q);
  // After Open or a live re-check, take the reader to the result (it can sit below a full-screen hero).
  const [go, setGo] = useState(false);
  const [done, setDone] = useState<number | null>(null);
  const rows = useRef<HTMLDivElement>(null);
  const toResult = () => {
    const el = (resultId && document.getElementById(resultId)) || rows.current;
    el?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  };
  useEffect(() => {
    if (!data || !go) return;
    setGo(false);
    requestAnimationFrame(() => requestAnimationFrame(toResult));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, go]);
  useEffect(() => { try { if (sessionStorage.getItem('pl-go') === q) { sessionStorage.removeItem('pl-go'); setGo(true); } } catch { /* storage off */ } }, [q]);

  async function live() {
    setErr(null); setDone(null); setHistory(['starting']); setStep('starting…'); started.current = Date.now();
    const onStep = (s: string) => { setStep(s); setHistory((h) => [...h, s.replace(/…$/, '')]); };
    try { setData(await run(q, onStep)); setDone(Math.max(1, Math.round((Date.now() - started.current) / 1000))); setGo(true); } catch (e) { setErr(String((e as Error).message ?? e)); }
    setStep(null);
  }

  useEffect(() => {
    setData(null); setErr(null); setInput(q);
    const f = snapshotFile(q);
    if (f) {
      setLoading(true);
      fetch(f).then((r) => r.json()).then(setData).catch(() => setErr('snapshot missing')).finally(() => setLoading(false));
    }
    else if (sp.get('live') === '1') live();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  useEffect(() => { if (data && sp.get('live') === '1' && (data as { source?: string }).source === 'snapshot') live(); /* once */ // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data === null]);

  // Open: fill the box, then go to the recorded snapshot, or start the live scan straight away if there is none.
  function open(value: string) {
    const next = value.trim();
    if (!next) return;
    setInput(next);
    // Already showing this one: just go to it.
    if (next === q && data) { toResult(); return; }
    try { sessionStorage.setItem('pl-go', next); } catch { /* storage off */ }
    location.href = `${basePath}?q=${encodeURIComponent(next)}${snapshotFile(next) ? '' : '&live=1'}`;
  }

  return (
    <div className={className}>
      <form className="row" onSubmit={(e) => { e.preventDefault(); open(input); }}>
        <input className="q" id={inputId} value={input} onChange={(e) => setInput(e.target.value)} placeholder={placeholder} aria-label="Asset or contract" />
        <button type="submit">Open</button>
        <button type="button" className="primary" disabled={!!step || !q} onClick={live}>Re-check live</button>
      </form>
      {tries && tries.length > 0 && <p className="tries mono">Try: {tries.map((t) => <button key={t} type="button" className="try" onClick={() => open(t)}>{t}</button>)}</p>}
      {step && <Progress steps={history} started={started.current} stages={stages} />}
      {done !== null && !step && !err && <p className="livedone" role="status">✓ Re-checked live in {done} s. <button type="button" className="linkbtn" onClick={toResult}>See the result ↓</button></p>}
      {err && <p className="bad small">{err}</p>}
      {loading && !data && <p className="muted" role="status">Loading…</p>}
      {!q && !step && stages && (
        <ol className="stages idle" aria-label="What a live scan does">
          {stages.map((st, i) => <li key={st.label} style={{ animationDelay: `${i * 0.35}s` }}><span className="lamp" aria-hidden="true" />{plainIdle ? st.label : `${i + 1} · ${st.label}`}</li>)}
        </ol>
      )}
      {!q && !step && !plainIdle && <p className="muted" style={{ marginTop: 14 }}>Enter an asset (<span className="mono">CODE:ISSUER</span>) or a C… contract id, and press <b>Open</b> to scan it live from mainnet in this browser.</p>}
      {q && !data && !step && !err && !snapshotFile(q) && sp.get('live') !== '1' && <p className="muted" style={{ marginTop: 14 }}>Not in the recorded snapshot. Press <b>Re-check live</b> to scan it from mainnet in this browser.</p>}
      <div ref={rows} className="reveal-rows" key={data ? 'd' : 'n'} style={{ marginTop: 22, opacity: step && data ? 0.5 : 1, transition: 'opacity .3s' }}>{data && render(data)}</div>
    </div>
  );
}
