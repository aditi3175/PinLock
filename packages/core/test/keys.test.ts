// Tests for the keys step: the counting rule (unit) and mainnet results (fixture).

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { loadFixture, keyInfo, keys, prove, resolve, type AccountInfo } from '../src/index.ts';

const ME = 'GDXXIU24VDETZWRNH5NPRNK5F36MTFIF5MSSIYQ4CMSHAKLKSDUVCN3C';
const K1 = 'GDJGIQ2CAX7KJUPZAJXCWLFWICLTI2OGCLWZDVX4HCQN7KAF7L3ACSE3';
const K2 = 'GBBTCFCNG3YHPZSEPOR3RKCW4HFJQDVAEGFQZ5GS6R7SDK3AQZ5Z2LGW';
const K3 = 'GDUCZFFNH744QQOAHL4QXIDY5S5RCDGRLMOS5EUXY32KSCCY5AFA6JVE';

const acct = (master: number, low: number, med: number, signers: [string, number][] = []): AccountInfo => ({
  flags: 0, thresholds: { master, low, med, high: med }, signers: signers.map(([key, weight]) => ({ key, weight })),
});

describe('keyInfo counting rule (matches soroban-env-host account auth)', () => {
  it('plain account: master key alone', () => {
    const k = keyInfo(ME, acct(1, 0, 0));
    assert.equal(k.label, '1 key');
    assert.equal(k.minKeys, 1);
  });

  it('threshold 0 still needs one signature', () => {
    assert.equal(keyInfo(ME, acct(1, 0, 0, [[K1, 1]])).minKeys, 1);
  });

  it('2-of-4 multisig with master disabled', () => {
    const k = keyInfo(ME, acct(0, 2, 2, [[K1, 1], [K2, 1], [K3, 1], ['GAR36T67E6CUCFFWKNWK3HLD6VSMJJOL7GFDLWH34IB6HQ7KKM4RJJ4Z', 1]]));
    assert.equal(k.label, '2 of 4 keys');
    assert.ok(k.keys.every((x) => !x.master));
  });

  it('weighted: one heavy key can sign alone', () => {
    const k = keyInfo(ME, acct(0, 3, 3, [[K1, 3], [K2, 1], [K3, 1]]));
    assert.equal(k.minKeys, 1);
    assert.equal(k.label, 'any 1 of 3 keys');
  });

  it('weighted, unequal: says so', () => {
    const k = keyInfo(ME, acct(2, 3, 3, [[K1, 1], [K2, 1]]));
    assert.equal(k.minKeys, 2);
    assert.equal(k.label, 'at least 2 of 3 keys (weighted)');
  });

  it('locked when no combination reaches the medium threshold', () => {
    const k = keyInfo(ME, acct(0, 5, 5, [[K1, 1], [K2, 1]]));
    assert.equal(k.locked, true);
    assert.equal(k.minKeys, null);
    assert.match(k.label, /^locked/);
  });

  it('no keys at all: locked', () => {
    assert.equal(keyInfo(ME, acct(0, 0, 0)).label, 'locked: no key can sign');
  });

  it('non-ed25519 signers do not count, but are mentioned', () => {
    const k = keyInfo(ME, acct(1, 1, 1, [['signerKeyTypePreAuthTx', 1]]));
    assert.equal(k.keys.length, 1);
    assert.equal(k.otherSigners, 1);
    assert.match(k.label, /non-key signer/);
  });

  it('low threshold (classic freeze) can need fewer keys than medium', () => {
    const k = keyInfo(ME, acct(0, 1, 2, [[K1, 1], [K2, 1], [K3, 1]]));
    assert.equal(k.label, '2 of 3 keys');
    assert.equal(k.low.label, 'any 1 of 3 keys');
  });

  it('missing account', () => {
    assert.equal(keyInfo(ME, null).exists, false);
  });
});

describe('keys on mainnet fixture', async () => {
  const fx = () => loadFixture(new URL('./fixtures/mainnet.json', import.meta.url));

  async function run(input: string) {
    const reader = fx();
    const r = await resolve(input, reader);
    const p = await prove(r, reader);
    return keys(r, p, reader);
  }

  it('asset G CCPL…: the key count is computed for each role holder (blocklister, owner, admin, pauser)', async () => {
    const k = await run('USDC');
    assert.equal(k[ME].label, '1 key');
    for (const a of [
      'GDTBSE4OQZNASLF2LPSLFZ6ARRWQSDGQUY7EDNKV6YJ5USXJ7SZIINOP',
      K3,
      'GCTHERMTWQLKMAI5AETB3L2HJ7U27TGCPROAIPA3WIEXMF6Q7RTU2JOK',
    ]) assert.equal(k[a].label, '2 of 4 keys', a);
  });

  it('asset A CAKB…: the key count is computed for the upgrade signer', async () => {
    assert.equal((await run('asset A'))[K2].label, '1 key');
  });

  it('USDY CCD3…: the key count is computed for the owner', async () => {
    assert.equal((await run('USDY'))[K1].label, '1 key');
  });

  it('covers every account that signed in a proof', async () => {
    const reader = fx();
    const r = await resolve('USDC', reader);
    const p = await prove(r, reader);
    const k = await keys(r, p, reader);
    for (const s of p.flatMap((x) => x.signers).filter((a) => a.startsWith('G'))) assert.ok(k[s], s);
  });
});
