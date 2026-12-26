'use client';
// Warn mode, as a switch: pick a mode and see what a changed dependency does to the next call.
import { useState } from 'react';

export function ModeSwitch({ event }: { event: string }) {
  const [mode, setMode] = useState<'warn' | 'enforce'>('warn');
  return (
    <div className="ft-sw">
      <div className="ft-sw-track" role="radiogroup" aria-label="Mode for one dependency">
        {(['warn', 'enforce'] as const).map((m) => (
          <button key={m} type="button" role="radio" aria-checked={mode === m} className={mode === m ? 'on' : ''} onClick={() => setMode(m)}>{m}</button>
        ))}
        <span className="ft-sw-knob" data-m={mode} aria-hidden="true" />
      </div>
      <div className="ft-sw-out" aria-live="polite">
        <span className="mono">a dependency&apos;s code changed →</span>
        {mode === 'warn'
          ? <b className="ok">The call goes through and emits <code>{event}</code>.</b>
          : <b className="no">The call is refused until governance re-pins.</b>}
      </div>
      <ul className="ft-sw-rules mono">
        <li><span>warn → enforce</span><b>at once</b></li>
        <li><span>enforce → warn</span><b>waits out the delay</b></li>
      </ul>
    </div>
  );
}
