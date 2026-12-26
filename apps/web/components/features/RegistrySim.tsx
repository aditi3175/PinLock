'use client';
// Registry pins, as a replay of the recorded run: publish the next version and see each registry's re-pin.
import { useState } from 'react';

export function RegistrySim({ name, from, to, fast, slow }: { name: string; from: string; to: string; fast?: string; slow?: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="ft-rg">
      <div className="ft-rg-tag mono"><b>{name}</b><span className={done ? 'old' : 'cur'}>{from}</span><i>→</i><span className={done ? 'cur' : 'next'}>{to}</span></div>
      <button type="button" className="ft-rg-btn" onClick={() => setDone((d) => !d)} aria-pressed={done}>
        {done ? '↺ Reset' : `Publish ${to} and upgrade`}
      </button>
      <div className="ft-rg-lanes" aria-live="polite">
        <div className={`ft-rg-l${done ? ' go fast' : ''}`}>
          <span className="mono">managed registry</span>
          <b>{done ? 'Re-pinned at once' : `Pinned to ${from}`}</b>
          {done && fast && <small className="mono">ledger {fast}</small>}
        </div>
        <div className={`ft-rg-l${done ? ' go slow' : ''}`}>
          <span className="mono">no manager</span>
          <b>{done ? 'Queued, waits out the delay' : `Pinned to ${from}`}</b>
          {done && slow && <small className="mono">ledger {slow}</small>}
        </div>
      </div>
    </div>
  );
}
