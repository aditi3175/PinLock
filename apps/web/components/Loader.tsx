'use client';
// Shows the recorded snapshot if there is one, with a "Re-check live" button
// that re-runs the scan in this browser against public mainnet RPC.
import { useSearchParams } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';

type Props<T> = {
  defaultQ: string;
  snapshotFile: (q: string) => string | null;
  run: (q: string, onStep: (s: string) => void) => Promise<T>;
  render: (d: T) => ReactNode;
  placeholder: string;
  basePath: string;
};

export function Loader<T>({ defaultQ, snapshotFile, run, render, placeholder, basePath }: Props<T>) {
  const sp = useSearchParams();
  const q = (sp.get('q') ?? defaultQ).trim();
  const [data, setData] = useState<T | null>(null);
  const [step, setStep] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [input, setInput] = useState(q);

  async function live() {
    setErr(null); setStep('starting…');
    try { setData(await run(q, setStep)); } catch (e) { setErr(String((e as Error).message ?? e)); }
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

  return (
    <div>
      <form className="row" onSubmit={(e) => {
        e.preventDefault();
        const next = input.trim();
        if (!next) return;
        // Not in the recorded snapshot: start the live scan straight away.
        location.href = `${basePath}?q=${encodeURIComponent(next)}${snapshotFile(next) ? '' : '&live=1'}`;
      }}>
        <input className="q" value={input} onChange={(e) => setInput(e.target.value)} placeholder={placeholder} />
        <button type="submit">Open</button>
        <button type="button" className="primary" disabled={!!step || !q} onClick={live}>Re-check live</button>
        {step && <span className="small muted">{step} (simulations take ~20–60 s)</span>}
      </form>
      {err && <p className="bad small">{err}</p>}
      {loading && !data && <p className="muted" role="status">Loading…</p>}
      {!q && !step && <p className="muted">Enter an asset (<span className="mono">CODE:ISSUER</span>) or a C… contract id, and press <b>Open</b> to scan it live from mainnet in this browser.</p>}
      {q && !data && !step && !err && !snapshotFile(q) && sp.get('live') !== '1' && <p className="muted">Not in the recorded snapshot. Press <b>Re-check live</b> to scan it from mainnet in this browser.</p>}
      <div style={{ marginTop: 18 }}>{data && render(data)}</div>
    </div>
  );
}
