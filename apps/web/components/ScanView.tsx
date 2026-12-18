'use client';
import { short } from '@pinlock/core/browser';
import type { ScanData } from '../lib/types';

const ROLE_NOTE = "Pinlock pins can't see these; Pinlock Scan watches them";

function proofCell(status: string, proven: boolean) {
  if (status === 'proven') return <span className="ok">proven</span>;
  if (status === 'proven: anyone can call') return <span className="bad">proven: anyone can call</span>;
  if (status.startsWith('protocol')) return <span className="ok">issuer flags</span>;
  return <span className="muted" title={status}>unproven<br /><span className="small">{status.replace(/^unproven: /, '')}</span></span>;
}

export function ScanView({ data }: { data: ScanData }) {
  const r = data.resolution;
  const title = r.asset ? `${r.asset.code}` : short(r.target);
  return (
    <div>
      <h1>{title}</h1>
      <p className="muted small">
        {data.source === 'live' ? 'Live from mainnet RPC' : 'Recorded snapshot'} · resolved at ledger <b>{r.ledger}</b>
        {r.asset && <> · issuer <span className="mono">{short(r.asset.issuer)}</span></>}
        {r.sac && <> · SAC <span className="mono">{short(r.sac.address)}</span> · admin <span className="mono">{r.sac.admin ? short(r.sac.admin) : '-'}</span></>}
      </p>

      <h2>Who can do what</h2>
      <div className="scroll">
        <table className="t">
          <thead><tr><th>Power</th><th>Who must sign</th><th>Keys needed</th><th>Proof</th><th>Covered by a Pinlock pin</th><th>Ledger</th></tr></thead>
          <tbody>
            {data.table.map((x, i) => (
              <tr key={i}>
                <td>{x.power}</td>
                <td className="mono">{x.signers.length ? x.signers.map(short).join(' + ') : '-'}</td>
                <td>{x.keys.replace(/^1 key$/, '1 on-chain key')}</td>
                <td>{proofCell(x.status, x.proven)}</td>
                <td title={x.coverNote}>{x.covered ? <span className="ok">yes</span> : x.coverNote.startsWith('depends') ? <span className="warn">depends</span> : 'no'}<br /><span className="small muted">{x.coverNote.replace(/^(yes|no|depends): /, '')}</span></td>
                <td className="mono small">{x.ledger}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="small muted">
        "Proven" = a simulation with recording auth succeeded and named exactly these signers. "Unproven" rows make no claim either way.
        "Covered by a Pinlock pin": would a protocol holding a Pinlock pin on this asset (SAC admin address + admin code) refuse calls after this power is used?
      </p>

      {data.roles.length > 0 && <>
        <h2>Roles held in contract storage</h2>
        <p className="small muted">{ROLE_NOTE}. Changing who holds them changes neither code nor the SAC admin.</p>
        <div className="scroll"><table className="t">
          <thead><tr><th>Role</th><th>Kind</th><th>Contract</th><th>Holder</th><th>Keys</th><th>Ledger</th></tr></thead>
          <tbody>{data.roles.map((x, i) => (
            <tr key={i}><td>{x.role}</td><td>{x.kind}</td><td className="mono">{short(x.at)}</td><td className="mono">{short(x.holder)}</td>
              <td>{data.keys[x.holder]?.label.replace(/^1 key$/, '1 on-chain key') ?? x.holderKind}</td><td className="mono small">{r.ledger}</td></tr>
          ))}</tbody>
        </table></div>
      </>}

      {r.notes.length > 0 && <><h2>Notes</h2><ul>{r.notes.map((n, i) => <li key={i} className="small">{n}</li>)}</ul></>}
    </div>
  );
}
