// pinplan: stored pins (get_pin) compared with live values, and check(dep).
// Uses a tiny in-memory reader shaped like the testnet vault-demo. Offline.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { pinplan, pinStateFrom, samePin, renderPinPlan } from '../src/index.ts';
import type { CallArg, CallResult, ChainReader, FnSpec } from '../src/reader.ts';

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
    assert.deepEqual(oracle.stored, { found: true, value: { pin: 'Code', hash: V1 }, active: true, queued: false, matches: false });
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
