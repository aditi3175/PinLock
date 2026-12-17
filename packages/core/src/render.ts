// Plain-text rendering of a Resolution, for the CLI.
import { short } from './adapters.ts';
import type { Resolution } from './resolve.ts';

function pad(s: string, n: number) { return s.length >= n ? s.slice(0, n - 1) + '…' : s.padEnd(n); }

export function renderText(r: Resolution): string {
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
  out.push(`${pad('ROLE', 26)}${pad('AT', 12)}${pad('HOLDER', 12)}${pad('KIND', 10)}${pad('PINLOCK', 12)}POWERS`);
  const sorted = [...r.roles].sort((a, b) => a.depth - b.depth || a.at.localeCompare(b.at) || a.role.localeCompare(b.role));
  for (const x of sorted) {
    const indent = '  '.repeat(x.depth);
    const powers = x.powers.length ? `${x.powers.join(', ')}${x.powerBasis === 'name-match' ? ' (by name, unproven)' : ''}` : '? (prove step)';
    out.push(`${pad(indent + x.role, 26)}${pad(short(x.at), 12)}${pad(short(x.holder), 12)}${pad(x.holderKind, 10)}${pad(x.pinlock, 12)}${powers}`);
  }
  if (r.notes.length) {
    out.push('', 'Notes:');
    for (const n of r.notes) out.push(`  - ${n}`);
  }
  return out.join('\n');
}
