// Plain-text rendering of a Resolution, for the CLI.
import { short } from './adapters.ts';
import type { Resolution } from './resolve.ts';
import { bySigner, UNPROVEN_NO_AUTH, type FnCoverage, type Proof } from './prove.ts';
import type { KeyInfo } from './keys.ts';

function pad(s: string, n: number) { return s.length >= n ? s.slice(0, n - 1) + '…' : s.padEnd(n); }

export function renderText(r: Resolution, proofs?: Proof[], keys?: Record<string, KeyInfo>): string {
  const k = (a: string) => keys?.[a]?.label ?? (r.nodes[a]?.kind === 'contract' ? 'contract' : '');
  const out: string[] = [];
  const title = r.asset ? `${r.asset.code}:${short(r.asset.issuer)}` : short(r.target);
  out.push(`${title}  ·  ${r.network} ledger ${r.ledger}`);
  if (r.asset) {
    const f = r.asset.flags;
    const on = Object.entries(f).filter(([, v]) => v).map(([k]) => k);
    out.push(`issuer flags: ${on.length ? on.join(', ') : 'none'}`);
  }
  if (r.sac) out.push(`SAC ${r.sac.address}${r.sac.deployed ? '' : ' (not deployed)'}  admin → ${r.sac.admin ?? '-'}`);
  for (const n of Object.values(r.nodes)) {
    if (n.kind === 'contract' && n.adapters) out.push(`  contract ${short(n.address)} wasm ${n.wasmHash?.slice(0, 12)}… adapters: ${n.adapters.join(', ')}`);
  }
  out.push('');
  out.push(`${pad('ROLE', 26)}${pad('AT', 12)}${pad('HOLDER', 12)}${pad('KEYS', 18)}${pad('PINLOCK', 12)}POWERS`);
  const sorted = [...r.roles].sort((a, b) => a.depth - b.depth || a.at.localeCompare(b.at) || a.role.localeCompare(b.role));
  for (const x of sorted) {
    const indent = '  '.repeat(x.depth);
    const powers = x.powers.length
      ? `${x.powers.join(', ')}${x.powerBasis === 'name-match' ? ' (guessed from names)' : ''}`
      : '-';
    let keyCol = k(x.holder) || x.holderKind;
    const ki = keys?.[x.holder];
    // Issuer powers are classic ops: freezing a trustline checks the LOW threshold.
    if (x.role === 'issuer' && ki && ki.low.label !== ki.label) keyCol = `${ki.label}; freeze: ${ki.low.label}`;
    out.push(`${pad(indent + x.role, 26)}${pad(short(x.at), 12)}${pad(short(x.holder), 12)}${pad(keyCol, 18)}${pad(x.pinlock, 12)}${powers}`);
  }
  if (proofs) {
    out.push('', 'WHO CAN DO WHAT (proven by simulation with recording auth; nothing signed or sent)');
    for (const sg of bySigner(r, proofs)) {
      const kind = r.nodes[sg.signer]?.kind ?? (sg.signer === 'source' ? 'tx source' : '?');
      out.push(`  ${short(sg.signer)} (${keys?.[sg.signer] ? `account · ${keys[sg.signer].label}` : kind})`);
      if (sg.roles.length) out.push(`      holds: ${sg.roles.join(', ')}`);
      out.push(`      can call: ${sg.canCall.map((c) => `${short(c.at)}.${c.fn}`).join(', ')}`);
    }
    out.push('', 'Every simulation:');
    for (const p of proofs) {
      const where = `${short(p.at)}.${p.fn}`;
      if (p.status === 'needs-signers') out.push(`  ok   ${pad(where, 40)}needs: ${p.signers.map(short).join(' + ')}`);
      else if (p.status === 'open') out.push(`  OPEN ${pad(where, 40)}anyone can call (zero signers with placeholder and realistic args)`);
      else if (p.status === 'unproven-no-auth') out.push(`  ??   ${pad(where, 40)}${UNPROVEN_NO_AUTH}`);
      else if (p.skipped) out.push(`  --   ${pad(where, 40)}not tried: ${p.skipped}`);
      else out.push(`  ??   ${pad(where, 40)}not proven: ${p.attempts.at(-1)?.error ?? 'no attempt'}`);
    }
  }
  if (r.notes.length) {
    out.push('', 'Notes:');
    for (const n of r.notes) out.push(`  - ${n}`);
  }
  return out.join('\n');
}

// ---------------------------------------------------------------- the table

import { CONTRACT_SIGNER, CONTRACT_SIGNER_NOTE, type PowerRow } from './table.ts';
import type { RoleWatch } from './roles.ts';
import type { PinPlan, PinValue, StoredPin } from './pinplan.ts';
import { parentOf } from './deptree.ts';

/** Shown for pins in the pinned set that the dependency tree no longer reaches. */
export const UNREACHED_NOTE = 'Still checked by require_pinned. If it was replaced (re-point) or is no longer used, review it; to stop checking it, use queue_retire → retire after the delay.';

/**
 * One readable table: power · who must sign · keys · proven/unproven ·
 * covered by a Pinlock pin · ledger. Long reasons go to numbered notes.
 */
export function renderTable(r: Resolution, rows: PowerRow[], roleRows: RoleWatch[] = [], checked: FnCoverage[] = []): string {
  const out: string[] = [];
  const title = r.asset ? `${r.asset.code} (${short(r.asset.issuer)})` : short(r.target);
  out.push(`${title} · ${r.network} · resolved at ledger ${r.ledger}`);
  if (r.sac) out.push(`SAC ${r.sac.address} · admin ${r.sac.admin ?? '-'}`);
  out.push('');

  const notes: string[] = [];
  const note = (s: string) => { let i = notes.indexOf(s); if (i < 0) { notes.push(s); i = notes.length - 1; } return `[${i + 1}]`; };
  const covers: string[] = [];
  const cover = (s: string) => { let i = covers.indexOf(s); if (i < 0) { covers.push(s); i = covers.length - 1; } return String.fromCharCode(97 + i); };

  out.push(`${pad('POWER', 42)}${pad('WHO MUST SIGN', 15)}${pad('KEYS NEEDED', 22)}${pad('PROOF', 15)}${pad('PIN', 9)}LEDGER`);
  out.push('-'.repeat(42 + 15 + 22 + 15 + 9 + 9));
  for (const x of rows) {
    const who = x.signers.length ? x.signers.map(short).join('+') : '-';
    const proof = x.proven ? (x.status === 'proven' ? 'proven' : x.status.startsWith('protocol') ? 'issuer flags' : 'proven: open') : `unproven ${note(x.status)}`;
    const pin = `${x.covered ? 'yes' : x.coverNote.startsWith('depends') ? '?' : 'no'} (${cover(x.coverNote)})`;
    out.push(`${pad(x.power, 42)}${pad(who, 15)}${pad(x.keys, 22)}${pad(proof, 15)}${pad(pin, 9)}${x.ledger}`);
  }
  out.push('');
  out.push('PIN column: would a protocol holding a Pinlock Sac pin on this asset refuse calls after the power is used?');
  covers.forEach((c, i) => out.push(`  (${String.fromCharCode(97 + i)}) ${c}`));
  if (notes.length) {
    out.push('', 'Unproven rows (no claim is made about them):');
    notes.forEach((n, i) => out.push(`  [${i + 1}] ${n}`));
  }
  if (roleRows.length) {
    out.push('', `ROLES HELD IN CONTRACT STORAGE: ${ROLE_NOTE_TEXT}`);
    for (const x of roleRows) out.push(`  ${pad(x.role, 28)}${pad(x.kind, 13)}at ${pad(short(x.at), 11)} held by ${short(x.holder)}  (ledger ${r.ledger})`);
  }
  if (checked.length) {
    out.push('', 'FUNCTIONS CHECKED (simulated) per contract. The others were not:');
    for (const c of checked) {
      const name = c.kind === 'sac' ? `SAC ${short(c.at)}` : short(c.at);
      out.push(`  ${pad(name, 16)}checked: ${c.checked.join(', ') || 'none'}`);
      if (c.notCheckedPower.length) out.push(`  ${pad('', 16)}not simulated, looks like a power (${c.notCheckedPower.length}): ${c.notCheckedPower.join(', ')}`);
      out.push(`  ${pad('', 16)}not simulated, other / read-only (${c.notCheckedOther.length}): ${c.notCheckedOther.join(', ') || 'none'}`);
    }
    for (const n of [...new Set(checked.map((c) => c.note))]) out.push(`  ${n}`);
  }
  if (rows.some((x) => x.keys.includes(CONTRACT_SIGNER))) {
    out.push('', CONTRACT_SIGNER_NOTE);
  }
  if (rows.some((x) => x.keys.includes(' or '))) {
    out.push('', '"A or B" in KEYS NEEDED: different simulations succeeded with different signers; any one of them is enough, so the fewest keys is the smallest of those.');
  }
  out.push('', 'Read-only: every "proven" row is a simulation with recording auth against the network. Nothing was signed or sent.',
    '"1 key" means one on-chain signature is enough. It says nothing about how that key is held, and may be by design.');
  if (r.notes.length) { out.push('', 'Notes:'); for (const n of r.notes) out.push(`  - ${n}`); }
  return out.join('\n');
}

const ROLE_NOTE_TEXT = "Pinlock pins can't see these; Pinlock Scan shows them (re-run it to see changes)";

function pinValueText(v: PinValue): string {
  if (v.pin === 'Code') return `Code(${v.hash})`;
  const e = v.adminExec.kind === 'wasm' ? `Wasm(${v.adminExec.hash})` : v.adminExec.kind === 'account' ? 'Account' : 'Missing';
  return `Sac(admin = ${v.admin}, admin_exec = ${e})`;
}

function storedText(s: StoredPin): string {
  if (!s.found) return 'none';
  const status = s.status ?? (s.active ? 'active' : 'unpinned');
  const flags = [status === 'active' ? '' : status, !s.next && s.queued ? 're-pin queued' : ''].filter(Boolean).join(', ');
  return `${s.matches ? 'MATCHES live' : 'MISMATCH with live'}: ${pinValueText(s.value)}${flags ? ` (${flags})` : ''}`;
}

/** "1 day", "2 h", "45 min", "30 s". */
export function durationText(secs: number): string {
  const s = Math.abs(Math.round(secs));
  if (s >= 86_400 && s % 3_600 === 0 && s % 86_400 === 0) return `${s / 86_400} day${s === 86_400 ? '' : 's'}`;
  if (s >= 86_400) return `${(s / 86_400).toFixed(1)} days`;
  if (s >= 3_600) return `${+(s / 3_600).toFixed(1)} h`;
  if (s >= 60) return `${Math.round(s / 60)} min`;
  return `${s} s`;
}

/** Due time of a queued change: UTC date and how far away it is from `now` (unix seconds). */
export function dueText(eta: number, now = Date.now() / 1000): string {
  const at = new Date(eta * 1000).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
  return eta > now ? `${at} (in ${durationText(eta - now)})` : `${at} (due now: the delay has passed)`;
}

/** The queued change on a stored pin, as one line, or null. */
export function queuedText(s: StoredPin, now?: number): string | null {
  if (!s.found || !s.next) return null;
  if (s.next.kind === 'retire') return `retire queued, due ${dueText(s.next.eta, now)}`;
  return `re-pin queued to ${s.next.value ? pinValueText(s.next.value) : '(unreadable value)'}, due ${dueText(s.next.eta, now)}`;
}

/** A stored pin's mode, as one line, or null when the library predates warn mode (it always enforces). */
export function modeText(s: StoredPin, now = Date.now() / 1000): string | null {
  if (!s.found || !s.mode) return null;
  const warn = 'warn (a change is reported as a PinlockMismatch event; calls go through)';
  if (s.mode.kind === 'enforce') return 'mode: enforce (a change refuses the call)';
  if (s.mode.kind === 'warn' || s.mode.eta <= now) return `mode: ${warn}`;
  return `mode: enforce, switching to warn on ${dueText(s.mode.eta, now)}`;
}

/** Governance and delay line for a contract that uses Pinlock. */
export function configText(p: PinPlan): string | null {
  if (p.config === undefined) return null;
  if (!p.config) return 'Pinlock config: not readable (governance and delay unknown)';
  return `Pinlock config: governance ${p.config.governance} · delay ${durationText(p.config.delay)} (${p.config.delay} s) for any re-pin or retire`;
}

/** One row of the dependency tree, ready to draw: `prefix` holds the tree lines (├─ └─ │). */
export interface DepTreeRow {
  prefix: string;
  address: string;
  /** null for the input row. */
  via: 'direct' | 'indirect' | null;
  /** 'Code' / 'Sac' when pinnable, else the node kind (missing, unread). */
  pin: string;
  setters?: string[];
  depthLimited: boolean;
  /** Set when this row points back to an address listed earlier. */
  revisit?: { cycle: boolean };
}

/** Rows of the dependency tree, depth-first, children under the contract that stores them. */
export function depTreeRows(p: PinPlan): DepTreeRow[] {
  const t = p.tree;
  if (!t) return [];
  const kids = new Map<string, string[]>();
  for (const n of t.nodes.slice(1)) {
    const parent = parentOf(n)!;
    kids.set(parent, [...(kids.get(parent) ?? []), n.address]);
  }
  const byAddr = new Map(t.nodes.map((n) => [n.address, n]));
  const pinOf = new Map(p.pins.map((x) => [x.dep, x.pin]));
  const rows: DepTreeRow[] = [{ prefix: '', address: t.input, via: null, pin: 'input', depthLimited: false }];
  const walk = (addr: string, prefix: string) => {
    const lines = [
      ...(kids.get(addr) ?? []).map((c) => ({ c, rev: null as null | boolean })),
      ...t.revisits.filter((r) => r.from === addr).map((r) => ({ c: r.to, rev: r.cycle })),
    ];
    lines.forEach(({ c, rev }, i) => {
      const last = i === lines.length - 1;
      const n = byAddr.get(c)!;
      rows.push({
        prefix: prefix + (last ? '└─ ' : '├─ '), address: c, via: n.depth > 1 ? 'indirect' : 'direct',
        pin: pinOf.get(c) ?? n.kind, setters: rev === null ? n.setters : undefined,
        depthLimited: rev === null && t.depthLimited.includes(c), ...(rev !== null ? { revisit: { cycle: rev } } : {}),
      });
      if (rev === null) walk(c, prefix + (last ? '   ' : '│  '));
    });
  };
  walk(t.input, '');
  return rows;
}

/** Indented dependency tree as text lines. */
export function renderDepTree(p: PinPlan): string[] {
  const rows = depTreeRows(p);
  if (!rows.length) return [];
  const out = [`Dependency tree (contract addresses in instance storage, up to ${p.tree!.maxDepth} levels):`];
  for (const r of rows) {
    const label = r.via === null ? '(input)'
      : r.revisit ? `(${r.revisit.cycle ? 'cycle: ' : ''}listed above)`
      : `${r.via === 'indirect' ? 'indirect' : 'direct  '}  ${r.pin}`
        + (r.setters?.length ? `  ⚠ ${r.setters.join(', ')}: may re-point` : '')
        + (r.depthLimited ? '  (depth limit: not followed)' : '');
    out.push(`  ${r.prefix}${r.address}  ${label}`);
  }
  return [...out, ''];
}

export function renderPinPlan(p: PinPlan): string {
  const out: string[] = [`Pins for ${p.input} · ${p.network} · ledger ${p.ledger}`, ''];
  const cfg = configText(p);
  if (cfg) {
    const queued = p.pins.filter((x) => x.stored?.found && x.stored.next).length;
    out.push(cfg, `Queued changes: ${queued ? `${queued} (see below)` : 'none'}`, '');
  }
  out.push(...renderDepTree(p));
  if (!p.pins.length) out.push('  (no pinnable dependencies found)');
  for (const x of p.pins) {
    if (x.via === 'indirect') out.push(`  [indirect, via ${x.path.slice(1, -1).map(short).join(' -> ')}]`);
    if (x.pin === 'Code') out.push(`  ${x.dep}\n      Code(${x.hash})`);
    else {
      const exec = x.adminExec.kind === 'wasm' ? `Wasm(${x.adminExec.hash})` : x.adminExec.kind === 'account' ? 'Account' : 'Missing';
      out.push(`  ${x.dep}${x.asset ? `  (${x.asset.split(':')[0]})` : ''}\n      Sac(admin = ${x.admin}, admin_exec = ${exec})`);
    }
    if (x.stored) out.push(`      stored pin: ${storedText(x.stored)}`);
    const q = x.stored ? queuedText(x.stored) : null;
    if (q) out.push(`      ${q}`);
    const m = x.stored ? modeText(x.stored) : null;
    if (m) out.push(`      ${m}`);
    if (x.check) out.push(`      check(dep): ${x.check.ok ? 'ok' : `refused #${x.check.code ?? '?'}${x.check.name ? ` ${x.check.name}` : ''}`}`);
  }
  out.push('', 'Set them with pin(dep) (reads the live state), then compare get_pin(dep) with the values above.');
  if (p.unreached?.length) {
    out.push('', `PINNED, NO LONGER REACHED (${p.unreached.length}): in the pinned set, but not reached through storage any more.`, `  ${UNREACHED_NOTE}`);
    for (const u of p.unreached) {
      out.push(`  ${u.dep}${u.status && u.status !== 'active' ? `  (${u.status})` : ''}`);
      if (u.value) out.push(`      stored pin: ${pinValueText(u.value)}`);
      if (u.check) out.push(`      check(dep): ${u.check.ok ? 'ok' : `refused #${u.check.code ?? '?'}${u.check.name ? ` ${u.check.name}` : ''}`}`);
    }
  }
  if (p.notPinnable.length) {
    out.push('', 'Not pinnable:');
    for (const n of p.notPinnable) out.push(`  ${short(n.address)}  ${n.reason}`);
  }
  if (p.notCovered.length) {
    out.push('', `NOT COVERED by these pins: ${ROLE_NOTE_TEXT}`);
    for (const x of p.notCovered) out.push(`  ${pad(x.role, 28)}${pad(x.kind, 13)}at ${pad(short(x.at), 11)} held by ${short(x.holder)}`);
  }
  if (p.notes.length) { out.push('', 'Notes:'); for (const n of p.notes) out.push(`  - ${n}`); }
  return out.join('\n');
}
