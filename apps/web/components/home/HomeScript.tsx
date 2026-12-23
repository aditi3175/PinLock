'use client';
// The home page's motion, ported as-is from the approved design (outreach/private/design/pinlock-home-design.html):
// the hero chain canvas and its auto demo loop, the scroll-driven "three moves" card, nav state,
// magnetic buttons, card tilt, reveal-on-scroll and the count-up numbers.
// Same timings and colours as the file; the empty background-network code paths are left out.
import { useEffect } from 'react';

export function HomeScript() {
  useEffect(() => {
    let alive = true;
    const off: (() => void)[] = [];
    const on = <K extends keyof WindowEventMap>(t: Window, ev: K, fn: (e: WindowEventMap[K]) => void, o?: AddEventListenerOptions) => { t.addEventListener(ev, fn, o); off.push(() => t.removeEventListener(ev, fn)); };
    const onEl = (t: HTMLElement, ev: string, fn: (e: PointerEvent) => void) => { t.addEventListener(ev, fn as EventListener); off.push(() => t.removeEventListener(ev, fn as EventListener)); };

    const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, RM ? 0 : ms));
    const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
    const res = $('res'), tbar = $('tbar'), bUp = $<HTMLButtonElement>('bUp'), bPin = $<HTMLButtonElement>('bPin'), viz = $('viz'), cnv = $<HTMLCanvasElement>('net');
    if (!res || !cnv) return;
    const ctx = cnv.getContext('2d')!;
    const L = [$('l0'), $('l1'), $('l2')], SB = [$('s0'), $('s1'), $('s2')];
    type RGB = number[];
    const hex = (h: string): RGB => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
    const PK = hex('#FF4F9A'), AM = hex('#FFB020'), RD = hex('#FF3B30'), MN = hex('#5CF2C8');
    const rgba = (c: RGB, a: number) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
    let W = 0, H = 0, sc = 1; // sc: node scale, 1 at desktop widths, smaller on phones so the chain shrinks
    const DPR = Math.min(devicePixelRatio || 1, 2);
    const chainP = [[0.2, 0.62], [0.5, 0.4], [0.78, 0.18]];
    const st = { col: [PK.slice(), PK.slice(), PK.slice()], tgt: [PK, PK, PK], flow: 1, back: -1, shock: -1, lock: 0, ring: -1, flash: 0, mx: 0, my: 0 };
    function size() { const r = viz.getBoundingClientRect(); W = r.width; H = r.height - 120; cnv.width = W * DPR; cnv.height = r.height * DPR; cnv.style.height = r.height + 'px'; ctx.setTransform(DPR, 0, 0, DPR, 0, 0); sc = Math.min(1, W / 560); if (sc < 1) { const ctl = viz.querySelector<HTMLElement>('.ctl'); H = r.height - (ctl?.offsetHeight ?? 120) - 70; } }
    const ro = new ResizeObserver(size); ro.observe(viz); size(); off.push(() => ro.disconnect());
    const pos = (i: number) => { const c = chainP[-1 - i]; return [c[0] * W + st.mx * 14, c[1] * H + 40 + st.my * 10]; };
    if (!RM && matchMedia('(hover:hover)').matches) onEl(viz, 'pointermove', (e) => { const r = viz.getBoundingClientRect(); st.mx = (e.clientX - r.left) / r.width - 0.5; st.my = (e.clientY - r.top) / r.height - 0.5; });
    let last = performance.now(), vis = true, raf = 0;
    const vio = new IntersectionObserver((es) => { vis = es[0].isIntersecting; }); vio.observe(viz); off.push(() => vio.disconnect());
    const lerpTo = (cur: RGB, tgt: RGB, k: number) => { for (let i = 0; i < 3; i++) cur[i] += (tgt[i] - cur[i]) * k; };
    function frame(t: number) {
      raf = requestAnimationFrame(frame); if (!vis || document.hidden) return;
      const dt = Math.min(50, t - last); last = t; const k = RM ? 1 : 1 - Math.pow(0.004, dt / 1000);
      st.col.forEach((c, i) => lerpTo(c, st.tgt[i], k));
      ctx.clearRect(0, 0, W, cnv.height / DPR);
      st.flash = Math.max(0, st.flash - dt / 900);
      const C = [0, 1, 2].map((i) => pos(-1 - i));
      for (let i = 0; i < 2; i++) { const a = C[i], b = C[i + 1], ca = st.col[i + 1]; ctx.strokeStyle = rgba(ca, 0.9); ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); }
      if (st.flow && !RM) { for (let j = 0; j < 4; j++) { const u = ((t / 1600) + j / 4) % 1, seg = u < 0.5 ? 0 : 1, uu = (u % 0.5) * 2, a = C[seg], b = C[seg + 1]; ctx.fillStyle = '#FFE3EF'; ctx.beginPath(); ctx.arc(a[0] + (b[0] - a[0]) * uu, a[1] + (b[1] - a[1]) * uu, 3.4, 0, 6.3); ctx.fill(); } }
      if (st.back >= 0) { st.back += dt / 1300; const u = Math.min(1, st.back), seg = u < 0.5 ? 1 : 0, uu = 1 - (u % 0.5) * 2, a = C[seg], b = C[seg + 1]; const x = a[0] + (b[0] - a[0]) * (u >= 1 ? 0 : uu), y = a[1] + (b[1] - a[1]) * (u >= 1 ? 0 : uu); ctx.fillStyle = rgba(RD, 1); ctx.beginPath(); ctx.arc(x, y, 6, 0, 6.3); ctx.fill(); if (u >= 1) st.back = -1; }
      if (st.shock >= 0) { st.shock += dt / 1400; const r = st.shock * Math.max(W, H) * 1.1; ctx.strokeStyle = rgba(RD, Math.max(0, 0.7 - st.shock * 0.7)); ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(C[0][0], C[0][1], r, 0, 6.3); ctx.stroke(); if (st.shock > 1) st.shock = -1; }
      C.forEach((p, i) => {
        const c = st.col[i]; ctx.fillStyle = '#1B1614'; ctx.strokeStyle = rgba(c, 1); ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(p[0], p[1], 32 * sc, 0, 6.3); ctx.fill(); ctx.stroke(); ctx.strokeStyle = rgba(c, 0.25); ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(p[0], p[1], (42 + Math.sin(t / 500 + i) * 2) * sc, 0, 6.3); ctx.stroke();
        ctx.save(); ctx.translate(p[0], p[1]); ctx.scale(sc, sc);
        ctx.strokeStyle = rgba(c, 1); ctx.fillStyle = rgba(c, 1); ctx.lineWidth = 2.4; ctx.lineCap = 'round';
        if (i === 0) { ctx.strokeRect(-8, -2, 16, 12); ctx.beginPath(); const o = st.lock ? 0 : -4; ctx.moveTo(-5, -2); ctx.lineTo(-5, -6 + o); ctx.arc(0, -6 + o, 5, Math.PI, st.lock ? 0 : -0.5); if (st.lock) ctx.lineTo(5, -2); ctx.stroke(); }
        if (i === 1) { ctx.beginPath(); ctx.arc(0, 0, 9, 0, 6.3); ctx.stroke(); ctx.beginPath(); ctx.moveTo(0, -5); ctx.lineTo(0, 0); ctx.lineTo(4, 3); ctx.stroke(); }
        if (i === 2) { [[-7, 4], [-2, -4], [3, 0], [8, -7]].forEach((q) => { ctx.beginPath(); ctx.moveTo(q[0], 9); ctx.lineTo(q[0], q[1]); ctx.stroke(); }); }
        ctx.restore();
        L[i].style.transform = `translate(${p[0]}px,${p[1] + 50 * sc}px) translate(-50%,0)`;
      });
      if (st.ring >= 0) { const p = C[0]; ctx.strokeStyle = rgba(AM, 1); ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(p[0], p[1], 42 * sc, -Math.PI / 2, -Math.PI / 2 + 6.283 * Math.min(1, st.ring)); ctx.stroke(); }
    }
    raf = requestAnimationFrame(frame); off.push(() => cancelAnimationFrame(raf));

    async function glitchEl(e: HTMLElement, pre: string, target: string, suf: string, ms: number) { const ch = '0123456789abcdef', end = performance.now() + (RM ? 0 : ms); while (alive && performance.now() < end) { e.textContent = pre + [...Array(8)].map(() => ch[(Math.random() * 16) | 0]).join('') + suf; await sleep(45); } e.textContent = pre + target + suf; }
    const setRes = (t: string, cls?: string) => { res.textContent = t; res.className = 'res' + (cls ? ' ' + cls : ''); };
    let run = 0, auto = !RM;
    async function upgrade(id: number) {
      bUp.disabled = true; bPin.disabled = true; st.tgt[2] = AM; SB[2].style.color = 'var(--amber)'; setRes('… governance upgrades the rate source', 'wait');
      await glitchEl(SB[2], '', 'f262da54', ' · upgraded', 900); if (id !== run) return;
      st.tgt[2] = RD; SB[2].style.color = 'var(--red)'; setRes('… the vault checks every pin, several levels deep', 'wait');
      st.back = 0; await sleep(650); if (id !== run) return; st.tgt[1] = AM; SB[1].textContent = 'reads changed source'; SB[1].style.color = 'var(--amber)';
      await sleep(700); if (id !== run) return;
      st.tgt[0] = RD; st.lock = 1; st.flow = 0; st.shock = 0; st.flash = 1; SB[0].textContent = '#7007 CodeChanged'; SB[0].style.color = 'var(--red)';
      setRes('✕ deposit refused on-chain · no funds moved', 'bad'); bPin.disabled = false;
    }
    async function repin(id: number) {
      bUp.disabled = true; bPin.disabled = true; setRes('… governance queues the re-pin · notice period running', 'wait'); st.tgt[0] = AM; SB[0].textContent = 're-pin queued'; SB[0].style.color = 'var(--amber)';
      tbar.style.transition = 'none'; tbar.style.width = '0'; tbar.getBoundingClientRect(); tbar.style.transition = RM ? 'none' : 'width 1.8s linear'; tbar.style.width = '100%';
      const t0 = performance.now(); st.ring = 0; while (alive && performance.now() - t0 < (RM ? 0 : 1800)) { st.ring = (performance.now() - t0) / 1800; await sleep(30); } st.ring = -1; if (id !== run) return;
      st.tgt = [MN, PK, PK]; st.lock = 0; st.flow = 1; SB.forEach((x) => (x.style.color = '')); SB[0].textContent = 'pins all three'; SB[1].textContent = "can't be upgraded"; SB[2].textContent = 'f262da54 · re-pinned';
      setRes('✓ reviewed and re-pinned · deposits run again'); tbar.style.width = '0'; await sleep(900); st.tgt = [PK, PK, PK]; bUp.disabled = false;
    }
    function resetAll() { st.tgt = [PK, PK, PK]; st.lock = 0; st.flow = 1; SB.forEach((x) => (x.style.color = '')); SB[0].textContent = 'pins all three'; SB[1].textContent = "can't be upgraded"; SB[2].textContent = '7e30ee1a · pinned'; setRes('✓ deposit accepted · every pin matches'); bUp.disabled = false; bPin.disabled = true; }
    bUp.onclick = () => { auto = false; resetAll(); upgrade(++run); };
    bPin.onclick = () => { auto = false; repin(++run); };
    off.push(() => { bUp.onclick = null; bPin.onclick = null; auto = false; run++; });
    (async function demo() { await sleep(2600); while (alive && auto) { await upgrade(++run); if (!auto) break; await sleep(2800); if (!auto) break; await repin(++run); if (!auto) break; await sleep(2600); if (!auto) break; resetAll(); await sleep(2400); } })();

    if (!RM && matchMedia('(hover:hover)').matches) {
      document.querySelectorAll<HTMLElement>('.mag').forEach((b) => { onEl(b, 'pointermove', (e) => { const r = b.getBoundingClientRect(); b.style.transform = `translate(${(e.clientX - r.left - r.width / 2) * 0.25}px,${(e.clientY - r.top - r.height / 2) * 0.35}px)`; }); onEl(b, 'pointerleave', () => { b.style.transform = ''; }); });
      document.querySelectorAll<HTMLElement>('.tilt').forEach((c) => { onEl(c, 'pointermove', (e) => { const r = c.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5; c.style.transform = `perspective(900px) rotateX(${-y * 7}deg) rotateY(${x * 9}deg) translateY(-6px)`; }); onEl(c, 'pointerleave', () => { c.style.transform = ''; }); });
    }

    const steps = [...document.querySelectorAll<HTMLElement>('.step')], pbar = $('pbar'), cp = $('cp'), cl = $('cl'), ceq = $('ceq'), cv = $('cv'), ct = $('ct'); let cur = -1;
    function setStep(i: number, sub: number) {
      if (i === 2) ct.style.width = Math.round(Math.min(1, sub * 1.6) * 100) + '%'; else ct.style.width = '0';
      const done = () => { if (i === 2 && sub > 0.62 && cp.textContent !== 'f262da54') { cp.textContent = 'f262da54'; ceq.textContent = '='; ceq.style.color = '#0E9F6E'; cv.className = 'cv ok'; cv.textContent = '✓ RE-PINNED · THE CALL RUNS AGAIN'; } };
      if (i === cur) { done(); return; } cur = i; steps.forEach((s, k) => s.classList.toggle('on', k === i));
      if (i === 0) { cp.textContent = '7e30ee1a'; cl.textContent = '7e30ee1a'; cl.style.color = ''; ceq.textContent = '='; ceq.style.color = ''; ceq.style.transform = ''; cv.className = 'cv'; cv.textContent = '✓ MATCH · THE CALL RUNS'; }
      if (i === 1) { cp.textContent = '7e30ee1a'; glitchEl(cl, '', 'f262da54', '', 600); cl.style.color = 'var(--red)'; ceq.textContent = '≠'; ceq.style.color = 'var(--red)'; ceq.style.transform = 'scale(1.25)'; cv.className = 'cv bad'; cv.textContent = '✕ REFUSED · #7007 CodeChanged'; }
      if (i === 2) { cl.textContent = 'f262da54'; cl.style.color = ''; ceq.textContent = '≠'; ceq.style.color = 'var(--amber)'; ceq.style.transform = ''; cv.className = 'cv'; cv.textContent = '… RE-PIN QUEUED · NOTICE PERIOD'; }
      done();
    }
    const scrolly = $('scrolly'), sheet = $('sheet'), nav = $('nav'), endS = $('end');
    function onScroll() {
      const vh = innerHeight, r = scrolly.getBoundingClientRect(), tot = r.height - vh;
      if (tot > 0) { const p = Math.min(1, Math.max(0, -r.top / tot)); pbar.style.width = (p * 100) + '%'; setStep(p < 0.34 ? 0 : p < 0.67 ? 1 : 2, (p - 0.67) / 0.33); }
      nav?.classList.toggle('solid', scrollY > 20);
      const sr2 = sheet.getBoundingClientRect(), er2 = endS.getBoundingClientRect(); nav?.classList.toggle('light', sr2.top < 76 && er2.top > innerHeight * 0.4);
    }
    on(window, 'scroll', onScroll, { passive: true }); onScroll();

    /* reveals + counters */
    const fmt = (v: number, f: number, p?: string, s?: string) => (p || '') + v.toFixed(f) + (s || '');
    const io = new IntersectionObserver((es) => es.forEach((en) => {
      if (!en.isIntersecting) return; en.target.classList.add('in'); io.unobserve(en.target);
      en.target.querySelectorAll<HTMLElement>('[data-to]').forEach((b) => { if (RM) return; const to = +b.dataset.to!, f = +b.dataset.f!, t0 = performance.now(); (function g() { const u = Math.min(1, (performance.now() - t0) / 1300), e = 1 - Math.pow(1 - u, 3); b.textContent = fmt(to * e, f, b.dataset.p, b.dataset.s); if (u < 1 && alive) requestAnimationFrame(g); })(); });
    }), { threshold: 0.2 });
    document.querySelectorAll('.rv').forEach((x) => io.observe(x)); off.push(() => io.disconnect());

    return () => { alive = false; off.forEach((f) => f()); };
  }, []);
  return null;
}
