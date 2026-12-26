// resolve: asset -> SAC -> admin -> roles -> holders.
//
// Output is plain JSON. Every role row says where it lives, who holds it,
// how it was found, which powers it likely has (and on what basis), and
// whether the on-chain Pinlock library can see changes to it.
//
// "Powers" here are a first pass. Rows marked `name-match` are inferred from
// function names and must be confirmed by the `prove` step (simulation with
// recording auth) before anything is published.

import { Asset, Networks, StrKey } from '@stellar/stellar-sdk';
import { ADAPTERS, isAddr, short, type Finding } from './adapters.ts';
import { ALIASES } from './aliases.ts';
import type { AccountInfo, ChainReader, Executable, FnSpec } from './reader.ts';

export type Visibility = 'pinned' | 'not-visible';
export type PowerBasis = 'protocol' | 'issuer-flags' | 'name-match' | 'unknown';

export interface RoleRow {
  /** Contract (or account, for issuer rows) the role lives in. */
  at: string;
  role: string;
  holder: string;
  holderKind: 'account' | 'contract' | 'stellar_asset' | 'missing';
  sources: string[];
  powers: string[];
  powerBasis: PowerBasis;
  /** Can the Pinlock library see a change to this role? */
  pinlock: Visibility;
  /** 0 = asset level (issuer, SAC admin), 1 = inside the admin contract, 2 = one level further. */
  depth: number;
}

export interface NodeInfo {
  address: string;
  kind: 'account' | 'contract' | 'stellar_asset' | 'missing';
  wasmHash?: string;
  adapters?: string[];
  account?: AccountInfo;
}

export interface Resolution {
  input: string;
  network: string;
  ledger: number;
  asset?: {
    code: string;
    issuer: string;
    flags: { authRequired: boolean; authRevocable: boolean; authImmutable: boolean; clawbackEnabled: boolean };
  };
  sac?: { address: string; deployed: boolean; admin: string | null };
  target: string;
  nodes: Record<string, NodeInfo>;
  roles: RoleRow[];
  notes: string[];
}

export interface ResolveOptions {
  /** How many levels below the admin contract to inspect contract holders. Default 1. */
  maxDepth?: number;
  /** Cap on contracts inspected, to bound RPC use. Default 12. */
  maxContracts?: number;
}

// SAC admin powers are defined by the protocol's Stellar Asset Contract interface.
const SAC_ADMIN_POWERS = ['mint', 'clawback', 'set_authorized', 'set_admin'];

/** Function-name stems that suggest which functions a role gates. */
function inferPowers(role: string, spec: FnSpec[]): string[] {
  const r = role.toLowerCase().replace(/^get_/, '').replace(/_role$/, '').replace(/ \(value\)$/, '');
  const stems: string[] = [];
  if (/blocklist|blacklist/.test(r)) stems.push('blocklist', 'blacklist');
  if (/paus/.test(r)) stems.push('pause');
  if (/mint|supply|sc_address/.test(r)) stems.push('mint', 'minter', 'supply');
  if (/upgrad/.test(r)) stems.push('upgrade');
  if (/clawback/.test(r)) stems.push('clawback');
  if (/burn/.test(r)) stems.push('burn');
  if (/freez/.test(r)) stems.push('freeze');
  if (!stems.length) return [];
  return spec
    .map((f) => f.name)
    .filter((n) => stems.some((s) => n.includes(s)) && !/^(get_|is_|has_)/.test(n) && n !== 'paused');
}

/** Same role regardless of getter prefix or naming style: get_local_x == LocalX. */
function normRole(role: string): string {
  return role.replace(/^get_/i, '').toLowerCase().replace(/[^a-z0-9.]+/g, '');
}

/** A problem with what the user typed: the CLI prints the message, not a stack trace. */
export class InputError extends Error {}

function parseInput(input: string): { kind: 'asset'; code: string; issuer: string } | { kind: 'contract'; id: string } {
  if (/^(xlm|native)$/i.test(input)) {
    throw new InputError(`XLM is the native asset: it has no issuer and no admin, so there is nothing to scan for it. Its asset contract is ${Asset.native().contractId(Networks.PUBLIC)} (mainnet); pass a contract that uses it, or a token's CODE:ISSUER.`);
  }
  const alias = ALIASES[input.toUpperCase()];
  if (alias) return { kind: 'asset', ...alias };
  if (StrKey.isValidContract(input)) return { kind: 'contract', id: input };
  const m = /^([A-Za-z0-9]{1,12}):(G[A-Z2-7]{55})$/.exec(input);
  if (m && StrKey.isValidEd25519PublicKey(m[2])) return { kind: 'asset', code: m[1], issuer: m[2] };
  throw new InputError(`can't read "${input}": use CODE:ISSUER (e.g. USDY:GAJM…), a C… contract id (56 characters), or one of ${Object.keys(ALIASES).join(', ')}`);
}

export async function resolve(input: string, reader: ChainReader, opts: ResolveOptions = {}): Promise<Resolution> {
  const maxDepth = opts.maxDepth ?? 1;
  const maxContracts = opts.maxContracts ?? 12;
  const parsed = parseInput(input);
  const res: Resolution = {
    input, network: reader.net, ledger: 0, target: '', nodes: {}, roles: [], notes: [],
  };
  const inspected = new Set<string>();

  async function node(address: string): Promise<NodeInfo> {
    if (res.nodes[address]) return res.nodes[address];
    let n: NodeInfo;
    if (address.startsWith('G')) {
      const acct = await reader.account(address);
      n = acct ? { address, kind: 'account', account: acct } : { address, kind: 'missing' };
    } else {
      const inst = await reader.instance(address);
      n = !inst ? { address, kind: 'missing' }
        : inst.executable.kind === 'wasm' ? { address, kind: 'contract', wasmHash: inst.executable.hash }
        : { address, kind: 'stellar_asset' };
    }
    return (res.nodes[address] = n);
  }

  async function inspect(id: string, depth: number) {
    if (inspected.has(id) || inspected.size >= maxContracts) {
      if (!inspected.has(id)) res.notes.push(`Stopped at ${maxContracts} contracts; ${short(id)} not inspected.`);
      return;
    }
    inspected.add(id);
    const inst = await reader.instance(id);
    if (!inst || inst.executable.kind !== 'wasm') return;
    const spec = await reader.spec((inst.executable as Extract<Executable, { kind: 'wasm' }>).hash);
    const ctx = { id, instance: inst, spec, reader, notes: res.notes };
    const used: string[] = [];
    const findings: Finding[] = [];
    for (const a of ADAPTERS) {
      if (!a.applies(ctx)) continue;
      used.push(a.name);
      findings.push(...(await a.find(ctx)));
    }
    res.nodes[id] = { ...(await node(id)), adapters: used };

    // Merge findings for the same (role, holder) from different adapters.
    const merged = new Map<string, Finding & { sources: string[] }>();
    for (const f of findings) {
      const k = `${normRole(f.role)}|${f.holder}`;
      const m = merged.get(k);
      if (m) { if (!m.sources.includes(f.source)) m.sources.push(f.source); }
      else merged.set(k, { ...f, sources: [f.source] });
    }
    for (const f of merged.values()) {
      if (f.holder === id) continue; // self-references (e.g. current_contract) aren't roles
      const h = await node(f.holder);
      // An asset contract in a role slot is an asset reference (e.g. which
      // asset a minter may mint), not a party that can act.
      if (h.kind === 'stellar_asset') continue;
      const powers = inferPowers(f.role, spec);
      res.roles.push({
        at: id, role: f.role, holder: f.holder, holderKind: h.kind, sources: f.sources,
        powers, powerBasis: powers.length ? 'name-match' : 'unknown', pinlock: 'not-visible', depth,
      });
    }
    if (depth < maxDepth + 1) {
      for (const f of merged.values()) {
        const h = res.nodes[f.holder];
        if (h?.kind === 'contract' && f.holder !== id) await inspect(f.holder, depth + 1);
      }
    }
  }

  if (parsed.kind === 'asset') {
    const { code, issuer } = parsed;
    const sacId = new Asset(code, issuer).contractId(reader.passphrase);
    res.target = sacId;

    const issuerNode = await node(issuer);
    const flags = issuerNode.account?.flags ?? 0;
    res.asset = {
      code, issuer,
      flags: {
        authRequired: !!(flags & 1), authRevocable: !!(flags & 2),
        authImmutable: !!(flags & 4), clawbackEnabled: !!(flags & 8),
      },
    };
    if (issuerNode.kind === 'missing') res.notes.push(`Issuer account ${short(issuer)} not found.`);

    // Classic issuer powers act on trustlines directly. The SAC honours them,
    // and no contract pin can see them.
    const issuerPowers = ['mint (classic payment from issuer)'];
    if (res.asset.flags.authRequired) issuerPowers.push('approve new holders');
    if (res.asset.flags.authRevocable) issuerPowers.push('freeze trustlines (revoke authorization)');
    if (res.asset.flags.clawbackEnabled) issuerPowers.push('clawback (classic)');
    res.roles.push({
      at: issuer, role: 'issuer', holder: issuer, holderKind: issuerNode.kind, sources: ['account flags'],
      powers: issuerPowers, powerBasis: 'issuer-flags', pinlock: 'not-visible', depth: 0,
    });

    const sac = await reader.instance(sacId);
    let admin: string | null = null;
    if (sac) {
      for (const { key, val } of sac.storage) {
        if (Array.isArray(key) && key[0] === 'Admin' && isAddr(val)) admin = val;
      }
      res.nodes[sacId] = { address: sacId, kind: 'stellar_asset' };
    } else {
      res.notes.push('No Stellar Asset Contract is deployed for this asset; only classic issuer powers apply.');
    }
    res.sac = { address: sacId, deployed: !!sac, admin };

    if (admin) {
      const a = await node(admin);
      res.roles.push({
        at: sacId, role: 'SAC admin', holder: admin, holderKind: a.kind, sources: ['SAC instance storage: Admin'],
        powers: SAC_ADMIN_POWERS, powerBasis: 'protocol', pinlock: 'pinned', depth: 0,
      });
      if (admin === issuer) res.notes.push('SAC admin is the issuer account.');
      if (a.kind === 'contract') await inspect(admin, 1);
    }
  } else {
    res.target = parsed.id;
    const n = await node(parsed.id);
    if (n.kind === 'stellar_asset') {
      // A SAC records its asset as METADATA.name = "CODE:ISSUER": resolve that.
      const inst = await reader.instance(parsed.id);
      const meta = inst?.storage.find((e) => e.key === 'METADATA')?.val as { name?: string } | undefined;
      if (meta?.name && /^[A-Za-z0-9]{1,12}:G[A-Z2-7]{55}$/.test(meta.name)) {
        const r = await resolve(meta.name, reader, opts);
        r.input = input;
        r.notes.unshift(`${short(parsed.id)} is the Stellar Asset Contract for ${meta.name.split(':')[0]}.`);
        return r;
      }
      res.notes.push(meta?.name === 'native' ? 'This is the native XLM asset contract: it has no admin.' : 'Stellar Asset Contract whose asset could not be read.');
    } else if (n.kind === 'contract') {
      await inspect(parsed.id, 1);
    } else {
      res.notes.push('Contract not found.');
    }
  }

  res.ledger = reader.ledger();
  return res;
}
