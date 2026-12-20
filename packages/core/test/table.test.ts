// roles + pinplan + the power table, on the recorded mainnet fixture
// (npm run scan:record) plus unit rules. Offline and deterministic.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  loadFixture, ROLE_NOTE, addressesIn, keys, pinplan, powerTable, prove, renderPinPlan, renderTable,
  resolve, roleKind, roles,
} from '../src/index.ts';

const fx = () => loadFixture(new URL('./fixtures/mainnet.json', import.meta.url));

const PYUSD_SAC = 'CCCRWH6Q3FNP3I2I57BDLM5AFAT7O6OF6GKQOC6SSJNDAVRZ57SPHGU2';
const asset A_ADMIN = 'C…';
const PYUSD_KEY = 'GBBTCFCNG3YHPZSEPOR3RKCW4HFJQDVAEGFQZ5GS6R7SDK3AQZ5Z2LGW';
const SENTORA = 'CDUUKPCCGY5NAGCYWEBXVAGVUEDGICB4QLBQMLJTOE4F62AKOEVQPQTH';

async function table(asset: string) {
  const reader = fx();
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
    const { roleRows } = await table('USDC');
    assert.ok(roleRows.length > 0);
    for (const x of roleRows) {
      assert.equal(x.note, ROLE_NOTE);
      assert.ok(x.depth >= 1);
    }
    assert.ok(roleRows.some((x) => x.kind === 'blocklister'));
    assert.ok(roleRows.some((x) => x.kind === 'pauser'));
  });

  it('asset-level rows (issuer, SAC admin) are not role-storage rows', async () => {
    const { roleRows } = await table('PYUSD');
    assert.ok(!roleRows.some((x) => x.role === 'issuer' || x.role === 'SAC admin'));
  });
});

describe('power table: PYUSD', async () => {
  const { r, rows } = await table('PYUSD');
  const row = (power: string) => {
    const x = rows.find((y) => y.power === power);
    assert.ok(x, `no row ${power}`);
    return x!;
  };

  it('every row carries a ledger number', () => {
    for (const x of rows) assert.ok(x.ledger >= r.ledger && x.ledger > 66_000_000, `${x.power} ledger ${x.ledger}`);
  });

  it('admin contract upgrade: 1 key, proven, covered by a Sac pin (AdminCodeChanged)', () => {
    const x = row('admin contract: upgrade');
    assert.deepEqual(x.signers, [asset A_KEY]);
    assert.equal(x.keys, '1 key');
    assert.equal(x.status, 'proven');
    assert.equal(x.covered, true);
    assert.match(x.coverNote, /AdminCodeChanged/);
  });

  it('SAC set_admin is covered (AdminChanged); SAC mint is not', () => {
    assert.equal(row('SAC: set_admin').covered, true);
    assert.equal(row('SAC: mint').covered, false);
    assert.deepEqual(row('SAC: mint').signers, [asset A_ADMIN]);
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
    const x = rows.find((y) => y.fn === 'upgrade' && y.at !== asset A_ADMIN)!;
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
    assert.match(text, /admin contract: upgrade\s+GBBT…2LGW\s+1 key\s+proven\s+yes/);
    assert.doesNotMatch(text, /insecure/i);
  });
});

describe('resolve: a SAC contract id resolves to its asset', () => {
  it('PYUSD SAC id gives the same roles as the alias', async () => {
    const a = await resolve('PYUSD', fx());
    const b = await resolve(PYUSD_SAC, fx());
    assert.equal(b.asset?.code, 'PYUSD');
    assert.equal(b.input, PYUSD_SAC);
    assert.deepEqual(b.roles.map((x) => `${x.role}|${x.holder}`).sort(), a.roles.map((x) => `${x.role}|${x.holder}`).sort());
  });
});

describe('pinplan', () => {
  it('asset input: one Sac pin with the admin and its code', async () => {
    const p = await pinplan('PYUSD', fx());
    assert.equal(p.pins.length, 1);
    const pin = p.pins[0];
    assert.equal(pin.pin, 'Sac');
    if (pin.pin !== 'Sac') return;
    assert.equal(pin.dep, PYUSD_SAC);
    assert.equal(pin.admin, asset A_ADMIN);
    assert.equal(pin.adminExec.kind, 'wasm');
    assert.ok(p.ledger > 66_000_000);
  });

  it('integrator input (Sentora vault): pins its PYUSD dependency, lists what is not covered', async () => {
    const p = await pinplan(SENTORA, fx());
    assert.ok(p.pins.some((x) => x.pin === 'Sac' && x.dep === PYUSD_SAC));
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
    const text = renderPinPlan(await pinplan('PYUSD', fx()));
    assert.match(text, /Sac\(admin = CAKB\w+, admin_exec = Wasm\([0-9a-f]{64}\)\)/);
    assert.match(text, /NOT COVERED/);
  });

  it('finds addresses anywhere in storage values', () => {
    const s = addressesIn({ a: [PYUSD_SAC, { b: PYUSD_KEY }], c: 'not-an-address', d: 7 });
    assert.deepEqual([...s].sort(), [PYUSD_SAC, PYUSD_KEY].sort());
  });
});
