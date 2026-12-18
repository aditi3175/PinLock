// Plain-text rendering of a Resolution, for the CLI.
import { short } from './adapters.ts';
import type { Resolution } from './resolve.ts';
import { bySigner, UNPROVEN_NO_AUTH, type Proof } from './prove.ts';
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
