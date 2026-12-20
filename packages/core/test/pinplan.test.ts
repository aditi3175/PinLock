// pinplan: stored pins (get_pin) compared with live values, and check(dep).
// Uses a tiny in-memory reader shaped like the testnet vault-demo. Offline.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { pinplan, pinStateFrom, samePin, renderPinPlan, durationText, dueText } from '../src/index.ts';
import type { CallArg, CallResult, ChainReader, FnSpec } from '../src/reader.ts';
import { storedFrom } from '../src/pinplan.ts';
import { modeText } from '../src/render.ts';

const VAULT = 'CBU5QYJLMV6IBL4UV7UNWX5VS2JIY25XYODGW57ZDVLABRCBN2YPBY5V';
const ORACLE = 'CDWQDJZI4I5OYU3EKBVPZ5YG5UQI3VLA7DED3AEQQOTJ2RXFK2GYC3IE';
const TOKEN = 'CCGVOPEUOVO4KC7BZ4JLL4GIWAJRKGYNMCFCZJXN27VSHCKDBXUHSKND';
const ADMIN = 'GASR4WPME3D6XXCFE2BVLQSFBVZZ3D5GXUNSC7OXE2PZTXVZGR2J3RWM';
const V1 = '7e30ee1a5873fb4aa66aeb26368faf715b07fa16f0ada07f3575b66f10f15270';
const V2 = 'f262da545c0dece077571b7d6d7df2f1e87591c9dc8e1fa7d978b0f9038b2dba';

function vaultReader(withGetPin = true): ChainReader {
  const fns: FnSpec[] = withGetPin
    ? [{ name: 'get_pin', inputs: [{ name: 'dep', type: 'scSpecTypeAddress' }], output: 'other' },
       { name: 'check', inputs: [{ name: 'dep', type: 'scSpecTypeAddress' }], output: 'other' }]
    : [];
  const inst: Record<string, unknown> = {
    [VAULT]: { executable: { kind: 'wasm', hash: 'aa'.repeat(32) }, storage: [{ key: 'Oracle', val: ORACLE }, { key: 'Token', val: TOKEN }] },
    [ORACLE]: { executable: { kind: 'wasm', hash: V2 }, storage: [] },
    [TOKEN]: { executable: { kind: 'stellar_asset' }, storage: [{ key: 'METADATA', val: { name: 'PLD:' + ADMIN } }, { key: ['Admin'], val: ADMIN }] },
  };
  const pins: Record<string, unknown> = {
    [ORACLE]: { current: ['Code', V1], next: ['None'], status: ['Active'] },
    [TOKEN]: { current: ['Sac', ADMIN, ['Account']], next: ['None'], status: ['Active'] },
  };
  return {
    net: 'testnet', passphrase: 'x', ledger: () => 100,
    instance: async (id) => (inst[id] ?? null) as never,
    spec: async () => fns,
    account: async () => ({ flags: 0, thresholds: { master: 1, low: 0, med: 0, high: 0 }, signers: [] }) as never,
    call: async (_id: string, fn: string, args: CallArg[] = []): Promise<CallResult> => {
      const dep = args[0]?.v as string;
      if (fn === 'get_pin') return { ok: true, value: pins[dep] ?? null };
      if (fn === 'check') return dep === ORACLE ? { ok: false, error: 'HostError: Error(Contract, #7007)' } : { ok: true, value: null };
      return { ok: false, error: 'not stubbed' };
    },
  };
}

describe('stored pins', () => {
  it('decodes PinState values from simulation', () => {
    assert.deepEqual(pinStateFrom(['Code', V1]), { pin: 'Code', hash: V1 });
    assert.deepEqual(pinStateFrom(['Sac', ADMIN, ['Wasm', V2]]), { pin: 'Sac', admin: ADMIN, adminExec: { kind: 'wasm', hash: V2 } });
    assert.deepEqual(pinStateFrom(['Sac', ADMIN, ['Account']]), { pin: 'Sac', admin: ADMIN, adminExec: { kind: 'account' } });
    assert.equal(pinStateFrom(null), null);
  });

  it('compares pins field by field', () => {
    assert.ok(samePin({ pin: 'Code', hash: V1 }, { pin: 'Code', hash: V1 }));
    assert.ok(!samePin({ pin: 'Code', hash: V1 }, { pin: 'Code', hash: V2 }));
    assert.ok(!samePin({ pin: 'Sac', admin: ADMIN, adminExec: { kind: 'wasm', hash: V1 } }, { pin: 'Sac', admin: ADMIN, adminExec: { kind: 'wasm', hash: V2 } }));
    assert.ok(!samePin({ pin: 'Code', hash: V1 }, { pin: 'Sac', admin: ADMIN, adminExec: { kind: 'account' } }));
  });

  it('vault-demo shape: upgraded oracle mismatches and check refuses #7007; token matches', async () => {
    const p = await pinplan(VAULT, vaultReader());
    assert.equal(p.storedPins, true);
    const oracle = p.pins.find((x) => x.dep === ORACLE)!;
    const token = p.pins.find((x) => x.dep === TOKEN)!;
    assert.deepEqual(oracle.stored, { found: true, value: { pin: 'Code', hash: V1 }, active: true, queued: false, matches: false, status: 'active', next: null });
    assert.deepEqual(oracle.check, { ok: false, code: 7007, name: 'CodeChanged', error: 'HostError: Error(Contract, #7007)' });
    assert.equal(token.stored?.found && token.stored.matches, true);
    assert.deepEqual(token.check, { ok: true });
    assert.match(renderPinPlan(p), /MISMATCH with live: Code\(7e30/);
    assert.match(renderPinPlan(p), /refused #7007 CodeChanged/);
  });

  it('contracts without get_pin: no stored-pin fields', async () => {
    const p = await pinplan(VAULT, vaultReader(false));
    assert.equal(p.storedPins, undefined);
    assert.ok(p.pins.every((x) => x.stored === undefined && x.check === undefined));
  });
});

describe('governance, delay and queued changes', () => {
  const GOV = 'GBL2W3IFMRVJ5HMJN7S7SMVPPA2ZUWFVVK2TGMXR5TOA3CB6OQMLNVJL';
  const ETA = 1_798_000_000;
  // Same vault, but the oracle has a re-pin queued and the token a retire,
  // and governance/delay come from Pinlock's own storage (no config() fn).
  function queuedReader(): ChainReader {
    const r = vaultReader();
    return {
      ...r,
      call: async (id: string, fn: string, args: CallArg[] = []) => {
        const dep = args[0]?.v as string;
        if (fn === 'get_pin' && dep === ORACLE) return { ok: true, value: { current: ['Code', V1], next: ['Queued', { state: ['Code', V2], eta: String(ETA) }], status: ['Active'] } };
        if (fn === 'get_pin' && dep === TOKEN) return { ok: true, value: { current: ['Sac', ADMIN, ['Account']], next: ['Retire', String(ETA + 60)], status: ['Unpinned', '1'] } };
        return r.call(id, fn, args);
      },
      persistent: async (id: string, key: CallArg[]) =>
        id === VAULT && key.length === 1 && key[0].v === 'PinlockCfg' ? { governance: GOV, delay: '86400' } : null,
    };
  }

  it('reads governance and delay from Pinlock storage when there is no config()', async () => {
    const p = await pinplan(VAULT, queuedReader());
    assert.deepEqual(p.config, { governance: GOV, delay: 86_400, source: 'storage' });
  });

  it('decodes a queued re-pin (with value and eta) and a queued retire', async () => {
    const p = await pinplan(VAULT, queuedReader());
    const o = p.pins.find((x) => x.dep === ORACLE)!.stored!;
    const t = p.pins.find((x) => x.dep === TOKEN)!.stored!;
    assert.ok(o.found && t.found);
    assert.deepEqual(o.next, { kind: 'repin', eta: ETA, value: { pin: 'Code', hash: V2 } });
    assert.equal(o.queued, true);
    assert.equal(o.status, 'active');
    assert.deepEqual(t.next, { kind: 'retire', eta: ETA + 60 });
    assert.equal(t.status, 'unpinned');
    assert.equal(t.active, false);
  });

  it('prints governance, delay and each queued change with its due time', async () => {
    const txt = renderPinPlan(await pinplan(VAULT, queuedReader()));
    assert.match(txt, new RegExp(`Pinlock config: governance ${GOV} · delay 1 day \\(86400 s\\)`));
    assert.match(txt, /Queued changes: 2/);
    assert.match(txt, new RegExp(`re-pin queued to Code\\(${V2}\\), due 2026-`));
    assert.match(txt, /retire queued, due 2026-/);
    assert.match(txt, /\(unpinned\)/);
  });

  it('says "none" when nothing is queued, and skips config for contracts without Pinlock', async () => {
    const withPinlock = renderPinPlan(await pinplan(VAULT, { ...vaultReader(), persistent: async () => ({ governance: GOV, delay: '3600' }) }));
    assert.match(withPinlock, /delay 1 h \(3600 s\)/);
    assert.match(withPinlock, /Queued changes: none/);
    const without = renderPinPlan(await pinplan(VAULT, vaultReader(false)));
    assert.doesNotMatch(without, /Pinlock config/);
  });

  it('decodes and prints each pin mode (enforce, warn, queued switch to warn)', () => {
    const cur = { pin: 'Code', hash: V1 } as const;
    const s = (mode?: unknown) => storedFrom(cur, { status: ['Active'], next: ['None'], ...(mode ? { mode } : {}) }, cur);
    assert.deepEqual((s(['Warn']) as { mode?: unknown }).mode, { kind: 'warn' });
    assert.deepEqual((s(['EnforceUntil', '5000']) as { mode?: unknown }).mode, { kind: 'warn-queued', eta: 5000 });
    assert.match(modeText(s(['Enforce']))!, /^mode: enforce \(a change refuses the call\)$/);
    assert.match(modeText(s(['Warn']))!, /^mode: warn .*PinlockMismatch.*calls go through/);
    assert.match(modeText(s(['EnforceUntil', '5000']), 1_000)!, /^mode: enforce, switching to warn on 1970-01-01 01:23 UTC \(in /);
    assert.match(modeText(s(['EnforceUntil', '5000']), 6_000)!, /^mode: warn /);
    // Libraries from before warn mode store no mode: nothing is printed.
    assert.equal(modeText(s()), null);
    assert.equal('mode' in s(), false);
  });

  it('formats durations and due times', () => {
    assert.equal(durationText(86_400), '1 day');
    assert.equal(durationText(2 * 86_400), '2 days');
    assert.equal(durationText(3_600), '1 h');
    assert.equal(durationText(5_400), '1.5 h');
    assert.equal(durationText(90), '2 min');
    assert.equal(dueText(1_000 + 7_200, 1_000), '1970-01-01 02:16 UTC (in 2 h)');
    assert.match(dueText(500, 1_000), /due now: the delay has passed/);
  });
});
