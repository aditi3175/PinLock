'use client';
import { depTreeRows, short } from '@pinlock/core/browser';
import type { CheckResult, PinValue, StoredPin } from '@pinlock/core/browser';
import type { PinsData } from '../lib/types';

function pinText(v: PinValue) {
  if (v.pin === 'Code') return `Code(${v.hash})`;
  const e = v.adminExec.kind === 'wasm' ? `Wasm(${v.adminExec.hash})` : v.adminExec.kind === 'account' ? 'Account' : 'Missing';
  return `Sac(admin = ${v.admin}, admin_exec = ${e})`;
}

function Stored({ s, check }: { s: StoredPin; check?: CheckResult }) {
  return (
    <div style={{ marginTop: 8 }}>
      <div className="small muted">Stored pin (<code>get_pin</code>)</div>
      {!s.found
        ? <div className="small warn">No pin stored for this dependency.</div>
        : <>
            <code>{pinText(s.value)}</code>
            <div className="small" style={{ marginTop: 4 }}>
              {s.matches
                ? <span className="chip ok">✓ matches live</span>
                : <span className="chip bad">✗ mismatch: changed since it was pinned</span>}
              {!s.active && <span className="chip warn">unpinned</span>}
              {s.queued && <span className="chip">re-pin queued</span>}
            </div>
          </>}
      {check && (
        <div className="small" style={{ marginTop: 4 }}>
          <code>check(dep)</code>:{' '}
          {check.ok
            ? <span className="ok">ok: calls go through</span>
            : <span className="bad">refused {check.code ? `#${check.code}` : ''} {check.name ?? check.error}: calls that check this pin (in vault-demo, <code>deposit</code>) fail</span>}
        </div>
      )}
    </div>
  );
}

function Tree({ data }: { data: PinsData }) {
  const rows = depTreeRows(data.plan);
  if (rows.length < 2) return null;
  const t = data.plan.tree!;
  return (
    <>
      <h2>Dependency tree</h2>
      <p className="small muted">Contract addresses in instance storage, followed through each dependency&apos;s own storage (up to {t.maxDepth} levels).
        A <b>direct</b> dependency is stored by this contract; an <b>indirect</b> one is stored by a dependency. An upgrade of an indirect one changes
        this contract&apos;s calls even when the dependency it calls is unchanged, so pin it too and guard with <code>require_pinned</code>.</p>
      <div className="card scroll" style={{ marginBottom: 10 }}>
        {rows.map((r, i) => (
          <div key={i} className="mono" style={{ whiteSpace: 'pre', lineHeight: 1.7 }}>
            <span className="muted">{r.prefix}</span>
            <a href={`/pins/?q=${r.address}`} title={r.address}>{r.address}</a>{'  '}
            {r.via === null ? <span className="chip">input</span>
              : r.revisit ? <span className="chip">{r.revisit.cycle ? 'cycle: ' : ''}listed above</span>
              : <>
                  <span className={`chip${r.via === 'indirect' ? ' warn' : ''}`}>{r.via}</span>
                  <span className="chip">{r.pin}</span>
                  {r.setters?.length ? <span className="chip warn" title="May switch to a different contract without a code change. Pins don't catch that; scan again after such a call.">{r.setters.join(', ')}: may re-point</span> : null}
                  {r.depthLimited ? <span className="chip">depth limit: not followed</span> : null}
                </>}
          </div>
        ))}
      </div>
    </>
  );
}

export function PinsView({ data }: { data: PinsData }) {
  const p = data.plan;
  return (
    <div>
      <h1>Pins for <span className="mono" style={{ fontSize: 22 }}>{p.input.length > 20 ? short(p.input) : p.input}</span></h1>
      <p className="muted small">{data.source === 'live' ? `Live from ${p.network} RPC` : `Recorded snapshot (${p.network})`} · ledger <b>{p.ledger}</b></p>
      <Tree data={data} />
      <h2>Pins to set</h2>
      {p.pins.length === 0 && <p>No pinnable dependencies found.</p>}
      {p.pins.map((x) => (
        <div className="card" key={x.dep} style={{ marginBottom: 10 }}>
          <h3 className="mono">{x.dep}{x.pin === 'Sac' && x.asset ? `  (${x.asset.split(':')[0]})` : ''}</h3>
          {x.via === 'indirect' && <div className="small" style={{ marginBottom: 6 }}><span className="chip warn">indirect</span>called by {x.path.slice(1, -1).map(short).join(' → ')}, not by this contract</div>}
          {x.stored && <div className="small muted">Live value (observed now)</div>}
          {x.pin === 'Code'
            ? <code>Code({x.hash})</code>
            : <code>Sac(admin = {x.admin}, admin_exec = {x.adminExec.kind === 'wasm' ? `Wasm(${x.adminExec.hash})` : x.adminExec.kind === 'account' ? 'Account' : 'Missing'})</code>}
          {x.stored && <Stored s={x.stored} check={x.check} />}
        </div>
      ))}
      <p className="small muted">Set them with <code>pin(dep)</code>, which reads the live state on-chain. Then compare <code>get_pin(dep)</code> with these values, or pass them to <code>queue_repin(dep, expected)</code>.</p>
      {p.notPinnable.length > 0 && <><h2>Not pinnable</h2><ul>{p.notPinnable.map((n) => <li key={n.address} className="small"><span className="mono">{short(n.address)}</span>: {n.reason}</li>)}</ul></>}
      {p.notCovered.length > 0 && <>
        <h2>Not covered by these pins</h2>
        <p className="small muted">Pinlock pins can't see these; Pinlock Scan watches them.</p>
        <div className="scroll"><table className="t">
          <thead><tr><th>Role</th><th>Kind</th><th>Contract</th><th>Holder</th></tr></thead>
          <tbody>{p.notCovered.map((x, i) => <tr key={i}><td>{x.role}</td><td>{x.kind}</td><td className="mono">{short(x.at)}</td><td className="mono">{short(x.holder)}</td></tr>)}</tbody>
        </table></div>
      </>}
      {p.notes.length > 0 && <><h2>Notes</h2><ul>{p.notes.map((n, i) => <li key={i} className="small">{n}</li>)}</ul></>}
    </div>
  );
}
