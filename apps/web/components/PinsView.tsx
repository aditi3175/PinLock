'use client';
import { UNREACHED_NOTE, depTreeRows, durationText, modeText, queuedText } from '@pinlock/core/browser';
import type { CheckResult, PinValue, PlannedPin, UnreachedPin } from '@pinlock/core/browser';
import type { PinsData } from '../lib/types';
import { Addr, type Net } from './Addr';

function pinText(v: PinValue) {
  if (v.pin === 'Code') return `Code(${v.hash})`;
  const e = v.adminExec.kind === 'wasm' ? `Wasm(${v.adminExec.hash})` : v.adminExec.kind === 'account' ? 'Account' : 'Missing';
  return `Sac(admin = ${v.admin}, admin_exec = ${e})`;
}
const liveValue = (x: PlannedPin): PinValue => (x.pin === 'Code' ? { pin: 'Code', hash: x.hash } : { pin: 'Sac', admin: x.admin, adminExec: x.adminExec });

/** A pin is broken when its stored value differs from live or the contract's own check refuses. */
// Not pinned at all (check refuses #7003): a gap in coverage, not a change. require_pinned
// (vault-demo's deposit) checks only pinned contracts, so it doesn't refuse.
const unpinned = (x?: PlannedPin) => !!x && x.stored?.found === false && x.check?.ok === false && x.check.code === 7003;
const broken = (x?: PlannedPin) => !!x && !unpinned(x) && ((x.stored?.found && !x.stored.matches) || x.check?.ok === false);

function CheckBadge({ c }: { c?: CheckResult }) {
  if (!c) return null;
  return c.ok
    ? <span className="badge b-ok">check ok</span>
    : <span className={`badge ${c.code === 7003 ? 'b-warn' : 'b-bad'}`}>check refused {c.code ? `#${c.code}` : ''} {c.name ?? ''}</span>;
}

function StoredBadge({ x }: { x: PlannedPin }) {
  if (!x.stored) return null;
  if (!x.stored.found) return <span className="badge b-warn">not pinned</span>;
  return x.stored.matches ? <span className="badge b-ok">✓ pin matches</span> : <span className="badge b-bad">✗ changed since pinned</span>;
}

/** Text with the part after the first difference from `other` marked. */
function Diff({ text, other }: { text: string; other?: string }) {
  if (!other || other === text) return <>{text}</>;
  let i = 0;
  while (i < text.length && i < other.length && text[i] === other[i]) i++;
  return <>{text.slice(0, i)}<mark>{text.slice(i)}</mark></>;
}

function Tree({ data, labels, net }: { data: PinsData; labels: Record<string, string>; net: Net }) {
  const rows = depTreeRows(data.plan);
  if (rows.length < 2) return null;
  const t = data.plan.tree!;
  const pinOf = new Map(data.plan.pins.map((x) => [x.dep, x]));
  const bad = new Set<string>(); const path = new Set<string>();
  for (const x of data.plan.pins) if (broken(x)) { bad.add(x.dep); x.path.slice(0, -1).forEach((a) => path.add(a)); }
  path.add(data.plan.input);
  if (!bad.size) path.clear();
  return (
    <>
      <h2>Dependency tree</h2>
      <p className="small muted">Contract addresses in instance storage, followed through each dependency&apos;s own storage (up to {t.maxDepth} levels).
        A <b>direct</b> dependency is stored by this contract; an <b>indirect</b> one is stored by a dependency. An upgrade of an indirect one changes
        this contract&apos;s calls even when the dependency it calls is unchanged, so pin it too and guard with <code>require_pinned</code>.</p>
      <div className="card tree scroll">
        {rows.map((r, i) => {
          const x = pinOf.get(r.address);
          const cls = r.revisit ? '' : bad.has(r.address) ? 'broken' : path.has(r.address) ? 'onpath' : '';
          return (
            <div key={i} className={`tr ${cls}`}>
              <span className="pre">{r.prefix}</span>
              <Addr a={r.address} net={net} label={labels[r.address]} />
              {r.via === null ? <span className="badge b-accent">input</span>
                : r.revisit ? <span className="badge b-out">{r.revisit.cycle ? 'cycle: ' : ''}listed above</span>
                : <>
                    <span className={`badge ${r.via === 'indirect' ? 'b-warn' : 'b-out'}`}>{r.via}</span>
                    <span className="badge b-out">{r.pin}</span>
                    {x && <StoredBadge x={x} />}
                    {x && <CheckBadge c={x.check} />}
                    {r.setters?.length ? <span className="badge b-warn" title="May switch to a different contract without a code change. On-chain pins don't see that; the baseline check (CLI or GitHub Action) catches it when it runs.">{r.setters.join(', ')}: may re-point</span> : null}
                    {r.depthLimited ? <span className="badge b-grey">depth limit: not followed</span> : null}
                  </>}
            </div>
          );
        })}
        <div className="legend">
          <span className="badge b-out">direct</span>stored by this contract
          <span className="badge b-warn" style={{ marginLeft: 10 }}>indirect</span>stored by a dependency
          <span className="badge b-out" style={{ marginLeft: 10 }}>Code</span>pins the Wasm hash
          <span className="badge b-out" style={{ marginLeft: 10 }}>Sac</span>pins an asset&apos;s admin + admin code
          {bad.size > 0 && <><span className="badge b-bad" style={{ marginLeft: 10 }}>red</span>changed, and the path it breaks</>}
        </div>
      </div>
    </>
  );
}

/** Who can change the pins, the notice period, and what is queued right now. */
function Governance({ data, labels, net }: { data: PinsData; labels: Record<string, string>; net: Net }) {
  const p = data.plan;
  if (p.config === undefined) return null;
  const queued = p.pins.filter((x) => x.stored?.found && x.stored.next);
  return (
    <>
      <h2>Governance and notice period</h2>
      <div className="card">
        {p.config ? <div className="grid2">
          <div><div className="k small muted">Governance (can pin, re-pin, unpin, retire)</div>
            <Addr a={p.config.governance} net={net} label={labels[p.config.governance]} /></div>
          <div><div className="k small muted">Delay before any re-pin or retire takes effect</div>
            <b>{durationText(p.config.delay)}</b> <span className="small muted">({p.config.delay} s, fixed at init)</span></div>
        </div> : <p className="small warn" style={{ margin: 0 }}>Governance and delay couldn&apos;t be read.</p>}
        <div style={{ marginTop: 10 }}>
          <div className="k small muted">Queued changes</div>
          {queued.length === 0 ? <span className="badge b-ok">none queued</span>
            : <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{queued.map((x) => (
                <li key={x.dep} className="small"><Addr a={x.dep} net={net} label={labels[x.dep]} />:{' '}
                  <span style={{ wordBreak: 'break-all' }} suppressHydrationWarning>{x.stored ? queuedText(x.stored) : ''}</span></li>))}</ul>}
        </div>
        <p className="small muted" style={{ marginBottom: 0 }}>A queued change is visible here for the whole delay before it can take effect: that is the window to review it, or to leave.</p>
      </div>
    </>
  );
}

/** Enforce / warn badge for a stored pin (nothing for libraries from before warn mode). */
function ModeBadge({ x }: { x: PlannedPin }) {
  const t = x.stored ? modeText(x.stored) : null;
  if (!t) return null;
  const warn = t.startsWith('mode: warn');
  return <span className={`badge ${warn ? 'b-warn' : 'b-out'}`} title={t.replace(/^mode: /, '')} suppressHydrationWarning>{warn ? 'warn mode' : t.includes('switching') ? 'enforce → warn queued' : 'enforce'}</span>;
}

function PinCard({ x, labels, net }: { x: PlannedPin; labels: Record<string, string>; net: Net }) {
  const isBad = broken(x);
  const mode = x.stored ? modeText(x.stored) : null;
  const live = pinText(liveValue(x));
  const stored = x.stored?.found ? pinText(x.stored.value) : undefined;
  return (
    <div className={`card ${x.stored ? (isBad ? 'bad-card' : unpinned(x) ? 'warn-card' : 'ok-card') : ''}`} style={{ marginBottom: 12 }}>
      <div className="row" style={{ justifyContent: 'space-between', gap: 8 }}>
        <div className="row" style={{ gap: 8 }}>
          <Addr a={x.dep} net={net} label={labels[x.dep] ?? (x.pin === 'Sac' && x.asset ? x.asset.split(':')[0] : undefined)} />
          <span className={`badge ${x.via === 'indirect' ? 'b-warn' : 'b-out'}`}>{x.via ?? 'direct'}</span>
          <span className="badge b-out">{x.pin}</span>
        </div>
        <div className="row" style={{ gap: 4 }}><StoredBadge x={x} /><ModeBadge x={x} /><CheckBadge c={x.check} /></div>
      </div>
      {x.via === 'indirect' && <div className="small muted" style={{ marginTop: 6 }}>
        Called by {x.path.slice(1, -1).map((a, i) => <span key={a}>{i ? ' → ' : ''}<Addr a={a} net={net} label={labels[a]} /></span>)}, not by this contract.</div>}
      <div className="hashes">
        {x.stored && <div className="hashbox">
          <div className="k">Stored pin (get_pin)</div>
          <div className="v">{stored ? <Diff text={stored} other={live} /> : <span className="warn">none stored</span>}</div>
          {x.stored.found && (!x.stored.active || x.stored.queued || x.stored.next) && <div style={{ marginTop: 6 }}>
            {!x.stored.active && <span className="badge b-warn">{x.stored.status ?? 'unpinned'}</span>}
            {x.stored.next ? <div className="small" style={{ marginTop: 4, wordBreak: 'break-all' }} suppressHydrationWarning>{queuedText(x.stored)}</div>
              : x.stored.queued && <span className="badge b-out">re-pin queued</span>}</div>}
        </div>}
        <div className="hashbox" style={x.stored ? undefined : { gridColumn: '1 / -1' }}>
          <div className="k">Live value (observed now)</div>
          <div className="v"><Diff text={live} other={stored} /></div>
        </div>
      </div>
      {mode && mode !== 'mode: enforce (a change refuses the call)' && <div className="small muted" style={{ marginTop: 8 }} suppressHydrationWarning>{mode.replace(/^mode: /, 'Mode: ')}.</div>}
      {isBad && mode?.startsWith('mode: warn') && x.check?.ok !== false && <div className="small warn" style={{ marginTop: 8 }}>
        Changed since pinned, but in warn mode: calls go through and each one emits a <code>PinlockMismatch</code> event.</div>}
      {unpinned(x) && <div className="small warn" style={{ marginTop: 8 }}>
        Not pinned, so nothing guards it: <code>check</code> on it refuses with #7003 NotPinned, but vault-demo&apos;s <code>deposit</code> uses <code>require_pinned</code>, which checks only pinned contracts, so deposits go through. Pin it to cover it.</div>}
      {isBad && x.check && !x.check.ok && <div className="small bad" style={{ marginTop: 8 }}>
        Calls that check this pin (in vault-demo, <code>deposit</code>) fail with #{x.check.code ?? '?'} {x.check.name ?? x.check.error}.</div>}
    </div>
  );
}

function UnreachedCard({ u, labels, net }: { u: UnreachedPin; labels: Record<string, string>; net: Net }) {
  return (
    <div className="card warn-card" style={{ marginBottom: 12 }}>
      <div className="row" style={{ justifyContent: 'space-between', gap: 8 }}>
        <div className="row" style={{ gap: 8 }}>
          <Addr a={u.dep} net={net} label={labels[u.dep]} />
          {u.value && <span className="badge b-out">{u.value.pin}</span>}
        </div>
        <div className="row" style={{ gap: 4 }}>
          <span className="badge b-warn">pinned, no longer reached</span>
          {u.status && u.status !== 'active' && <span className="badge b-out">{u.status}</span>}
          <CheckBadge c={u.check} />
        </div>
      </div>
      {u.value && <div className="hashes"><div className="hashbox"><div className="k">Stored pin (get_pin)</div><div className="v">{pinText(u.value)}</div></div></div>}
      <div className="small warn" style={{ marginTop: 8 }}>{UNREACHED_NOTE}</div>
    </div>
  );
}

export function PinsView({ data, labels = {} }: { data: PinsData; labels?: Record<string, string> }) {
  const p = data.plan;
  const net: Net = p.network === 'testnet' ? 'testnet' : 'mainnet';
  const nBad = p.pins.filter(broken).length;
  const nUnpinned = p.pins.filter(unpinned).length;
  return (
    <div>
      <div className="row" style={{ gap: 10, marginBottom: 4 }}>
        <h1 style={{ margin: 0 }}>Pins for</h1>
        <span className="title-addr"><Addr a={p.input} net={net} label={labels[p.input]} /></span>
      </div>
      <p className="muted small">{data.source === 'live' ? `Live from ${p.network} RPC` : `Recorded snapshot (${p.network})`} · ledger <b>{p.ledger}</b>
        {p.storedPins && <> · {nBad ? <span className="badge b-bad">{nBad} pin{nBad > 1 ? 's' : ''} changed</span> : <span className="badge b-ok">all pins match</span>}{nUnpinned > 0 && <> <span className="badge b-warn">{nUnpinned} not pinned</span></>}{p.unreached?.length ? <> <span className="badge b-warn">{p.unreached.length} pinned, no longer reached</span></> : null}</>}</p>
      <Governance data={data} labels={labels} net={net} />
      <Tree data={data} labels={labels} net={net} />
      <h2>Pins to set</h2>
      {p.pins.length === 0 && <p>No pinnable dependencies found.</p>}
      {p.pins.map((x) => <PinCard key={x.dep} x={x} labels={labels} net={net} />)}
      <p className="small muted">Set them with <code>pin(dep)</code>, which reads the live state on-chain. Then compare <code>get_pin(dep)</code> with these values, or pass them to <code>queue_repin(dep, expected)</code>.</p>
      {p.unreached && p.unreached.length > 0 && <>
        <h2>Pinned, no longer reached</h2>
        <p className="small muted">In the contract&apos;s pinned set, but no contract in the tree stores it any more.</p>
        {p.unreached.map((u) => <UnreachedCard key={u.dep} u={u} labels={labels} net={net} />)}
      </>}
      {p.notPinnable.length > 0 && <><h2>Not pinnable</h2>
        <div className="card"><ul style={{ margin: 0, paddingLeft: 18 }}>{p.notPinnable.map((n) => <li key={n.address} className="small"><Addr a={n.address} net={net} label={labels[n.address]} />: {n.reason}</li>)}</ul></div></>}
      {p.notCovered.length > 0 && <>
        <h2>Not covered by these pins</h2>
        <p className="small muted">Pinlock pins can&apos;t see these; Pinlock Scan shows them. Re-run it to see changes.</p>
        <div className="tablebox"><table className="t">
          <thead><tr><th>Role</th><th>Kind</th><th>Contract</th><th>Holder</th></tr></thead>
          <tbody>{p.notCovered.map((x, i) => <tr key={i}><td>{x.role}</td><td><span className="badge b-out">{x.kind}</span></td>
            <td><Addr a={x.at} net={net} label={labels[x.at]} /></td><td><Addr a={x.holder} net={net} label={labels[x.holder]} /></td></tr>)}</tbody>
        </table></div>
      </>}
      {p.notes.length > 0 && <><h2>Notes</h2><div className="card"><ul style={{ margin: 0, paddingLeft: 18 }}>{p.notes.map((n, i) => <li key={i} className="small">{n}</li>)}</ul></div></>}
    </div>
  );
}
