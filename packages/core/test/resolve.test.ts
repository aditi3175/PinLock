// Offline tests for Pinlock Scan resolve + adapters.
// Mainnet cases replay test/fixtures/mainnet.json (recorded at the ledger in
// that file with `npm run scan:record`), so they are deterministic and need
// no network. Re-record to refresh; expectations below may then need review.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  InputError, loadFixture, accessControlAdapter, gettersAdapter, resolve, storageAdapter,
  type ChainReader, type Resolution, type RoleRow,
} from '../src/index.ts';

const fx = () => loadFixture(new URL('./fixtures/mainnet.json', import.meta.url));

const rows = (r: Resolution, role: string, at?: string) =>
  r.roles.filter((x) => x.role.toLowerCase() === role.toLowerCase() && (!at || x.at === at));
const one = (r: Resolution, role: string, at?: string): RoleRow => {
  const m = rows(r, role, at);
  assert.equal(m.length, 1, `expected one "${role}" row, got ${m.length}`);
  return m[0];
};

const USDC_ADMIN = 'CCPLJV7AKKFIE4LXFVUWZXDI2HNLEC7U3CQHAMVDLYHQFGMGVTCR4D5W';
const PYUSD_ADMIN = 'CAKBVGHJIK2HPP5JPT2UOP27O2IMKIUUCFGP3LOOMGCZLE3NP73Z44H6';
const USDY_ADMIN = 'CCD3RTQ4YBRLNPIVPT7LQUGT7VXZFIYYOG7ISGOCFMHUT6C6QT6MMBCH';

describe('USDC (role holders in instance storage)', async () => {
  const r = await resolve('USDC', fx());

  it('finds the SAC and its contract admin', () => {
    assert.equal(r.sac?.address, 'CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75');
    assert.equal(r.sac?.admin, USDC_ADMIN);
    const a = one(r, 'SAC admin');
    assert.equal(a.holderKind, 'contract');
    assert.equal(a.pinlock, 'pinned');
    assert.equal(a.powerBasis, 'protocol');
  });

  it('reads issuer flags and adds the classic issuer row', () => {
    assert.deepEqual(r.asset?.flags, { authRequired: false, authRevocable: true, authImmutable: false, clawbackEnabled: false });
    const i = one(r, 'issuer');
    assert.equal(i.pinlock, 'not-visible');
    assert.ok(i.powers.some((p) => p.startsWith('freeze')));
    assert.ok(!i.powers.some((p) => p.startsWith('clawback')));
  });

  it('finds each admin-contract role and its holder', () => {
    const expect: Record<string, string> = {
      blocklister: 'GDXXIU24VDETZWRNH5NPRNK5F36MTFIF5MSSIYQ4CMSHAKLKSDUVCN3C',
      pauser: 'GCTHERMTWQLKMAI5AETB3L2HJ7U27TGCPROAIPA3WIEXMF6Q7RTU2JOK',
      admin: 'GDUCZFFNH744QQOAHL4QXIDY5S5RCDGRLMOS5EUXY32KSCCY5AFA6JVE',
      owner: 'GDTBSE4OQZNASLF2LPSLFZ6ARRWQSDGQUY7EDNKV6YJ5USXJ7SZIINOP',
    };
    for (const [role, holder] of Object.entries(expect)) {
      const x = one(r, role, USDC_ADMIN);
      assert.equal(x.holder, holder, role);
      assert.equal(x.holderKind, 'account');
      assert.equal(x.pinlock, 'not-visible');
      assert.equal(x.depth, 1);
    }
  });

  it('merges the same role found by getter and by storage', () => {
    const o = one(r, 'owner', USDC_ADMIN);
    assert.ok(o.sources.includes('storage:Owner'), o.sources.join());
    assert.ok(o.sources.includes('getter:get_owner'), o.sources.join());
  });

  it('finds minters that have no getter, via the storage map', () => {
    const m = rows(r, 'Minters', USDC_ADMIN);
    assert.ok(m.length >= 1);
    assert.ok(m.every((x) => x.holderKind === 'contract'));
    assert.ok(m[0].sources[0].startsWith('storage:'));
  });

  it('never lists an asset contract as a role holder', () => {
    assert.ok(r.roles.every((x) => x.holderKind !== 'stellar_asset'));
  });

  it('labels inferred powers as name-match', () => {
    const b = one(r, 'blocklister', USDC_ADMIN);
    assert.equal(b.powerBasis, 'name-match');
    assert.ok(b.powers.includes('blocklist'));
  });

  it('records the ledger it read at', () => assert.ok(r.ledger > 66_000_000));
});

describe('asset A (supply controllers, non-enumerable roles)', async () => {
  const r = await resolve('PYUSD', fx());

  it('finds the admin account', () => {
    assert.equal(r.sac?.admin, PYUSD_ADMIN);
    assert.equal(one(r, 'Admin', PYUSD_ADMIN).holder, 'GBBTCFCNG3YHPZSEPOR3RKCW4HFJQDVAEGFQZ5GS6R7SDK3AQZ5Z2LGW');
  });

  it('finds all three supply controllers, one of them a contract', () => {
    const sc = rows(r, 'all_sc_addresses', PYUSD_ADMIN);
    assert.deepEqual(sc.map((x) => x.holder).sort(), [
      'CBLELM7O6T2F6VESY5MLVUKQQV4Y3AXEWO626ZAR6QUBYTEO22RHEGHJ',
      'GAR36T67E6CUCFFWKNWK3HLD6VSMJJOL7GFDLWH34IB6HQ7KKM4RJJ4Z',
      'GC43UVIRON6YSYQJRPX3TWL52EIOBA3U72REVILBH6DNCOLEJRBMDEWZ',
    ]);
    assert.ok(sc.every((x) => x.powers.includes('mint')));
  });

  it('inspects the contract supply controller one level down', () => {
    const n = r.nodes['CBLELM7O6T2F6VESY5MLVUKQQV4Y3AXEWO626ZAR6QUBYTEO22RHEGHJ'];
    assert.ok(n.adapters?.includes('access-control'));
    assert.ok(r.roles.some((x) => x.at === n.address && x.role === 'UPGRADER_ROLE' && x.depth === 2));
  });

  it('says so when role names cannot be listed', () => {
    assert.ok(r.notes.some((n) => n.includes("role names can't be listed")));
  });

  it('includes clawback in the issuer powers (flag set)', () => {
    assert.ok(one(r, 'issuer').powers.some((p) => p.startsWith('clawback')));
  });
});

describe('USDY (OpenZeppelin-style enumerable roles)', async () => {
  const r = await resolve('USDY', fx());
  const OWNER = 'GDJGIQ2CAX7KJUPZAJXCWLFWICLTI2OGCLWZDVX4HCQN7KAF7L3ACSE3';

  it('finds owner and admin-manager on the same account', () => {
    assert.equal(r.sac?.admin, USDY_ADMIN);
    assert.equal(one(r, 'owner', USDY_ADMIN).holder, OWNER);
    const am = one(r, 'ADMIN_MANAGER_ROLE', USDY_ADMIN);
    assert.equal(am.holder, OWNER);
    assert.deepEqual(am.sources, ['access-control:ADMIN_MANAGER_ROLE']);
  });

  it('finds the minter contract and follows it', () => {
    const m = one(r, 'MINTER_ROLE', USDY_ADMIN);
    assert.equal(m.holder, 'CAJ4WISNJNHNL6EMO75K7L4EBMUUNFTAQ3MFAQAFNLYRTB72B2NYJIIX');
    assert.equal(m.holderKind, 'contract');
    assert.ok(r.nodes[m.holder].adapters?.length);
    assert.ok(r.roles.some((x) => x.at === m.holder && x.depth === 2));
  });
});

describe('input parsing', () => {
  it('accepts CODE:ISSUER for the same asset as an alias', async () => {
    const r = await resolve('USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN', fx());
    assert.equal(r.sac?.admin, USDC_ADMIN);
  });
  it('accepts a contract id and inspects it directly', async () => {
    const r = await resolve(USDY_ADMIN, fx());
    assert.equal(r.target, USDY_ADMIN);
    assert.ok(r.roles.some((x) => x.role === 'MINTER_ROLE'));
    assert.ok(r.roles.every((x) => x.pinlock === 'not-visible'));
  });
  it('rejects garbage with an input error (the CLI prints it without a stack trace)', async () => {
    await assert.rejects(resolve('not-an-asset', fx()), (e: unknown) => e instanceof InputError && /can't read/.test(e.message));
  });
  it('explains that native XLM has no issuer, and names its asset contract', async () => {
    await assert.rejects(resolve('XLM', fx()), (e: unknown) =>
      e instanceof InputError && /native asset/.test(e.message) && e.message.includes('CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA'));
  });
});

describe('fixture reader', () => {
  it('throws on reads that were not recorded, so tests cannot pass by accident', async () => {
    await assert.rejects(fx().account('GDQE7IXJ4HUHV6RQHIUPRJSEZE4DRS5WY577O2FY6YQ5LVWZ7JZTU2V5'.replace('GDQE', 'GDQF')), /fixture missing/);
  });
});

// ---------------------------------------------------------------- adapters in isolation

function ctx(storage: { key: unknown; val: unknown }[], spec: any[] = [], calls: Record<string, unknown> = {}) {
  const notes: string[] = [];
  const reader = {
    call: async (_id: string, fn: string, args: any[] = []) => {
      const k = `${fn}(${args.map((a) => a.v).join(',')})`;
      return k in calls ? { ok: true, value: calls[k] } : { ok: false, error: `no ${k}` };
    },
  } as unknown as ChainReader;
  return { id: 'CSELF', instance: { executable: { kind: 'wasm' as const, hash: 'x' }, storage }, spec, reader, notes };
}
const G1 = 'GDXXIU24VDETZWRNH5NPRNK5F36MTFIF5MSSIYQ4CMSHAKLKSDUVCN3C';
const C1 = 'CAJ4WISNJNHNL6EMO75K7L4EBMUUNFTAQ3MFAQAFNLYRTB72B2NYJIIX';

describe('storage adapter', () => {
  it('labels {role: x} keys, keyed sets, and skips asset/metadata keys', async () => {
    const f = await storageAdapter.find(ctx([
      { key: { role: 'blocklister' }, val: G1 },
      { key: ['Minters', C1], val: G1 },
      { key: ['MintAsset'], val: C1 },
      { key: 'METADATA', val: { name: 'x' } },
    ]));
    assert.deepEqual(f.map((x) => `${x.role}=${x.holder.slice(0, 4)}`), [
      'blocklister=GDXX', 'Minters=CAJ4', 'Minters (value)=GDXX',
    ]);
  });
});

describe('getters adapter', () => {
  it('calls only zero-arg address getters and skips asset getters', async () => {
    const spec = [
      { name: 'get_owner', inputs: [], output: 'option<address>' },
      { name: 'get_mint_asset', inputs: [], output: 'address' },
      { name: 'decimals', inputs: [], output: 'other' },
      { name: 'has_role', inputs: [{ name: 'a', type: 'scSpecTypeAddress' }], output: 'other' },
      { name: 'controllers', inputs: [], output: 'vec<address>' },
    ];
    const f = await gettersAdapter.find(ctx([], spec, { 'get_owner()': G1, 'controllers()': [G1, C1] }));
    assert.deepEqual(f.map((x) => x.role), ['owner', 'controllers', 'controllers']);
  });
});

describe('access-control adapter', () => {
  it('enumerates roles and members', async () => {
    const spec = ['get_existing_roles', 'get_role_member_count', 'get_role_member'].map((name) => ({
      name, inputs: name === 'get_existing_roles' ? [] : [{ name: 'role', type: 'scSpecTypeSymbol' }], output: 'other',
    }));
    const c = ctx([], spec, {
      'get_existing_roles()': ['MINTER_ROLE'],
      'get_role_member_count(MINTER_ROLE)': 2,
      'get_role_member(MINTER_ROLE,0)': G1,
      'get_role_member(MINTER_ROLE,1)': C1,
    });
    assert.ok(accessControlAdapter.applies(c));
    const f = await accessControlAdapter.find(c);
    assert.deepEqual(f.map((x) => x.holder), [G1, C1]);
  });
  it('notes when roles exist but cannot be listed', async () => {
    const spec = ['get_role_member_count', 'get_role_member'].map((name) => ({ name, inputs: [], output: 'other' }));
    const c = ctx([], spec);
    assert.deepEqual(await accessControlAdapter.find(c), []);
    assert.equal(c.notes.length, 1);
  });
});
