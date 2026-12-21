// deptree + pinplan on deep dependencies (A -> B -> C -> …). Offline stub reader.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { StrKey } from '@stellar/stellar-sdk';
import { deptree, pinplan, renderPinPlan } from '../src/index.ts';
import type { CallArg, CallResult, ChainReader, FnSpec, InstanceInfo } from '../src/reader.ts';

const C = (n: number) => StrKey.encodeContract(Buffer.alloc(32, n));
const G = StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 200));
const H = (n: number) => n.toString(16).padStart(2, '0').repeat(32);

type Stub = { inst: Record<string, InstanceInfo | Error>; specs?: Record<string, string[]>; calls?: (id: string, fn: string, args: CallArg[]) => CallResult };
function stub({ inst, specs = {}, calls }: Stub): ChainReader & { reads: string[] } {
  const reads: string[] = [];
  return {
    reads, net: 'testnet', passphrase: 'x', ledger: () => 7,
    instance: async (id) => { reads.push(id); const v = inst[id]; if (v instanceof Error) throw v; return v ?? null; },
    spec: async (hash) => (specs[hash] ?? []).map((name): FnSpec => ({ name, inputs: [], output: 'other' })),
    account: async () => ({ flags: 0, thresholds: { master: 1, low: 0, med: 0, high: 0 }, signers: [] }) as never,
    call: async (id, fn, args = []) => calls?.(id, fn, args) ?? { ok: false, error: 'not stubbed' },
  };
}
const wasm = (n: number, ...stored: unknown[]): InstanceInfo => ({
  executable: { kind: 'wasm', hash: H(n) }, storage: stored.map((val, i) => ({ key: `K${i}`, val })),
});
const sac = (admin: string): InstanceInfo => ({
  executable: { kind: 'stellar_asset' }, storage: [{ key: 'METADATA', val: { name: 'PLD:' + admin } }, { key: ['Admin'], val: admin }],
});

describe('deptree', () => {
  // A -> B -> C -> D -> E -> F (F beyond depth 4)
  const chain = () => stub({
    inst: { [C(1)]: wasm(1, C(2), G), [C(2)]: wasm(2, C(3)), [C(3)]: wasm(3, C(4)), [C(4)]: wasm(4, C(5)), [C(5)]: wasm(5, C(6)), [C(6)]: wasm(6) },
  });

  it('follows storage 4 levels deep, records depth and path, stops at the limit', async () => {
    const r = chain();
    const t = await deptree(C(1), r);
    assert.deepEqual(t.nodes.map((n) => n.depth), [0, 1, 2, 3, 4]);
    assert.deepEqual(t.nodes[4].path, [C(1), C(2), C(3), C(4), C(5)]);
    assert.deepEqual(t.depthLimited, [C(5)]);
    assert.equal(t.nodes[4].expanded, false);
    assert.ok(!r.reads.includes(C(6)), 'did not read beyond the depth limit');
  });

  it('skips accounts (listed on the node, not followed)', async () => {
    const t = await deptree(C(1), chain());
    assert.deepEqual(t.nodes[0].accounts, [G]);
    assert.ok(t.nodes.every((n) => !n.address.startsWith('G')));
  });

  it('cycles: each contract once, the back-edge recorded as a cycle', async () => {
    const t = await deptree(C(1), stub({ inst: { [C(1)]: wasm(1, C(2)), [C(2)]: wasm(2, C(3)), [C(3)]: wasm(3, C(2), C(1)) } }));
    assert.deepEqual(t.nodes.map((n) => n.address), [C(1), C(2), C(3)]);
    assert.deepEqual(t.revisits, [{ from: C(3), to: C(2), cycle: true }, { from: C(3), to: C(1), cycle: true }]);
  });

  it('shared dependency (diamond) is listed once and is not a cycle', async () => {
    const t = await deptree(C(1), stub({ inst: { [C(1)]: wasm(1, C(2), C(3)), [C(2)]: wasm(2, C(4)), [C(3)]: wasm(3, C(4)), [C(4)]: wasm(4) } }));
    assert.equal(t.nodes.filter((n) => n.address === C(4)).length, 1);
    assert.deepEqual(t.revisits, [{ from: C(3), to: C(4), cycle: false }]);
  });

  it('SAC is a leaf; missing and unreadable contracts are marked', async () => {
    const t = await deptree(C(1), stub({ inst: { [C(1)]: wasm(1, C(2), C(3), C(4)), [C(2)]: sac(G), [C(4)]: new Error('rpc 503') } }));
    assert.deepEqual(t.nodes.slice(1).map((n) => n.kind), ['sac', 'missing', 'unread']);
    assert.equal(t.nodes[3].error, 'rpc 503');
  });

  it('maxNodes caps the reads and counts what was skipped', async () => {
    const many = Array.from({ length: 10 }, (_, i) => C(20 + i));
    const inst: Record<string, InstanceInfo> = { [C(1)]: wasm(1, ...many) };
    for (const a of many) inst[a] = wasm(9);
    const r = stub({ inst });
    const t = await deptree(C(1), r, { maxNodes: 4 });
    assert.equal(t.nodes.length, 5);
    assert.equal(t.skipped, 6);
    assert.equal(r.reads.length, 5);
  });

  it('flags set_*/update_* on middle contracts only', async () => {
    const t = await deptree(C(1), stub({
      inst: { [C(1)]: wasm(1, C(2)), [C(2)]: wasm(2, C(3)), [C(3)]: wasm(3) },
      specs: { [H(1)]: ['set_oracle'], [H(2)]: ['rate', 'set_source', 'update_fee', 'upgrade'], [H(3)]: ['set_x'] },
    }));
    assert.equal(t.nodes[0].setters, undefined, 'the input itself is not flagged');
    assert.deepEqual(t.nodes[1].setters, ['set_source', 'update_fee']);
    assert.equal(t.nodes[2].setters, undefined, 'leaves have no child to re-point');
  });
});

describe('pinplan on a deep dependency (testnet persistent_deep shape)', () => {
  const VAULT = C(1), TOKEN = C(2), RELAY = C(3), SOURCE = C(4);
  const reader = () => stub({
    inst: { [VAULT]: wasm(1, TOKEN, RELAY), [TOKEN]: sac(G), [RELAY]: wasm(2, SOURCE), [SOURCE]: wasm(5) },
    specs: { [H(1)]: ['get_pin', 'check'], [H(2)]: ['rate', 'source'] },
    calls: (_id, fn, args) => {
      const dep = args[0]?.v;
      if (fn === 'get_pin') {
        if (dep === SOURCE) return { ok: true, value: { current: ['Code', H(4)], next: ['None'], status: ['Active'] } };
        if (dep === RELAY) return { ok: true, value: { current: ['Code', H(2)], next: ['None'], status: ['Active'] } };
        return { ok: true, value: { current: ['Sac', G, ['Account']], next: ['None'], status: ['Active'] } };
      }
      if (fn === 'check') return dep === SOURCE ? { ok: false, error: 'Error(Contract, #7007)' } : { ok: true, value: null };
      return { ok: false, error: 'not stubbed' };
    },
  });

  it('plans direct and indirect pins with paths; stored-pin check covers the indirect one', async () => {
    const p = await pinplan(VAULT, reader());
    assert.deepEqual(p.pins.map((x) => [x.dep, x.via, x.depth]), [[TOKEN, 'direct', 1], [RELAY, 'direct', 1], [SOURCE, 'indirect', 2]]);
    const src = p.pins.find((x) => x.dep === SOURCE)!;
    assert.deepEqual(src.path, [VAULT, RELAY, SOURCE]);
    assert.equal(src.stored?.found && src.stored.matches, false);
    assert.equal(src.check?.ok === false && src.check.code, 7007);
    assert.deepEqual(p.pins.find((x) => x.dep === RELAY)!.check, { ok: true });
    assert.ok(p.notes.some((n) => /1 indirect pin/.test(n) && /require_pinned/.test(n)));
    assert.ok(p.notes.some((n) => /call arguments/.test(n)), 'limits are stated');
  });

  it('renders an indented tree with direct/indirect labels', async () => {
    const text = renderPinPlan(await pinplan(VAULT, reader()));
    assert.match(text, /Dependency tree/);
    assert.match(text, new RegExp(`├─ ${TOKEN}  direct    Sac`));
    assert.match(text, new RegExp(`└─ ${RELAY}  direct    Code`));
    assert.match(text, new RegExp(`   └─ ${SOURCE}  indirect  Code`));
    assert.match(text, /\[indirect, via /);
  });
});

describe('baseline re-point detection (stored addresses)', async () => {
  const { baselineFrom, diffBaseline, renderChanges } = await import('../src/baseline.ts');
  // Vault C(1) stores relay C(2) and two sources C(3), C(4); the relay (same
  // code throughout) stores one source. C(5) is a source outside the tree.
  const vault = (relaySource: string) => stub({
    inst: { [C(1)]: wasm(1, C(2), C(3), C(4)), [C(2)]: wasm(2, relaySource), [C(3)]: wasm(3), [C(4)]: wasm(3), [C(5)]: wasm(3) },
    specs: { [H(2)]: ['rate', 'set_source'] },
  });
  const base = async (src: string) => baselineFrom(await pinplan(C(1), vault(src)), 'd');

  it('records, for each contract in the tree, the contract addresses it stores', async () => {
    const b = await base(C(3));
    assert.deepEqual(b.links, { [C(1)]: [C(2), C(3), C(4)].sort().join(', '), [C(2)]: C(3) });
    assert.deepEqual(diffBaseline(b, await base(C(3))), []);
    assert.match(renderChanges(b, b, []), /^No change since the baseline: 3 dependencies, 2 contracts' stored addresses and 1 role holders match/);
  });

  it('catches a re-point to a contract already in the tree, which no dependency change shows', async () => {
    const a = await base(C(3)), b = await base(C(4));
    assert.deepEqual(a.dependencies, b.dependencies, 'same dependencies and code hashes');
    const ch = diffBaseline(a, b);
    assert.deepEqual(ch, [{ kind: 'link', key: C(2), before: C(3), after: C(4) }]);
    const txt = renderChanges(a, b, ch);
    assert.match(txt, new RegExp(`~ re-point: ${C(2)} stores different contract addresses \\(its code may be unchanged; on-chain pins don't see this\\):\\n      baseline: ${C(3)}\\n      now:      ${C(4)}`));
  });

  it('catches a re-point to a new contract: the link plus the dependency that came and went', async () => {
    // Before: relay -> C(3); after: relay -> C(5), and the vault no longer stores C(3).
    const r1 = stub({ inst: { [C(1)]: wasm(1, C(2)), [C(2)]: wasm(2, C(3)), [C(3)]: wasm(3) } });
    const r2 = stub({ inst: { [C(1)]: wasm(1, C(2)), [C(2)]: wasm(2, C(5)), [C(5)]: wasm(3) } });
    const a = baselineFrom(await pinplan(C(1), r1)), b = baselineFrom(await pinplan(C(1), r2));
    assert.deepEqual(diffBaseline(a, b).map((c) => `${c.kind} ${c.key}`), [`dependency ${C(3)}`, `dependency ${C(5)}`, `link ${C(2)}`]);
  });

  it('does not compare stored addresses against a baseline taken before they were recorded, and says so', async () => {
    const old = await base(C(3));
    delete old.links;
    const now = await base(C(4));
    // As before re-point detection: the stored address shows only as a role change.
    const ch = diffBaseline(old, now);
    assert.deepEqual(ch.map((c) => `${c.kind} ${c.key}`), [`role K0 at ${C(2)}`]);
    assert.match(renderChanges(old, now, ch), /predates re-point detection, so stored addresses were not compared/);
  });

  it('catches a re-point stored under a key named like an asset, which role holders skip', async () => {
    const at = (src: string) => stub({ inst: {
      [C(1)]: wasm(1, C(2), C(3), C(4)),
      [C(2)]: { executable: { kind: 'wasm', hash: H(2) }, storage: [{ key: 'Underlying', val: src }] },
      [C(3)]: wasm(3), [C(4)]: wasm(3),
    } });
    const a = baselineFrom(await pinplan(C(1), at(C(3)))), b = baselineFrom(await pinplan(C(1), at(C(4))));
    assert.deepEqual(a.roles, {}, 'not a role holder');
    assert.deepEqual(diffBaseline(a, b), [{ kind: 'link', key: C(2), before: C(3), after: C(4) }]);
  });
});

describe('pinned, no longer reached', async () => {
  const { renderPinPlan: render } = await import('../src/index.ts');
  // Vault C(1) (uses Pinlock: get_pin, check, pinned) stores relay C(2), which
  // now stores C(4). Its pinned set still lists C(3), the source before the re-point.
  const pinFor = (n: number) => ({ current: ['Code', H(n)], next: null, status: ['Active'], mode: ['Enforce'] });
  const vault = (set: string[] | null, withPinned = true) => stub({
    inst: { [C(1)]: wasm(1, C(2)), [C(2)]: wasm(2, C(4)), [C(4)]: wasm(4) },
    specs: { [H(1)]: ['get_pin', 'check', ...(withPinned ? ['pinned'] : [])], [H(2)]: ['set_source'] },
    calls: (_id, fn, args) => {
      if (fn === 'pinned') return set ? { ok: true, value: set } : { ok: false, error: 'not stubbed' };
      const dep = (args[0] as { v: string } | undefined)?.v;
      if (fn === 'get_pin') return { ok: true, value: dep === C(4) ? null : pinFor(dep === C(3) ? 3 : 2) };
      if (fn === 'check') return dep === C(4) ? { ok: false, error: 'Error(Contract, #7003)' } : { ok: true, value: null };
      return { ok: false, error: 'not stubbed' };
    },
  });

  it('lists pins in the pinned set that the tree no longer reaches, with their stored pin and check', async () => {
    const p = await pinplan(C(1), vault([C(2), C(3)]));
    assert.deepEqual(p.unreached?.map((u) => u.dep), [C(3)]);
    assert.equal(p.unreached![0].status, 'active');
    assert.deepEqual(p.unreached![0].value, { pin: 'Code', hash: H(3) });
    assert.deepEqual(p.unreached![0].check, { ok: true });
    const txt = render(p);
    assert.match(txt, /PINNED, NO LONGER REACHED \(1\)/);
    assert.match(txt, /Still checked by require_pinned\. If it was replaced \(re-point\) or is no longer used, review it; to stop checking it, use queue_retire → retire after the delay\./);
    assert.ok(txt.includes(C(3)));
  });

  it('lists nothing when every pin is reached, and leaves it unset when the set can\'t be read', async () => {
    assert.deepEqual((await pinplan(C(1), vault([C(2)]))).unreached, []);
    const none = await pinplan(C(1), vault(null, false));
    assert.equal(none.unreached, undefined);
    assert.doesNotMatch(render(none), /NO LONGER REACHED/);
  });
});
