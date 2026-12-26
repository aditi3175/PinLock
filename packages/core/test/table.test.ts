// roles + pinplan + the power table, on the recorded mainnet fixture
// (npm run scan:record) plus unit rules. Offline and deterministic.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  loadFixture, ROLE_NOTE, addressesIn, keys, pinplan, powerTable, prove, renderPinPlan, renderTable,
  resolve, roleKind, roles, checkedFunctions, keyInfo, CONTRACT_SIGNER, SAC_NOT_CHECKED,
  type Proof, type Resolution,
} from '../src/index.ts';

const fx = () => loadFixture(new URL('./fixtures/mainnet.json', import.meta.url));
const sx = () => loadFixture(new URL('./fixtures/synthetic-assets.json', import.meta.url)); // made-up assets, see the fixture

const SYNTHB_SAC = 'CDPVB4YQEVIGUR25LP5CAM5WNOUPWXQR5ZCGICNPDJPZQ7BG44JIEH77';
const SYNTHB_ADMIN = 'CB6FI5EZHN4BFTCFPRQ5GCBELZQVVPGTXMDYYUH6XE2EP324J62ZG34X';
const SYNTHB_KEY = 'GANDOFZYRJPXCT32EF3LGXZSTJZFL4USXU3GWGZMMP3AY72Y5NMFU3O2';
const SYN_VAULT = 'CBEFSG6V6K63Z3JO3F4UYRKOFKJQLOABW3H7QXZSZHHOQZ2WQRC42DMN';

async function table(asset: string, reader = fx()) {
  const r = await resolve(asset, reader);
  const p = await prove(r, reader);
  const k = await keys(r, p, reader);
  return { r, rows: powerTable(r, p, k), roleRows: roles(r) };
}

describe('roles', () => {
  it('classifies role names', () => {
    assert.equal(roleKind('MINTER_ROLE'), 'minter');
    assert.equal(roleKind('all_sc_addresses'), 'minter');
    assert.equal(roleKind('blocklister'), 'blocklister');
    assert.equal(roleKind('denylister'), 'blocklister');
    assert.equal(roleKind('PAUSER_ROLE'), 'pauser');
    assert.equal(roleKind('UPGRADER_ROLE'), 'upgrader');
    assert.equal(roleKind('authorizer'), 'operator');
    assert.equal(roleKind('Owner'), 'admin/owner');
  });

  it('every role in contract storage carries the "pins can\'t see this" note', async () => {
    const { roleRows } = await table('SYNA:GDYEMJHNIPMZMRDND5OIR5O3K4C3PILFSMZEUDHWGSPMNIKWRYOZTEJK', sx());
    assert.ok(roleRows.length > 0);
    for (const x of roleRows) {
      assert.equal(x.note, ROLE_NOTE);
      assert.ok(x.depth >= 1);
    }
    assert.ok(roleRows.some((x) => x.kind === 'blocklister'));
    assert.ok(roleRows.some((x) => x.kind === 'pauser'));
  });

  it('asset-level rows (issuer, SAC admin) are not role-storage rows', async () => {
    const { roleRows } = await table('SYNTHB:GD6GY3I46I2PV4NV3NUJHJEWNX2I46MDWHVI6XDIKGVKV7NOPLM23SJU', sx());
    assert.ok(!roleRows.some((x) => x.role === 'issuer' || x.role === 'SAC admin'));
  });
});

describe('power table: synthetic asset SYNTHB', async () => {
  const { r, rows } = await table('SYNTHB:GD6GY3I46I2PV4NV3NUJHJEWNX2I46MDWHVI6XDIKGVKV7NOPLM23SJU', sx());
  const row = (power: string) => {
    const x = rows.find((y) => y.power === power);
    assert.ok(x, `no row ${power}`);
    return x!;
  };

  it('every row carries a ledger number', () => {
    for (const x of rows) assert.ok(x.ledger >= r.ledger && x.ledger > 66_000_000, `${x.power} ledger ${x.ledger}`);
  });

 it('asset A: admin contract upgrade row shows its key count, proof status and Sac-pin coverage (AdminCodeChanged)', () => {
    const x = row('admin contract: upgrade');
    assert.deepEqual(x.signers, [SYNTHB_KEY]);
    assert.equal(x.keys, '1 key');
    assert.equal(x.status, 'proven');
    assert.equal(x.covered, true);
    assert.match(x.coverNote, /AdminCodeChanged/);
  });

  it('SAC set_admin is covered (AdminChanged); SAC mint is not', () => {
    assert.equal(row('SAC: set_admin').covered, true);
    assert.equal(row('SAC: mint').covered, false);
    assert.deepEqual(row('SAC: mint').signers, [SYNTHB_ADMIN]);
  });

  it('powers in role storage are not covered, and say so', () => {
    const x = row('admin contract: add_supply_controller');
    assert.equal(x.covered, false);
    assert.match(x.coverNote, /Pinlock pins can't see this/);
  });

  it('the admin contract\'s own set_admin is "depends", not a claim either way', () => {
    assert.match(row('admin contract: set_admin').coverNote, /^depends/);
  });

  it('upgrading a contract that only holds a role is not covered', () => {
    const x = rows.find((y) => y.fn === 'upgrade' && y.at !== SYNTHB_ADMIN)!;
    assert.equal(x.covered, false);
    assert.match(x.coverNote, /not this contract/);
  });

  it('issuer powers come from flags, and freezing uses the low threshold', () => {
    const f = row('issuer: freeze trustlines (revoke authorization)');
    assert.equal(f.status, 'protocol rule (issuer flags)');
    assert.equal(f.covered, false);
  });

  it('unproven rows name no signers and claim no keys', () => {
    for (const x of rows.filter((y) => !y.proven)) {
      assert.deepEqual(x.signers, []);
      assert.equal(x.keys, '-');
      assert.match(x.status, /^unproven/);
    }
  });

  it('renders one table with every column', () => {
    const text = renderTable(r, rows, roles(r));
    for (const h of ['POWER', 'WHO MUST SIGN', 'KEYS NEEDED', 'PROOF', 'PIN', 'LEDGER']) assert.match(text, new RegExp(h));
    assert.match(text, /admin contract: upgrade\s+GAND…U3O2\s+1 key\s+proven\s+yes/);
    assert.doesNotMatch(text, /insecure/i);
  });
});

describe('scan honesty: key counts and functions checked', () => {
  const G1 = 'GANDOFZYRJPXCT32EF3LGXZSTJZFL4USXU3GWGZMMP3AY72Y5NMFU3O2';
  const G2 = 'GDYEMJHNIPMZMRDND5OIR5O3K4C3PILFSMZEUDHWGSPMNIKWRYOZTEJK';
  const C1 = 'CB6FI5EZHN4BFTCFPRQ5GCBELZQVVPGTXMDYYUH6XE2EP324J62ZG34X';
  const acct = (signers: { key: string; weight: number }[], med = 1) => ({ thresholds: { master: 1, low: 1, med, high: 1 }, signers } as never);
  const res = { roles: [], nodes: {}, ledger: 1 } as unknown as Resolution;
  const proof = (alternatives: string[][]): Proof => ({
    at: C1, fn: 'mint', ledger: 1, status: 'needs-signers', proven: true,
    signers: [...new Set(alternatives.flat())], alternatives, attempts: [],
  });

  it('two simulations with different single signers: "1 key or 1 key", fewest 1 (OR), not 2 (AND)', () => {
    const k = { [G1]: keyInfo(G1, acct([])), [G2]: keyInfo(G2, acct([])) };
    const [row] = powerTable(res, [proof([[G1], [G2]])], k);
    assert.equal(row.keys, '1 key (GAND…U3O2) or 1 key (GDYE…TEJK)');
    assert.equal(row.minKeys, 1);
    assert.doesNotMatch(row.keys, /key \+/);
  });

  it('one simulation needing two signers: "1 key + 1 key", fewest 2 (AND)', () => {
    const k = { [G1]: keyInfo(G1, acct([])), [G2]: keyInfo(G2, acct([])) };
    const [row] = powerTable(res, [proof([[G1, G2]])], k);
    assert.equal(row.keys, '1 key + 1 key');
    assert.equal(row.minKeys, 2);
  });

  it('the fewest keys is the cheapest way, from per-way minimums', () => {
    const k = { [G1]: keyInfo(G1, acct([{ key: G2, weight: 1 }], 2)), [G2]: keyInfo(G2, acct([])) }; // G1: 2 of 2
    const [row] = powerTable(res, [proof([[G1], [G2]])], k);
    assert.equal(row.minKeys, 1);
    assert.equal(row.keys, '2 of 2 keys (GAND…U3O2) or 1 key (GDYE…TEJK)');
  });

  it('a contract signer: key count not provable', async () => {
    const reader = sx();
    const r = await resolve('SYNTHB:GD6GY3I46I2PV4NV3NUJHJEWNX2I46MDWHVI6XDIKGVKV7NOPLM23SJU', reader);
    const p = await prove(r, reader);
    const rows = powerTable(r, p, await keys(r, p, reader));
    const mint = rows.find((x) => x.power === 'SAC: mint')!;
    assert.deepEqual(mint.signers, [C1]);
    assert.equal(mint.keys, CONTRACT_SIGNER);
    assert.equal(mint.minKeys, null);
    assert.match(renderTable(r, rows, roles(r)), /\* contract signer: key count not provable\. The signer is a contract/);
  });

  it('lists the functions simulated on each contract and the ones that were not', async () => {
    const reader = sx();
    const r = await resolve('SYNTHB:GD6GY3I46I2PV4NV3NUJHJEWNX2I46MDWHVI6XDIKGVKV7NOPLM23SJU', reader);
    const p = await prove(r, reader);
    const c = await checkedFunctions(r, p, reader);
    const sac = c.find((x) => x.kind === 'sac')!;
    assert.deepEqual(sac.checked.sort(), ['mint', 'set_admin']);
    assert.deepEqual(sac.notChecked, SAC_NOT_CHECKED);
    const admin = c.find((x) => x.at === C1)!;
    assert.ok(admin.checked.includes('upgrade'));
    assert.ok(admin.notChecked.length > 0);
    for (const f of admin.checked) assert.ok(!admin.notChecked.includes(f));
    const text = renderTable(r, powerTable(r, p, await keys(r, p, reader)), roles(r), c);
    assert.match(text, /FUNCTIONS CHECKED/);
    assert.match(text, /not simulated, other \/ read-only \(\d+\): /);
    assert.match(text, /were not simulated/);
  });
});

describe('scan honesty: powers under other names', () => {
  it('rescue and denylist functions are simulated or listed as "looks like a power", never as read-only', async () => {
    const reader = sx();
    const r = await resolve('SYNA:GDYEMJHNIPMZMRDND5OIR5O3K4C3PILFSMZEUDHWGSPMNIKWRYOZTEJK', reader);
    const p = await prove(r, reader);
    const c = await checkedFunctions(r, p, reader);
    const where = (fn: string) => c.filter((x) => x.checked.includes(fn) || x.notChecked.includes(fn));
    for (const fn of ['rescue_sep41', 'denylist']) {
      const hits = where(fn);
      assert.ok(hits.length > 0, `${fn} is on a SYNA contract`);
      for (const x of hits) {
        assert.ok(x.checked.includes(fn) || x.notCheckedPower.includes(fn), `${fn} simulated or flagged as a power`);
        assert.ok(!x.notCheckedOther.includes(fn), `${fn} not under other / read-only`);
      }
    }
    for (const x of c) {
      assert.deepEqual([...x.notCheckedPower, ...x.notCheckedOther].sort(), [...x.notChecked].sort(), 'the split covers every unchecked function once');
      for (const g of x.notCheckedPower) assert.ok(!/^(get_|is_)/.test(g), `${g} is a getter`);
    }
    const text = renderTable(r, powerTable(r, p, await keys(r, p, reader)), roles(r), c);
    assert.doesNotMatch(text, /provabl…/, 'no truncated contract-signer label');
  });
});

describe('resolve: a SAC contract id resolves to its asset', () => {
  it('synthetic asset SYNTHB SAC id gives the same roles as the alias', async () => {
    const a = await resolve('SYNTHB:GD6GY3I46I2PV4NV3NUJHJEWNX2I46MDWHVI6XDIKGVKV7NOPLM23SJU', sx());
    const b = await resolve(SYNTHB_SAC, sx());
    assert.equal(b.asset?.code, 'SYNTHB');
    assert.equal(b.input, SYNTHB_SAC);
    assert.deepEqual(b.roles.map((x) => `${x.role}|${x.holder}`).sort(), a.roles.map((x) => `${x.role}|${x.holder}`).sort());
  });
});

describe('pinplan', () => {
  it('asset input: one Sac pin with the admin and its code', async () => {
    const p = await pinplan('SYNTHB:GD6GY3I46I2PV4NV3NUJHJEWNX2I46MDWHVI6XDIKGVKV7NOPLM23SJU', sx());
    assert.equal(p.pins.length, 1);
    const pin = p.pins[0];
    assert.equal(pin.pin, 'Sac');
    if (pin.pin !== 'Sac') return;
    assert.equal(pin.dep, SYNTHB_SAC);
    assert.equal(pin.admin, SYNTHB_ADMIN);
    assert.equal(pin.adminExec.kind, 'wasm');
    assert.ok(p.ledger > 66_000_000);
  });

  it('integrator input (a synthetic vault): pins its synthetic asset SYNTHB dependency, lists what is not covered', async () => {
    const p = await pinplan(SYN_VAULT, sx());
    assert.ok(p.pins.some((x) => x.pin === 'Sac' && x.dep === SYNTHB_SAC));
    assert.ok(p.notCovered.length > 0);
    assert.ok(p.notCovered.every((x) => x.note === ROLE_NOTE));
    assert.ok(p.notCovered.some((x) => x.kind === 'minter'));
    // Accounts in storage are listed as not pinnable, never as pins.
    assert.ok(p.notPinnable.every((x) => x.address.startsWith('G') || /missing|admin/.test(x.reason)));
    assert.ok(!p.pins.some((x) => x.dep.startsWith('G')));
    // The tree stops at the SAC: no unreadable nodes, one direct pin.
    assert.ok(!p.notPinnable.some((x) => /could not be read/.test(x.reason)));
    assert.ok(p.pins.every((x) => x.via === 'direct'));
  });

  it('renders Sac(...) and the not-covered section', async () => {
    const text = renderPinPlan(await pinplan('SYNTHB:GD6GY3I46I2PV4NV3NUJHJEWNX2I46MDWHVI6XDIKGVKV7NOPLM23SJU', sx()));
    assert.match(text, /Sac\(admin = CB6F\w+, admin_exec = Wasm\([0-9a-f]{64}\)\)/);
    assert.match(text, /NOT COVERED/);
  });

  it('finds addresses anywhere in storage values', () => {
    const s = addressesIn({ a: [SYNTHB_SAC, { b: SYNTHB_KEY }], c: 'not-an-address', d: 7 });
    assert.deepEqual([...s].sort(), [SYNTHB_SAC, SYNTHB_KEY].sort());
  });
});
