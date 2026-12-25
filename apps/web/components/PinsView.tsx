'use client';
// /pins result, in two full-screen sections: a cream one with the dependency map (every contract the
// input stores, followed through storage, each with its pin status) and a dark one with governance and the
// notice period, what the pins can't see, and stored vs live values. Rendered into #pins-out (page.tsx).
import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { UNREACHED_NOTE, depTreeRows, durationText, modeText, parentOf, queuedText } from '@pinlock/core/browser';
import type { CheckResult, PinValue, PlannedPin, UnreachedPin } from '@pinlock/core/browser';
import type { PinsData } from '../lib/types';
import { Addr, type Net } from './Addr';

const iv = (i: number) => ({ ['--i' as string]: i }) as CSSProperties;

function pinText(v: PinValue) {
  if (v.pin === 'Code') return `Code(${v.hash})`;
  const e = v.adminExec.kind === 'wasm' ? `Wasm(${v.adminExec.hash})` : v.adminExec.kind === 'account' ? 'Account' : 'Missing';
  return `Sac(admin = ${v.admin}, admin_exec = ${e})`;
}
const liveValue = (x: PlannedPin): PinValue => (x.pin === 'Code' ? { pin: 'Code', hash: x.hash } : { pin: 'Sac', admin: x.admin, adminExec: x.adminExec });
const short = (h: string) => `${h.slice(0, 8)}…${h.slice(-4)}`;

/** A pin is broken when its stored value differs from live or the contract's own check refuses. */
// Not pinned at all (check refuses #7003): a gap in coverage, not a change. require_pinned
// (vault-demo's deposit) checks only pinned contracts, so it doesn't refuse.
const unpinned = (x?: PlannedPin) => !!x && x.stored?.found === false && x.check?.ok === false && x.check.code === 7003;
const broken = (x?: PlannedPin) => !!x && !unpinned(x) && ((x.stored?.found && !x.stored.matches) || x.check?.ok === false);

function refusal(c?: CheckResult) {
  return c && !c.ok ? `#${c.code ?? '?'} ${c.name ?? c.error ?? ''}`.trim() : '';
}

function Lock({ state }: { state: 'ok' | 'bad' | 'warn' | 'input' | 'plan' }) {
  const open = state === 'bad' || state === 'warn';
  return (
    <svg className={`pm-lock ${state}`} width="28" height="28" viewBox="0 0 28 28" fill="none" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
      <rect x="6" y="11" width="16" height="13" rx="3" strokeDasharray={state === 'plan' ? '3 3' : undefined} />
      <path d={open ? 'M9 11V8a5 5 0 0 1 9.6-2' : 'M9 11V8a5 5 0 0 1 10 0v3'} />
    </svg>
  );
}

type MapNode = { address: string; depth: number; parent: string | null; kind: string };

/** Nodes of the map: the dependency tree when there is one, else the input and its pins. */
function mapNodes(data: PinsData): MapNode[] {
  const p = data.plan;
  const t = p.tree;
  if (t && t.nodes.length > 1) {
    const order = depTreeRows(p).filter((r) => !r.revisit).map((r) => r.address);
    const by = new Map(t.nodes.map((n) => [n.address, n]));
    return order.map((a) => { const n = by.get(a)!; return { address: a, depth: n.depth, parent: n.depth ? parentOf(n) ?? null : null, kind: n.kind }; });
  }
  return [{ address: p.input, depth: 0, parent: null, kind: 'input' }, ...p.pins.map((x) => ({ address: x.dep, depth: 1, parent: p.input, kind: x.pin }))];
}

function NodeCard({ n, x, data, labels, net, i }: { n: MapNode; x?: PlannedPin; data: PinsData; labels: Record<string, string>; net: Net; i: number }) {
  const p = data.plan;
  const row = depTreeRows(p).find((r) => r.address === n.address && !r.revisit);
  const isInput = n.depth === 0;
  const np = p.notPinnable.find((q) => q.address === n.address);
  const state = isInput ? 'input' : broken(x) ? 'bad' : unpinned(x) ? 'warn' : x?.stored?.found ? 'ok' : x ? 'plan' : 'plan';
  const name = labels[n.address] ?? (x?.pin === 'Sac' && x.asset ? x.asset.split(':')[0] : isInput ? 'Input' : n.kind === 'sac' ? 'Asset contract' : 'Contract');
  const mode = x?.stored ? modeText(x.stored) : null;
  const stored = x?.stored?.found ? x.stored.value : undefined;
  return (
    <div className={`pm-node s-${state}`} data-rv="pop" style={iv(i + 2)}>
      <div className="pm-top">
        <Lock state={state} />
        <span className="pm-tags">
          {isInput ? <span className="pm-tag input">input</span> : <span className={`pm-tag ${x?.via === 'indirect' || row?.via === 'indirect' ? 'ind' : ''}`}>{x?.via ?? row?.via ?? 'direct'}</span>}
          {!isInput && x && <span className="pm-tag">{x.pin}</span>}
          {mode?.startsWith('mode: warn') && <span className="pm-tag ind" title={mode.replace(/^mode: /, '')}>warn mode</span>}
        </span>
      </div>
      <div className="pm-name">{name}</div>
      <div className="pm-addr"><Addr a={n.address} net={net} />{n.depth > 1 && n.parent ? <span className="mono"> · stored by {labels[n.parent] ?? `${n.parent.slice(0, 4)}…${n.parent.slice(-4)}`}</span> : null}</div>
      {isInput ? <div className="pm-st">{p.storedPins ? `pins ${p.pins.filter((q) => q.stored?.found).length} of ${p.pins.length}` : `${p.pins.length} pin${p.pins.length === 1 ? '' : 's'} to set`}</div>
        : state === 'bad' ? <>
            <div className="pm-st">✗ changed since pinned</div>
            {x?.pin === 'Code' && stored?.pin === 'Code'
              ? <div className="pm-hash mono"><span>stored</span> {short(stored.hash)}<br /><span>live</span> <b>{short(x.hash)}</b></div>
              : x && <div className="pm-hash mono">{refusal(x.check)}</div>}
          </>
        : state === 'warn' ? <div className="pm-st">not pinned: nothing guards it</div>
        : x ? <>
            <div className="pm-st">{x.stored?.found ? '✓ pin matches' : 'pin to set'} <span className="pm-v mono">{x.pin === 'Code' ? short(x.hash) : `admin ${x.admin.slice(0, 4)}…${x.admin.slice(-4)}`}</span></div>
          </>
        : <div className="pm-st plain">{np ? `not pinnable: ${np.reason}` : n.kind}</div>}
      {row?.setters?.length ? <div className="pm-note" title="May switch to a different contract without a code change. On-chain pins don't see that; the baseline check (CLI or GitHub Action) catches it when it runs.">{row.setters.join(', ')}: may re-point</div> : null}
      {row?.depthLimited ? <div className="pm-note plain">depth limit: not followed</div> : null}
    </div>
  );
}

type Edge = { d: string; hot: boolean; dashed?: boolean; flow?: boolean; label?: string; mx?: number; my?: number };

/** The dependency map: columns by depth on wide screens, an indented list on narrow ones. Lines are measured from the cards. */
function PinMap({ data, labels, net, bad, path }: { data: PinsData; labels: Record<string, string>; net: Net; bad: Set<string>; path: Set<string> }) {
  const nodes = mapNodes(data);
  const pinOf = new Map(data.plan.pins.map((x) => [x.dep, x]));
  const box = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState<{ list: Edge[]; packet?: string; hit?: { x: number; y: number; text: string } }>({ list: [] });
  const depthMax = Math.max(...nodes.map((n) => n.depth));
  const cols = Array.from({ length: depthMax + 1 }, (_, d) => nodes.filter((n) => n.depth === d));
  const revisits = data.plan.tree?.revisits ?? [];
  const hotEdge = (from: string, to: string) => path.has(from) && (bad.has(to) || path.has(to));

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const draw = () => {
      const wide = getComputedStyle(el).getPropertyValue('--pm-wide').trim() === '1';
      const o = el.getBoundingClientRect();
      const r = (a: string) => el.querySelector<HTMLElement>(`[data-node="${a}"]`)?.getBoundingClientRect();
      const seg = (from: string, to: string, join = false) => {
        const p = r(from), c = r(to);
        if (!p || !c) return null;
        if (wide) {
          const x1 = p.right - o.left, y1 = p.top + p.height / 2 - o.top, x2 = c.left - o.left, y2 = c.top + c.height / 2 - o.top, m = (x1 + x2) / 2;
          return { d: `${join ? 'L' : 'M'}${x1} ${y1} C${m} ${y1} ${m} ${y2} ${x2} ${y2}`, end: { x: x2, y: y2, gx: x1 }, mid: { x: m, y: (y1 + y2) / 2 } };
        }
        const x = p.left - o.left + 14, y1 = p.bottom - o.top, x2 = c.left - o.left, y2 = c.top + 26 - o.top;
        return { d: `${join ? 'L' : 'M'}${x} ${y1} L${x} ${y2 - 10} Q${x} ${y2} ${x + 10} ${y2} L${x2} ${y2}`, end: { x: x2, y: y2, gx: x }, mid: undefined };
      };
      const list: Edge[] = [];
      for (const n of nodes) if (n.parent) {
        const s = seg(n.parent, n.address);
        if (!s) continue;
        // Label: the role the parent keeps this address under, when Scan named it (e.g. "source"); else "stores".
        // Every line means the same, read from chain: the parent keeps this address in its instance storage.
        list.push({ d: s.d, hot: hotEdge(n.parent, n.address), flow: bad.has(n.address), label: 'stores', mx: s.mid?.x, my: s.mid?.y });
      }
      if (wide) for (const v of revisits) { const s = seg(v.from, v.to); if (s) list.push({ d: s.d, hot: false, dashed: true }); }
      // A call checking the pins travels the red path and stops at the first changed pin.
      let packet: string | undefined, hit: { x: number; y: number; text: string } | undefined;
      const first = nodes.find((n) => bad.has(n.address));
      if (wide && first && data.plan.storedPins) {
        const chain: string[] = [];
        for (let a: string | null = first.address; a; a = nodes.find((n) => n.address === a)?.parent ?? null) chain.unshift(a);
        const parts = chain.slice(1).map((a, i) => seg(chain[i], a, i > 0));
        if (parts.every(Boolean) && parts.length) {
          const last = parts[parts.length - 1]!;
          packet = parts.map((s) => s!.d).join(' ');
          const x = pinOf.get(first.address);
          hit = { x: (last.end.gx + last.end.x) / 2, y: last.end.y + 16, text: x?.check && !x.check.ok ? `refused #${x.check.code ?? '?'}` : 'changed' };
        }
      }
      setEdges({ list, packet, hit });
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(el);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  return (
    <div className="pm" ref={box} data-rv style={iv(1)}>
      <svg className="pm-lines" aria-hidden="true">
        {edges.list.map((e, i) => e.flow
          ? <path key={i} className="hot flow" d={e.d} />
          : <path key={i} className={`draw${e.hot ? ' hot' : ''}${e.dashed ? ' dash' : ''}`} pathLength={1} d={e.d} />)}
      </svg>
      <div className="pm-cols" style={{ ['--cols' as string]: cols.length }}>
        {cols.map((c, d) => (
          <div className="pm-col" key={d}>
            {c.map((n) => <div key={n.address} data-node={n.address} className="pm-cell" style={{ order: nodes.indexOf(n), ['--d' as string]: n.depth }}><NodeCard n={n} x={pinOf.get(n.address)} data={data} labels={labels} net={net} i={Math.min(nodes.indexOf(n), 8)} /></div>)}
          </div>
        ))}
      </div>
      {edges.list.map((e, i) => e.mx !== undefined && e.label ? <span key={`l${i}`} className={`pm-elabel${e.hot ? ' hot' : ''}`} aria-hidden="true" style={{ left: e.mx, top: e.my }}>{e.label}</span> : null)}
      {edges.packet && <div className="pm-packet" aria-hidden="true" style={{ offsetPath: `path('${edges.packet}')` }} />}
      {edges.hit && <div className="pm-hit" aria-hidden="true" style={{ left: edges.hit.x, top: edges.hit.y }}><span>{edges.hit.text}</span></div>}
    </div>
  );
}

/** Two hashes in 8-character blocks, the live one outlined red when it differs. */
function HashCompare({ stored, live }: { stored: string; live: string }) {
  const blocks = (h: string) => Array.from({ length: Math.ceil(h.length / 8) }, (_, i) => h.slice(i * 8, i * 8 + 8));
  const s = blocks(stored), l = blocks(live);
  return (
    <div className="hc">
      <div className="hc-row"><div className="hc-k"><b>Stored pin</b><span className="mono">get_pin</span></div>
        <div className="hc-b">{s.map((b, i) => <span key={i} className="mono">{b}</span>)}</div></div>
      <div className="hc-row"><span /><span className="hc-ne" aria-hidden="true">≠</span></div>
      <div className="hc-row live"><div className="hc-k"><b>Live value</b><span className="mono">observed now</span></div>
        <div className="hc-b">{l.map((b, i) => <span key={i} className={`mono${b !== s[i] ? ' diff' : ''}`} data-rv="pop" style={iv(i + 2)}>{b}</span>)}</div></div>
    </div>
  );
}

function Notice({ data, labels, net }: { data: PinsData; labels: Record<string, string>; net: Net }) {
  const p = data.plan;
  if (p.config === undefined) return null;
  const queued = p.pins.filter((x) => x.stored?.found && x.stored.next);
  if (!p.config) return <div data-rv="left"><h3>Notice period</h3><p className="warn">Governance and delay couldn&apos;t be read.</p></div>;
  const d = p.config.delay;
  return (
    <div data-rv="left">
      <h3>Notice period</h3>
      <p>Any re-pin or retire waits <b>{durationText(d)}</b> before it takes effect: the window to review it, or to leave.</p>
      <div className="ticks" data-rv="none" aria-hidden="true">{Array.from({ length: 24 }, (_, i) => <span key={i} className={i % 6 === 0 ? 'major' : ''} style={{ ['--t' as string]: i }} />)}</div>
      <div className="ticks-k mono"><span>queued</span><span>{durationText(d / 4)}</span><span>{durationText(d / 2)}</span><span>{durationText((3 * d) / 4)}</span><span>takes effect</span></div>
      <div className="facts-row">
        <span>Governance <Addr a={p.config.governance} net={net} label={labels[p.config.governance]} /></span>
        <span>Delay fixed at init: <span className="mono">{d} s</span></span>
        {queued.length === 0 && <span>Queued now: <b className="okt">none</b></span>}
      </div>
      {queued.length > 0 && <ul className="queued">{queued.map((x) => (
        <li key={x.dep}><Addr a={x.dep} net={net} label={labels[x.dep]} />: <span suppressHydrationWarning>{x.stored ? queuedText(x.stored) : ''}</span></li>))}</ul>}
    </div>
  );
}

function CantSee({ data, labels, net }: { data: PinsData; labels: Record<string, string>; net: Net }) {
  const p = data.plan;
  const items: ReactNode[] = [
    ...p.notCovered.map((x, i) => <li key={`c${i}`}><b>{x.role}</b> ({x.kind}) on <Addr a={x.at} net={net} label={labels[x.at]} />, held by <Addr a={x.holder} net={net} label={labels[x.holder]} /></li>),
    ...p.notPinnable.map((n) => <li key={n.address}><Addr a={n.address} net={net} label={labels[n.address]} />: not pinnable, {n.reason}</li>),
  ];
  return (
    <div data-rv style={iv(2)}>
      <h3>What these pins can&apos;t see</h3>
      {items.length ? <><ul className="cant">{items}</ul><p className="sub">Pinlock Scan shows who can change these. Re-run it to see changes.</p></>
        : <p>Nothing else was found in these contracts&apos; storage.</p>}
      {p.notes.length > 0 && <details className="pnotes"><summary>Notes ({p.notes.length})</summary><ul>{p.notes.map((n, i) => <li key={i}>{n}</li>)}</ul></details>}
    </div>
  );
}

function UnreachedList({ u, labels, net }: { u: UnreachedPin[]; labels: Record<string, string>; net: Net }) {
  return (
    <div className="pblock" data-rv style={iv(4)}>
      <h3>Pinned, no longer reached</h3>
      <p>In the contract&apos;s pinned set, but no contract in the tree stores it any more.</p>
      {u.map((x) => (
        <div key={x.dep} className="urow">
          <Addr a={x.dep} net={net} label={labels[x.dep]} />
          {x.value && <span className="mono">{x.value.pin === 'Code' ? `Code(${short(x.value.hash)})` : pinText(x.value)}</span>}
          {x.status && x.status !== 'active' && <span className="pm-tag">{x.status}</span>}
          {x.check && <span className={x.check.ok ? 'okt' : 'badt'}>{x.check.ok ? 'check ok' : `check refused ${refusal(x.check)}`}</span>}
        </div>
      ))}
      <p className="sub">{UNREACHED_NOTE}</p>
    </div>
  );
}

export function PinsView({ data, labels = {} }: { data: PinsData; labels?: Record<string, string> }) {
  const p = data.plan;
  const net: Net = p.network === 'testnet' ? 'testnet' : 'mainnet';
  const badPins = p.pins.filter(broken);
  const nUnpinned = p.pins.filter(unpinned).length;
  const nMatch = p.pins.filter((x) => x.stored?.found && x.stored.matches && !broken(x)).length;
  const bad = new Set(badPins.map((x) => x.dep)); const path = new Set<string>();
  for (const x of badPins) x.path.slice(0, -1).forEach((a) => path.add(a));
  const first = badPins[0];
  const nm = (a: string) => labels[a] ?? `${a.slice(0, 4)}…${a.slice(-4)}`;
  const warnOnly = first && first.stored ? modeText(first.stored)?.startsWith('mode: warn') && first.check?.ok !== false : false;
  return (
    <>
      <section className="psec cream" data-sec data-light id="sheet">
        <div className="wrap">
          <div className="phead" data-rv="left">
            <div>
              <p className="mono pmeta">{data.source === 'live' ? `Live from ${p.network} RPC` : `Recorded snapshot (${p.network})`} · ledger {p.ledger.toLocaleString('en-US')}</p>
              <h2>{labels[p.input] ?? 'Pins for'} <Addr a={p.input} net={net} /></h2>
            </div>
            {p.storedPins
              ? badPins.length
                ? <div className="pstat"><b className="badt">{badPins.length}<span>/{p.pins.length}</span></b><div><b>pin{badPins.length > 1 ? 's' : ''} changed since pinned</b><br /><span>{nMatch} still match{nUnpinned ? ` · ${nUnpinned} not pinned` : ''}{p.unreached?.length ? ` · ${p.unreached.length} pinned, no longer reached` : ''}</span></div></div>
                : <div className="pstat"><b className="okt">✓</b><div><b>all pins match</b><br /><span>{nMatch} of {p.pins.length}{nUnpinned ? ` · ${nUnpinned} not pinned` : ''}{p.unreached?.length ? ` · ${p.unreached.length} pinned, no longer reached` : ''}</span></div></div>
              : <div className="pstat"><b>{p.pins.length}</b><div><b>pins to set</b><br /><span>{p.pins.filter((x) => x.via === 'indirect').length} indirect</span></div></div>}
          </div>
          {p.pins.length === 0 && <p>No pinnable dependencies found.</p>}
          <PinMap data={data} labels={labels} net={net} bad={bad} path={path} />
          {first && <p className="pcap" data-rv style={iv(6)}>
            {warnOnly ? <>Changed since pinned, but in warn mode: calls go through and each one emits a <code>PinlockMismatch</code> event.</>
              : <>{labels[p.input] === 'vault-demo' ? <>A deposit checks every pin on its path. </> : <>A call that checks the pins checks every one on its path. </>}
                  Here {nm(first.dep)} changed after {nm(p.input)} pinned it, so the call stops there with <b>{refusal(first.check) || 'a pin error'}</b>
                  {first.via === 'indirect' && first.path.length > 2 && !bad.has(first.path[1]) ? <>, even though {nm(first.path[1])}, which {nm(p.input)} calls, is unchanged</> : null}.</>}
          </p>}
        </div>
      </section>
      <section className="psec dark" data-sec>
        <div className="wrap">
          <div className="pgrid">
            <Notice data={data} labels={labels} net={net} />
            <CantSee data={data} labels={labels} net={net} />
          </div>
          {badPins.map((x) => {
            const s = x.stored?.found ? x.stored.value : undefined;
            const live = liveValue(x);
            return (
              <div key={x.dep} className="pblock" data-rv style={iv(3)}>
                <div className="pblock-h"><h3>Stored pin vs live value</h3>
                  <span><b>{labels[x.dep] ?? 'Contract'}</b> <Addr a={x.dep} net={net} /> · {x.pin === 'Code' ? 'Code pin (Wasm hash)' : 'Sac pin (admin + admin code)'}</span></div>
                {s?.pin === 'Code' && live.pin === 'Code' ? <HashCompare stored={s.hash} live={live.hash} />
                  : <div className="sac-cmp mono"><div><span>stored</span>{s ? pinText(s) : 'none stored'}</div><div className="live"><span>live</span>{pinText(live)}</div></div>}
                {x.check && !x.check.ok && <p className="sub">{s?.pin === 'Code' ? 'Different Wasm hash: the code was replaced after pinning, so ' : ''}<code>check</code> refuses with <b className="badt">{refusal(x.check)}</b>.</p>}
              </div>
            );
          })}
          {!p.storedPins && p.pins.length > 0 && (
            <div className="pblock" data-rv style={iv(3)}>
              <h3>Values to pin</h3>
              <ul className="tovals">{p.pins.map((x) => <li key={x.dep}><Addr a={x.dep} net={net} label={labels[x.dep]} /><span className="mono">{pinText(liveValue(x))}</span></li>)}</ul>
              <p className="sub">Set them with <code>pin(dep)</code>, which reads the live state on-chain. Then compare <code>get_pin(dep)</code> with these values, or pass them to <code>queue_repin(dep, expected)</code>.</p>
            </div>
          )}
          {p.unreached && p.unreached.length > 0 && <UnreachedList u={p.unreached} labels={labels} net={net} />}
        </div>
      </section>
    </>
  );
}
