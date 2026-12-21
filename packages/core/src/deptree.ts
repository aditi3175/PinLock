// deptree: the contracts a contract may reach, found by following contract
// addresses through instance storage, breadth-first.
//
//   input (A) stores B's address  -> B is a direct dependency   (depth 1)
//   B stores C's address          -> C is an indirect dependency (depth 2)
//
// An upgrade of C changes what a call to B does even though B's code hash did
// not change, so Pinlock users pin C too and guard with require_pinned.
//
// Limits (stated wherever the tree is shown):
//   - Only instance storage is read. An address passed as a call argument,
//     computed at runtime or kept in persistent/temporary storage is missed.
//   - An address in storage is not proof that it is called (over-pinning).
//   - Accounts (G…) are not followed; SACs are leaves (their admin is part of
//     the Sac pin itself).
//   - A middle contract with set_*/update_* functions may switch to a
//     different child without a code change. On-chain pins don't see that;
//     the baseline check (baseline.ts) compares stored addresses and does.

import { StrKey } from '@stellar/stellar-sdk';
import type { ChainReader } from './reader.ts';

export interface DepNode {
  address: string;
  /** 0 = the input, 1 = stored by the input, 2 = stored by a direct dependency, … */
  depth: number;
  /** Input … this node. */
  path: string[];
  kind: 'wasm' | 'sac' | 'missing' | 'unread';
  hash?: string;
  /** Contract addresses in its instance storage, in storage order (wasm only). */
  children: string[];
  /** Account addresses in its instance storage (wasm only). Not followed. */
  accounts: string[];
  /** Children were followed (false at the depth limit, for SACs, missing or unread nodes). */
  expanded: boolean;
  /** set_* / update_* functions on a middle contract: it may re-point a child without a code change. */
  setters?: string[];
  error?: string;
}

export interface DepTree {
  input: string;
  maxDepth: number;
  maxNodes: number;
  /** BFS order; nodes[0] is the input. Each address appears once. */
  nodes: DepNode[];
  /** Edges to an address already in the tree. `cycle` when it is an ancestor of `from`. */
  revisits: { from: string; to: string; cycle: boolean }[];
  /** Nodes with children that were not followed because of maxDepth. */
  depthLimited: string[];
  /** Child addresses not added because of maxNodes. */
  skipped: number;
}

export interface DepTreeOptions {
  /** Deepest level to list. Default 4. */
  maxDepth?: number;
  /** Most nodes to list, not counting the input. Default 32. */
  maxNodes?: number;
}

const SETTER = /^(set|update)_/;

async function read(reader: ChainReader, address: string, depth: number, path: string[]): Promise<DepNode> {
  const node: DepNode = { address, depth, path, kind: 'missing', children: [], accounts: [], expanded: false };
  let inst;
  try { inst = await reader.instance(address); }
  catch (e) { node.kind = 'unread'; node.error = (e as Error).message; return node; }
  if (!inst) return node;
  if (inst.executable.kind === 'stellar_asset') { node.kind = 'sac'; return node; }
  node.kind = 'wasm';
  node.hash = inst.executable.hash;
  const found = new Set<string>();
  const visit = (v: unknown): void => {
    if (typeof v === 'string') {
      if (StrKey.isValidContract(v) || StrKey.isValidEd25519PublicKey(v)) found.add(v);
    } else if (Array.isArray(v)) v.forEach(visit);
    else if (v && typeof v === 'object') Object.values(v).forEach(visit);
  };
  for (const e of inst.storage) { visit(e.key); visit(e.val); }
  found.delete(address);
  node.children = [...found].filter((a) => a.startsWith('C'));
  node.accounts = [...found].filter((a) => a.startsWith('G'));
  return node;
}

export async function deptree(input: string, reader: ChainReader, opts: DepTreeOptions = {}): Promise<DepTree> {
  const maxDepth = opts.maxDepth ?? 4;
  const maxNodes = opts.maxNodes ?? 32;
  const root = await read(reader, input, 0, [input]);
  const tree: DepTree = { input, maxDepth, maxNodes, nodes: [root], revisits: [], depthLimited: [], skipped: 0 };
  const seen = new Set([input]);
  const queue = [root];
  while (queue.length) {
    const n = queue.shift()!;
    if (n.kind !== 'wasm' || !n.children.length) continue;
    if (n.depth >= maxDepth) { tree.depthLimited.push(n.address); continue; }
    n.expanded = true;
    if (n.depth > 0) {
      try {
        const names = (await reader.spec(n.hash!)).map((f) => f.name).filter((x) => SETTER.test(x));
        if (names.length) n.setters = names;
      } catch { /* interface unreadable: no setter warning either way */ }
    }
    for (const c of n.children) {
      if (seen.has(c)) { tree.revisits.push({ from: n.address, to: c, cycle: n.path.includes(c) }); continue; }
      if (tree.nodes.length - 1 >= maxNodes) { tree.skipped++; continue; }
      seen.add(c);
      const child = await read(reader, c, n.depth + 1, [...n.path, c]);
      tree.nodes.push(child);
      queue.push(child);
    }
  }
  return tree;
}

/** Parent of a node in the tree (the contract whose storage holds it), or null for the input. */
export const parentOf = (n: DepNode): string | null => (n.path.length > 1 ? n.path[n.path.length - 2] : null);
