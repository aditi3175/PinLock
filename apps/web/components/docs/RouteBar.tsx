'use client';
// Docs: the route, stuck under the nav. Five stages, each with its step numbers; the step on screen
// is marked and the line fills up to it.
import { useEffect, useState } from 'react';

export type Leg = { key: string; name: string; steps: { n: number; title: string }[] };

export function RouteBar({ legs }: { legs: Leg[] }) {
  const all = legs.flatMap((l) => l.steps.map((s) => s.n));
  const [cur, setCur] = useState(all[0]);

  useEffect(() => {
    const els = [...document.querySelectorAll<HTMLElement>('[data-step]')];
    const on = () => {
      const y = innerHeight * 0.38;
      let n = all[0];
      for (const el of els) if (el.getBoundingClientRect().top <= y) n = Number(el.dataset.step);
      setCur(n);
    };
    on();
    addEventListener('scroll', on, { passive: true });
    addEventListener('resize', on);
    return () => { removeEventListener('scroll', on); removeEventListener('resize', on); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const idx = all.indexOf(cur);
  return (
    <nav className="dc-bar" aria-label="Integration steps">
      <div className="wrap">
        <div className="dc-legs" style={{ ['--p' as string]: all.length > 1 ? idx / (all.length - 1) : 1 }}>
          {legs.map((l) => {
            const here = l.steps.some((s) => s.n === cur);
            return (
              <div key={l.key} className={`dc-bl${here ? ' here' : ''}`}>
                <a href={`#leg-${l.key}`} className="dc-bn">{l.name}</a>
                <span className="dc-bs">
                  {l.steps.map((s) => (
                    <a key={s.n} href={`#step-${s.n}`} title={s.title} aria-label={`Step ${s.n}: ${s.title}`}
                      aria-current={s.n === cur ? 'step' : undefined}
                      className={s.n === cur ? 'now' : all.indexOf(s.n) < idx ? 'past' : ''}>{s.n}</a>
                  ))}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </nav>
  );
}
