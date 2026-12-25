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

/** The power without its contract prefix ("admin contract: upgrade" -> "upgrade"), where the contract is shown next to it. */
const bare = (p: string) => p.replace(/^[^:]{1,40}: /, '');

const oneKeyRow = (x: PowerRow) => x.proven && (x.minKeys === undefined ? x.keys === '1 key' : x.minKeys === 1);

function ProofBadge({ status }: { status: string }) {
  // Plain words, as in the approved design; the full status is the cell's title.
  if (status === 'proven') return <span className="pv">proven</span>;
  if (status === 'proven: anyone can call') return <span className="pv bad">proven: anyone can call</span>;
  if (status.startsWith('protocol')) return <span className="pv">issuer flags</span>;
  return <span className="pv off">unproven</span>;
}

function CoverBadge({ x }: { x: PowerRow }) {
  // The reason (coverNote) is the cell's title.
  return <span className="pv">{x.covered ? 'yes' : x.coverNote.startsWith('depends') ? 'depends' : 'no'}</span>;
}

/** Key dots for a signer: filled = keys needed, outlined = the rest ("2 of 3 keys"), amber for "1 key". */
function KeyDots({ label }: { label: string }) {
  if (label === '1 key') return <span className="dots" aria-hidden="true"><i className="one" /></span>;
  const m = /^(\d+) of (\d+) keys/.exec(label);
  if (!m || +m[2] > 8) return null;
  return <span className="dots" aria-hidden="true">{Array.from({ length: +m[2] }, (_, i) => <i key={i} className={i < +m[1] ? 'on' : ''} />)}</span>;
}

/** Short keys label for a (proven) power on the map; the table has the full one. */
function MapKeys({ x }: { x: PowerRow }) {
  if (x.keys === CONTRACT_SIGNER) return <span className="mk">contract signer *</span>;
  const short = !x.keys.includes(' or ') && x.keys.length <= 18 ? x.keys : x.minKeys ? `${x.minKeys} key${x.minKeys > 1 ? 's' : ''}` : x.keys;
  return <span className={`mk${oneKeyRow(x) ? ' one' : ''}`}>{short}</span>;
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
  // Power map: where each power lives -> (the SAC's admin contract, when it has powers of its own) -> who signs.
  const adminAt = r.sac?.admin;
  const adminGroup = adminAt && r.nodes[adminAt]?.kind !== 'account' ? groups.find((g) => g.at === adminAt) : undefined;
  const left = groups.filter((g) => g !== adminGroup);
  const signers = [...new Set(data.table.filter((x) => x.proven).flatMap((x) => x.signers))];
  const signerLabel = (s: string) => data.keys[s]?.label ?? (s.startsWith('C') ? CONTRACT_SIGNER : '');
  let ni = 0; // stagger: map boxes pop in one after another
  const node = (g: { at: string; rows: PowerRow[] }) => (
    <div className="node" key={g.at} data-rv="pop" style={{ ['--i' as string]: Math.min(++ni, 8) }}>
      <div className="nk">{what(g.at)}</div>
      <div className="na"><Addr a={g.at} net={net} /></div>
      <ul>{g.rows.filter((x) => x.proven).map((x, i) => <li key={i}><span>{bare(x.power)}</span><MapKeys x={x} /></li>)}</ul>
      {g.rows.some((x) => !x.proven) && <div className="more">+ {g.rows.filter((x) => !x.proven).length} unproven (in the table)</div>}
    </div>
  );
  const link = (label: string) => <div className="link" aria-hidden="true" data-rv="left" style={{ ['--i' as string]: 4 }}><span>{label}</span><i /></div>;
  return (
    <div className="scanres">
      <section className="wrap scan-head" data-rv>
        <div>
          <p className="mono meta">
            {data.source === 'live' ? 'Live from mainnet RPC' : 'Recorded snapshot'} · ledger {r.ledger}
            {r.asset && <> · issuer <Addr a={r.asset.issuer} net={net} /></>}
          </p>
          <h2>{title ?? 'Contract'}</h2>
          {!title && <div className="title-addr"><Addr a={r.target} net={net} /></div>}
        </div>
        <p className="counts"><span className="c-ok">{proven} proven</span> · {data.table.length - proven} unproven{oneKey > 0 && <> · <span className="c-warn">{oneKey} need 1 on-chain key</span></>}</p>
      </section>

      {data.table.length > 0 && (
        <section className={`wrap scanmap${adminGroup ? ' three' : ''}${signers.length ? '' : ' nosig'}`} aria-label="Who controls what" data-rv style={{ ['--i' as string]: 1 }}>
          <div className="col">{left.map(node)}</div>
          {adminGroup && <>{link('admin')}<div className="col">{node(adminGroup)}</div></>}
          {signers.length > 0 && <>{link('signers')}
            <div className="col">{signers.map((s) => {
              const l = signerLabel(s);
              return (
                <div key={s} className={`node signer${l === '1 key' ? ' one' : ''}`} data-rv="pop" style={{ ['--i' as string]: Math.min(++ni, 9) }}>
                  <div className="nk">{l || 'signer'}</div>
                  <div className="na"><Addr a={s} net={net} /></div>
                  <KeyDots label={l} />
                </div>
              );
            })}</div>
          </>}
        </section>
      )}

      <section className="scan-sheet" id="sheet" data-sec>
        <div className="wrap">
          <IssuerNotes code={r.asset?.code} issuer={r.asset?.issuer} />

          <h2 data-rv="left">Who can do what</h2>
          <p className="small"><b>Look at:</b> Keys needed, Pin, and Functions checked.</p>
          <div className="tablebox" data-rv>
            <table className="t pt">
              <thead><tr><th>Power</th><th>On</th><th>Who must sign</th><th>Keys needed</th><th>Proof</th><th title="Covered by a Pinlock pin: would a protocol holding a Pinlock pin on this asset refuse calls after this power is used?">Pin</th></tr></thead>
              <tbody>
                {data.table.map((x, i) => (
                  <tr key={i}>
                    <td><b style={{ fontWeight: 700 }}>{bare(x.power)}</b>{!x.power.includes(x.fn) && <div className="sub mono">{x.fn}</div>}</td>
                    <td><div className="sub" style={{ marginTop: 0 }}>{what(x.at)}</div><Addr a={x.at} net={net} /></td>
                    <td>{x.signers.length ? x.signers.map((s) => <div key={s}><Addr a={s} net={net} /></div>) : <span className="faint">–</span>}</td>
                    <td><KeysBadge keys={x.keys} min={x.minKeys} /></td>
                    <td title={x.status}><ProofBadge status={x.status} /></td>
                    <td title={x.coverNote}><CoverBadge x={x} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="legend small">
            <p><b>Proven:</b> a simulation with recording auth succeeded and named exactly these signers. &quot;Unproven&quot; rows make no claim either way.</p>
            <p><b>Pin</b> (covered by a Pinlock pin): would a protocol holding a Pinlock pin on this asset (SAC admin address + admin code) refuse calls after this power is used?</p>
            <p><b>&quot;A or B&quot;</b> in Keys needed: different simulations succeeded with different signers; any one is enough.</p>
          </div>
          {data.table.some((x) => x.keys.includes(CONTRACT_SIGNER)) && <p className="small muted">{CONTRACT_SIGNER_NOTE}</p>}

          {data.checked && data.checked.length > 0 && <>
            <h2 data-rv="left">Functions checked</h2>
            <p className="small muted">The table only covers the functions Scan simulated. The others were not simulated, so a power under another name would not appear here.</p>
            <div className="tablebox" data-rv><table className="t">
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
            <h2 data-rv="left">Roles held in contract storage</h2>
            <p className="small muted">{ROLE_NOTE}. Changing who holds them changes neither code nor the SAC admin.</p>
            <div className="tablebox" data-rv><table className="t">
              <thead><tr><th>Role</th><th>Kind</th><th>Contract</th><th>Holder</th><th>Keys</th><th>Ledger</th></tr></thead>
              <tbody>{data.roles.map((x, i) => (
                <tr key={i}><td>{x.role}</td><td><span className="badge b-out">{x.kind}</span></td><td><Addr a={x.at} net={net} /></td><td><Addr a={x.holder} net={net} /></td>
                  <td>{data.keys[x.holder] ? <KeysBadge keys={data.keys[x.holder].label} /> : <span className="faint">{x.holderKind}</span>}</td><td className="mono tiny faint">{r.ledger}</td></tr>
              ))}</tbody>
            </table></div>
          </>}

          {r.notes.length > 0 && <><h2>Notes</h2><ul className="small notes">{r.notes.map((n, i) => <li key={i}>{n}</li>)}</ul></>}
        </div>
      </section>
    </div>
  );
}
