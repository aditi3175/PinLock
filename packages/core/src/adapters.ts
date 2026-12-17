// Role discovery adapters. Each looks at one contract and returns raw role
// findings: (role name, holder address, how we found it). They are
// pattern-based, not issuer-based: they work on any contract that uses the
// same pattern, not just USDC/PYUSD/USDY.
//
//  - storage:        addresses held in instance storage (catches roles with
//                    no getter, e.g. asset G's Minters map)
//  - getters:        zero-argument functions that return an address,
//                    Option<address> or Vec<address> and look like role getters
//  - access-control: OpenZeppelin-style enumerable roles
//                    (get_existing_roles + get_role_member_count + get_role_member)
//
// Simulation is read-only, so calling getters is safe.

import type { ChainReader, CallArg, FnSpec, InstanceInfo } from './reader.ts';

export interface Finding {
  role: string;
  holder: string;
  source: string; // e.g. "storage:Owner", "getter:get_owner", "access-control:MINTER_ROLE"
}

export interface AdapterContext {
  id: string;
  instance: InstanceInfo;
  spec: FnSpec[];
  reader: ChainReader;
  notes: string[];
}

export interface Adapter {
  name: string;
  applies(ctx: AdapterContext): boolean;
  find(ctx: AdapterContext): Promise<Finding[]>;
}

const isAddr = (v: unknown): v is string =>
  typeof v === 'string' && v.length === 56 && (v[0] === 'G' || v[0] === 'C');

/** Keys/getters that hold addresses but are not roles (the asset itself, linked contracts). */
const NOT_A_ROLE = /metadata|assetinfo|asset|token|underlying|sac\b|^sac|wasm|contract_id|balance|allowance/i;

function labelKey(key: unknown): { label: string; addrs: string[] } {
  if (typeof key === 'string') return { label: key, addrs: [] };
  if (Array.isArray(key)) {
    const parts = key.filter((k) => !isAddr(k)).map((k) => (typeof k === 'object' ? JSON.stringify(k) : String(k)));
    return { label: parts.join('.') || 'key', addrs: key.filter(isAddr) };
  }
  if (key && typeof key === 'object') {
    const vals = Object.values(key as Record<string, unknown>);
    // e.g. { role: "blocklister" } -> "blocklister"
    if (vals.length === 1 && typeof vals[0] === 'string' && !isAddr(vals[0])) return { label: vals[0], addrs: [] };
    return { label: JSON.stringify(key), addrs: vals.filter(isAddr) };
  }
  return { label: String(key), addrs: [] };
}

export const storageAdapter: Adapter = {
  name: 'storage',
  applies: (ctx) => ctx.instance.storage.length > 0,
  async find(ctx) {
    const out: Finding[] = [];
    for (const { key, val } of ctx.instance.storage) {
      const { label, addrs } = labelKey(key);
      if (NOT_A_ROLE.test(label)) continue;
      // Address in the key: a member of a keyed set (e.g. Minters[addr]).
      for (const a of addrs) out.push({ role: label, holder: a, source: `storage:${label}` });
      // Address in the value.
      const vals = Array.isArray(val) ? val : [val];
      for (const v of vals) {
        if (!isAddr(v)) continue;
        const role = addrs.length ? `${label} (value)` : label;
        out.push({ role, holder: v, source: `storage:${label}` });
      }
    }
    return out;
  },
};

const ADDR_OUT = new Set(['address', 'option<address>', 'vec<address>']);

export const gettersAdapter: Adapter = {
  name: 'getters',
  applies: (ctx) => ctx.spec.some((f) => f.inputs.length === 0 && ADDR_OUT.has(f.output)),
  async find(ctx) {
    const out: Finding[] = [];
    for (const f of ctx.spec) {
      if (f.inputs.length !== 0 || !ADDR_OUT.has(f.output) || NOT_A_ROLE.test(f.name)) continue;
      const r = await ctx.reader.call(ctx.id, f.name);
      if (!r.ok) { ctx.notes.push(`${short(ctx.id)}.${f.name}() failed: ${r.error}`); continue; }
      const vals = Array.isArray(r.value) ? r.value : [r.value];
      for (const v of vals) if (isAddr(v)) out.push({ role: f.name.replace(/^get_/, ''), holder: v, source: `getter:${f.name}` });
    }
    return out;
  },
};

const has = (spec: FnSpec[], n: string) => spec.find((f) => f.name === n);

function roleArg(f: FnSpec | undefined, role: unknown): CallArg {
  const t = f?.inputs[0]?.type ?? 'scSpecTypeSymbol';
  if (t === 'scSpecTypeString') return { t: 'string', v: String(role) };
  return { t: 'symbol', v: String(role) };
}

export const accessControlAdapter: Adapter = {
  name: 'access-control',
  applies: (ctx) => !!(has(ctx.spec, 'get_role_member') && has(ctx.spec, 'get_role_member_count')),
  async find(ctx) {
    const out: Finding[] = [];
    if (!has(ctx.spec, 'get_existing_roles')) {
      ctx.notes.push(`${short(ctx.id)} has role-based access control, but role names can't be listed on-chain (no get_existing_roles).`);
      return out;
    }
    const roles = await ctx.reader.call(ctx.id, 'get_existing_roles');
    if (!roles.ok || !Array.isArray(roles.value)) { ctx.notes.push(`${short(ctx.id)}.get_existing_roles() failed`); return out; }
    const countFn = has(ctx.spec, 'get_role_member_count');
    const memberFn = has(ctx.spec, 'get_role_member');
    for (const role of roles.value) {
      const n = await ctx.reader.call(ctx.id, 'get_role_member_count', [roleArg(countFn, role)]);
      const count = n.ok ? Number(n.value) : 0;
      if (count > 20) ctx.notes.push(`${short(ctx.id)} role ${role} has ${count} members; listing the first 20.`);
      for (let i = 0; i < Math.min(count, 20); i++) {
        const m = await ctx.reader.call(ctx.id, 'get_role_member', [roleArg(memberFn, role), { t: 'u32', v: i }]);
        if (m.ok && isAddr(m.value)) out.push({ role: String(role), holder: m.value, source: `access-control:${role}` });
      }
    }
    return out;
  },
};

export const ADAPTERS: Adapter[] = [storageAdapter, gettersAdapter, accessControlAdapter];

export const short = (a: string) => (isAddr(a) ? `${a.slice(0, 4)}…${a.slice(-4)}` : a);
export { isAddr };
