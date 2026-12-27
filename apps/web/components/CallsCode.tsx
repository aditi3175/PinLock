'use client';
// "Three calls" code window, ported from outreach/private/design/pinlock-three-calls.html: when the section
// scrolls into view it types the integration lines, then shows the accepted deposit and the refused one, and
// loops. With reduced motion it shows the final state and never types. Screen readers get the static version.
// The lines are vault-demo's own calls (contracts/vault-demo/src/lib.rs); the results are the testnet
// replay's steps (claims T1, L2).
import { useEffect, useRef } from 'react';
import { horizonFor } from '../lib/explorer';

const LINES = [
  { html: '<span class="f">pinlock::init</span>(&amp;env, governance, delay)?;', text: 'pinlock::init(&env, governance, delay)?;' },
  { html: '<span class="f">pinlock::pin</span>(&amp;env, &amp;oracle_addr(&amp;env))?;', text: 'pinlock::pin(&env, &oracle_addr(&env))?;' },
  { html: '<span class="c">// right before the call:</span>', text: '// right before the call:' },
  { html: '<span class="f">pinlock::require_pinned</span>(&amp;env);', text: 'pinlock::require_pinned(&env);' },
];
const num = (i: number) => `<span class="n">${i + 1}</span>`;
const FINAL = LINES.map((L, i) => num(i) + L.html).join('\n');

export function CallsCode({ ok, no, txUrl }: { ok: string; no: string; txUrl?: string }) {
  const pre = useRef<HTMLPreElement>(null), out = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const p = pre.current, o = out.current, sec = p?.closest('section');
    if (!p || !o || !sec) return;
    const show = (cls: string, text: string) => { o.className = cls; o.textContent = text; };
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { p.innerHTML = FINAL; show('cc-out no show', no); return; }
    let alive = true;
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    async function play() {
      while (alive) {
        p!.innerHTML = ''; show('cc-out', '');
        const done: string[] = [];
        for (let i = 0; i < LINES.length && alive; i++) {
          const L = LINES[i];
          for (let k = 1; k <= L.text.length && alive; k++) {
            p!.innerHTML = done.join('\n') + (done.length ? '\n' : '') + num(i) + esc(L.text.slice(0, k)) + '<span class="cur"></span>';
            await sleep(28);
          }
          done.push(num(i) + L.html);
          p!.innerHTML = done.join('\n') + '<span class="cur"></span>';
          await sleep(380);
        }
        await sleep(400); if (!alive) return;
        show('cc-out ok show', ok); await sleep(1800);
        o!.className = 'cc-out ok'; await sleep(350);
        show('cc-out no show', no); await sleep(4200);
      }
    }
    const io = new IntersectionObserver((es) => { if (es[0].isIntersecting) { io.disconnect(); play(); } }, { threshold: 0.3 });
    io.observe(sec);
    return () => { alive = false; io.disconnect(); };
  }, [ok, no]);
  return (
    <div className="cc" data-rv style={{ ['--i' as string]: 1 }}>
      <div className="cc-bar" aria-hidden="true"><i /><i /><i /><span>your_vault/src/lib.rs</span></div>
      <pre ref={pre} aria-hidden="true" dangerouslySetInnerHTML={{ __html: FINAL }} />
      <div ref={out} className="cc-out no show" aria-hidden="true">{no}</div>
      <div className="sr-only">
        <pre>{LINES.map((L) => L.text).join('\n')}</pre>
        <p>{ok}</p><p>{no}</p>
      </div>
      <div className="cc-foot"><span>same code, run on testnet</span>{txUrl && <span className="cc-tx"><a href={txUrl} target="_blank" rel="noreferrer">see the failed tx →</a>{horizonFor(txUrl) && <a href={horizonFor(txUrl)!} target="_blank" rel="noreferrer">Horizon</a>}</span>}</div>
    </div>
  );
}
