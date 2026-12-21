'use client';
import type { PowerRow } from '@pinlock/core/browser';
import type { ScanData } from '../lib/types';
import { Addr } from './Addr';
import { IssuerNotes } from './IssuerNotes';

const ROLE_NOTE = "Pinlock pins can't see these; Pinlock Scan shows them (re-run it to see changes)";

const CONTRACT_SIGNER = 'contract signer *'; // = CONTRACT_SIGNER in @pinlock/core
const CONTRACT_SIGNER_NOTE = "* contract signer: key count not provable. The signer is a contract, so how many keys stand behind it depends on that contract's own logic, which Scan doesn't prove.";

/** Amber when one on-chain key is enough (on any of the ways to authorise), neutral otherwise. */
function KeysBadge({ keys, min }: { keys: string; min?: number | null }) {
  if (keys === '1 key') return <span className="badge b-warn">1 on-chain key</span>;
  if (!keys || keys === '-') return <span className="faint">–</span>;
  if (keys === CONTRACT_SIGNER) return <span className="badge b-grey" title={CONTRACT_SIGNER_NOTE}>{keys}</span>;
  return <span className={`badge ${min === 1 ? 'b-warn' : 'b-out'}`} title={keys.includes(' or ') ? 'Different simulations succeeded with different signers; any one of them is enough.' : undefined}>{keys}</span>;
}

/** "Not simulated", split: names that look like a power first (highlighted), then the rest. */
function notSimulated(c: { notChecked: string[]; notCheckedPower?: string[]; notCheckedOther?: string[] }) {
  if (!c.notChecked.length) return '–';
  const power = c.notCheckedPower ?? [];
  const other = c.notCheckedOther ?? c.notChecked;
  return <>
    {power.length > 0 && <div><span className="badge b-warn">looks like a power ({power.length})</span> {power.join(', ')}</div>}
    <div className="faint">other / read-only ({other.length}): {other.join(', ') || 'none'}</div>
  </>;
}

const oneKeyRow = (x: PowerRow) => x.proven && (x.minKeys === undefined ? x.keys === '1 key' : x.minKeys === 1);

function ProofBadge({ status }: { status: string }) {
  if (status === 'proven') return <span className="badge b-accent">proven</span>;
  if (status === 'proven: anyone can call') return <span className="badge b-bad">proven: anyone can call</span>;
  if (status.startsWith('protocol')) return <span className="badge b-accent">issuer flags</span>;
  return <><span className="badge b-grey" title={status}>unproven</span><div className="sub">{status.replace(/^unproven: /, '')}</div></>;
}

function CoverBadge({ x }: { x: PowerRow }) {
  const note = x.coverNote.replace(/^(yes|no|depends): /, '');
  return <>{x.covered ? <span className="badge b-ok">yes</span> : x.coverNote.startsWith('depends') ? <span className="badge b-warn">depends</span> : <span className="badge b-out">no</span>}
    <div className="sub">{note}</div></>;
}

export function ScanView({ data }: { data: ScanData }) {
  const r = data.resolution;
  const net = r.network === 'testnet' ? 'testnet' : 'mainnet';
  const title = r.asset ? r.asset.code : null;
  const what = (a: string) => a === r.sac?.address ? 'asset contract (SAC)' : a === r.sac?.admin ? 'SAC admin' : a === r.asset?.issuer ? 'issuer account'
    : r.nodes[a]?.kind === 'account' ? 'account' : r.nodes[a]?.adapters?.length ? r.nodes[a].adapters!.join(', ') : 'contract';
  // Group rows by the contract (or account) the power lives on, in first-seen order.
  const groups: { at: string; rows: PowerRow[] }[] = [];
  for (const x of data.table) {
    const g = groups.find((y) => y.at === x.at);
    if (g) g.rows.push(x); else groups.push({ at: x.at, rows: [x] });
  }
  const oneKey = data.table.filter(oneKeyRow).length;
  const proven = data.table.filter((x) => x.proven).length;
  return (
    <div>
      <div className="row" style={{ gap: 10 }}>
        <h1 style={{ margin: 0 }}>{title ?? 'Contract'}</h1>
        {!title && <span className="title-addr"><Addr a={r.target} net={net} /></span>}
      </div>
      <p className="muted small" style={{ marginTop: 6 }}>
        {data.source === 'live' ? 'Live from mainnet RPC' : 'Recorded snapshot'} · resolved at ledger <b>{r.ledger}</b>
        {r.asset && <> · issuer <Addr a={r.asset.issuer} net={net} /></>}
        {r.sac && <> · SAC <Addr a={r.sac.address} net={net} /> · admin {r.sac.admin ? <Addr a={r.sac.admin} net={net} /> : '–'}</>}
      </p>
      <div className="row" style={{ gap: 6 }}>
        <span className="badge b-accent">{proven} proven</span>
        <span className="badge b-grey">{data.table.length - proven} unproven</span>
        {oneKey > 0 && <span className="badge b-warn">{oneKey} need 1 on-chain key</span>}
      </div>
      <IssuerNotes code={r.asset?.code} issuer={r.asset?.issuer} />

      <h2>Who can do what</h2>
      <p className="small" style={{ marginTop: 12 }}><b>Look at:</b> Keys needed, Pin, and Functions checked.</p>
      <div className="tablebox">
        <table className="t">
          <thead><tr><th>Power</th><th>Who must sign</th><th>Keys needed</th><th>Proof</th><th title="Covered by a Pinlock pin: would a protocol holding a Pinlock pin on this asset refuse calls after this power is used?">Pin</th><th>Ledger</th></tr></thead>
          <tbody>
            {groups.map((g) => [
              <tr key={`g-${g.at}`} className="group"><td colSpan={6}><Addr a={g.at} net={net} label={what(g.at)} /></td></tr>,
              ...g.rows.map((x, i) => (
                <tr key={`${g.at}-${i}`}>
                  <td><b style={{ fontWeight: 600 }}>{x.power}</b>{!x.power.includes(x.fn) && <div className="sub mono">{x.fn}</div>}</td>
                  <td>{x.signers.length ? x.signers.map((s) => <div key={s}><Addr a={s} net={net} /></div>) : <span className="faint">–</span>}</td>
                  <td><KeysBadge keys={x.keys} min={x.minKeys} /></td>
                  <td><ProofBadge status={x.status} /></td>
                  <td title={x.coverNote}><CoverBadge x={x} /></td>
                  <td className="mono tiny faint">{x.ledger}</td>
                </tr>
              )),
            ])}
          </tbody>
        </table>
      </div>
      <p className="small muted" style={{ marginTop: 10 }}>
        &quot;Proven&quot; = a simulation with recording auth succeeded and named exactly these signers. &quot;Unproven&quot; rows make no claim either way.
        &quot;Pin&quot; (covered by a Pinlock pin): would a protocol holding a Pinlock pin on this asset (SAC admin address + admin code) refuse calls after this power is used?
        &quot;A or B&quot; in Keys needed: different simulations succeeded with different signers; any one is enough.
      </p>
      {data.table.some((x) => x.keys.includes(CONTRACT_SIGNER)) && <p className="small muted">{CONTRACT_SIGNER_NOTE}</p>}

      {data.checked && data.checked.length > 0 && <>
        <h2>Functions checked</h2>
        <p className="small muted">The table only covers the functions Scan simulated. The others were not simulated, so a power under another name would not appear here.</p>
        <div className="tablebox"><table className="t">
          <thead><tr><th>Contract</th><th>Simulated</th><th>Not simulated</th></tr></thead>
          <tbody>{data.checked.map((c) => (
            <tr key={c.at}><td><Addr a={c.at} net={net} label={what(c.at)} /></td>
              <td className="mono tiny">{c.checked.join(', ') || '–'}</td>
              <td className="mono tiny">{notSimulated(c)}</td></tr>
          ))}</tbody>
        </table></div>
        {[...new Set(data.checked.map((c) => c.note))].map((n) => <p key={n} className="small muted">{n}</p>)}
      </>}

      {data.roles.length > 0 && <>
        <h2>Roles held in contract storage</h2>
        <p className="small muted">{ROLE_NOTE}. Changing who holds them changes neither code nor the SAC admin.</p>
        <div className="tablebox"><table className="t">
          <thead><tr><th>Role</th><th>Kind</th><th>Contract</th><th>Holder</th><th>Keys</th><th>Ledger</th></tr></thead>
          <tbody>{data.roles.map((x, i) => (
            <tr key={i}><td>{x.role}</td><td><span className="badge b-out">{x.kind}</span></td><td><Addr a={x.at} net={net} /></td><td><Addr a={x.holder} net={net} /></td>
              <td>{data.keys[x.holder] ? <KeysBadge keys={data.keys[x.holder].label} /> : <span className="faint">{x.holderKind}</span>}</td><td className="mono tiny faint">{r.ledger}</td></tr>
          ))}</tbody>
        </table></div>
      </>}

      {r.notes.length > 0 && <><h2>Notes</h2><div className="card"><ul style={{ margin: 0, paddingLeft: 18 }}>{r.notes.map((n, i) => <li key={i} className="small">{n}</li>)}</ul></div></>}
    </div>
  );
}
