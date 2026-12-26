// Tests for the keys step: the counting rule (unit) and mainnet results (fixture).

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { loadFixture, keyInfo, keys, prove, resolve, type AccountInfo } from '../src/index.ts';

const ME = 'GALC5IT3PSJ75OF6YHALGA3EA42IFRFYN65NUUYB2B5UENSGKMUDVCO5';
const K1 = 'GDJGIQ2CAX7KJUPZAJXCWLFWICLTI2OGCLWZDVX4HCQN7KAF7L3ACSE3';
const K2 = 'GC7PDTU7CZF25LYORT3YYJWC2FUICXKJZ2X57NLU6EZ6SV7DKD6LRL6Y';
const K3 = 'GBI4LJZ2WYS6CSOR74JWXGNKQS7WGYQQTNNI24E4SDJFZ7MZP3ODMFW4';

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
    const k = keyInfo(ME, acct(0, 2, 2, [[K1, 1], [K2, 1], [K3, 1], ['GDJ4KUAE6YONZHZXNEUTBQGMNX4W5SWXN46T62OIFMAORFIWKY66BWMZ', 1]]));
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
  const sx = () => loadFixture(new URL('./fixtures/synthetic-assets.json', import.meta.url)); // made-up assets

  async function run(input: string) {
    const reader = fx();
    const r = await resolve(input, reader);
    const p = await prove(r, reader);
    return keys(r, p, reader);
  }

  it('synthetic fixture: the key count is computed for each role holder (blocklister, owner, admin, pauser)', async () => {
    // Made-up contract (test/fixtures/synthetic-roles.json): one holder signs alone, three are 2-of-4 multisig accounts.
    const reader = loadFixture(new URL('./fixtures/synthetic-roles.json', import.meta.url));
    const r = await resolve('CBZM4UOK33ENAS7MLXJFYB5LKLWZIUXSQY4WPY73F5S5NQ5VYSWN74SY', reader);
    const p = await prove(r, reader);
    const k = await keys(r, p, reader);
    assert.equal(k['GDKJB6TP27ZT6YIJBWOHVX34K3MMY32XHOIGRBLZ5X2ZGY7FONO3DEYQ'].label, '1 key');
    for (const a of ['GC4GOEGFF3LLJOZ4LPQ2ACGEHVUU2WTFNB24TGWONNQYFTOKFYQIQM6J', 'GC5JVALOCPOAYHIKMSYH6DRXCNHXBU5ANS7TGY4FN3BFVIKHPDN6HW5W', 'GDDRNIUIBAWITXF55KNPGTSSZIX5CNPMDFXXLCD5DSI2JPEYGQUHNWFX']) assert.equal(k[a].label, '2 of 4 keys', a);
  });

  it('synthetic fixture: the key count is computed for an upgrade signer', async () => {
    // Made-up contract and signer (test/fixtures/synthetic-upgrade.json): resolve -> prove upgrade -> keys.
    const reader = loadFixture(new URL('./fixtures/synthetic-upgrade.json', import.meta.url));
    const r = await resolve('CBR3T2ADZ4D5ZBTNF5GP226K2WSULYG4QCB55PPAO6IQJMGATFTUBBJU', reader);
    const p = await prove(r, reader);
    assert.ok(p.some((x) => x.fn === 'upgrade' && x.proven), 'upgrade proven');
    assert.equal((await keys(r, p, reader))['GAVGN262MZUYYT6PWT4ZRPJZZURA3OBSEW2CXDTH6ZKHOSVIZWOM7AC5'].label, '1 key');
  });

  it('USDY CCD3…: the key count is computed for the owner', async () => {
    assert.equal((await run('USDY'))[K1].label, '1 key');
  });

  it('covers every account that signed in a proof', async () => {
    const reader = sx();
    const r = await resolve('SYNA:GDYEMJHNIPMZMRDND5OIR5O3K4C3PILFSMZEUDHWGSPMNIKWRYOZTEJK', reader);
    const p = await prove(r, reader);
    const k = await keys(r, p, reader);
    for (const s of p.flatMap((x) => x.signers).filter((a) => a.startsWith('G'))) assert.ok(k[s], s);
  });
});
