// Offline tests for the prove step, replaying the mainnet fixture
// (recorded with `npm run scan:record`, which runs resolve + prove).

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { loadFixture, bySigner, prove, renderText, resolve, type ChainReader, type Proof, type Resolution } from '../src/index.ts';

const fx = () => loadFixture(new URL('./fixtures/mainnet.json', import.meta.url));

async function run(input: string) {
  const reader = fx();
  const r = await resolve(input, reader);
  return { r, proofs: await prove(r, reader) };
}

const find = (ps: Proof[], at: string, fn: string) => {
  const p = ps.find((x) => x.at === at && x.fn === fn);
  assert.ok(p, `no proof for ${at.slice(0, 4)}.${fn}`);
  return p!;
};

const USDC_SAC = 'CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75';
const USDC_ADMIN = 'CCPLJV7AKKFIE4LXFVUWZXDI2HNLEC7U3CQHAMVDLYHQFGMGVTCR4D5W';
const PYUSD_SAC = 'CCCRWH6Q3FNP3I2I57BDLM5AFAT7O6OF6GKQOC6SSJNDAVRZ57SPHGU2';
const PYUSD_ADMIN = 'CAKBVGHJIK2HPP5JPT2UOP27O2IMKIUUCFGP3LOOMGCZLE3NP73Z44H6';
const PYUSD_KEY = 'GBBTCFCNG3YHPZSEPOR3RKCW4HFJQDVAEGFQZ5GS6R7SDK3AQZ5Z2LGW';
const USDY_ADMIN = 'CCD3RTQ4YBRLNPIVPT7LQUGT7VXZFIYYOG7ISGOCFMHUT6C6QT6MMBCH';
const USDY_OWNER = 'GDJGIQ2CAX7KJUPZAJXCWLFWICLTI2OGCLWZDVX4HCQN7KAF7L3ACSE3';

describe('prove: USDC', async () => {
  const { r, proofs } = await run('USDC');

  it('SAC admin powers need the admin contract', () => {
    assert.deepEqual(find(proofs, USDC_SAC, 'set_admin').signers, [USDC_ADMIN]);
    assert.deepEqual(find(proofs, USDC_SAC, 'mint').signers, [USDC_ADMIN]);
  });

 it('asset G: recording-auth proves the signer set for blocklist', () => {
    const p = find(proofs, USDC_ADMIN, 'blocklist');
    assert.ok(p.proven);
    assert.deepEqual(p.signers, ['GDXXIU24VDETZWRNH5NPRNK5F36MTFIF5MSSIYQ4CMSHAKLKSDUVCN3C']);
  });

  it('upgrade needs the admin account, pause needs the pauser', () => {
    assert.deepEqual(find(proofs, USDC_ADMIN, 'upgrade').signers, ['GDUCZFFNH744QQOAHL4QXIDY5S5RCDGRLMOS5EUXY32KSCCY5AFA6JVE']);
    assert.deepEqual(find(proofs, USDC_ADMIN, 'pause').signers, ['GCTHERMTWQLKMAI5AETB3L2HJ7U27TGCPROAIPA3WIEXMF6Q7RTU2JOK']);
  });

  it('groups proofs by signer with the roles that signer holds', () => {
    const s = bySigner(r, proofs).find((x) => x.signer === 'GDXXIU24VDETZWRNH5NPRNK5F36MTFIF5MSSIYQ4CMSHAKLKSDUVCN3C');
    assert.ok(s);
    assert.ok(s!.roles.some((x) => x.startsWith('blocklister@')));
    assert.deepEqual(s!.canCall.map((c) => c.fn).sort(), ['blocklist', 'unblocklist']);
  });
});

describe('prove: PYUSD', async () => {
  const { proofs } = await run('PYUSD');

  it('upgrading the admin contract needs one account', () => {
    const p = find(proofs, PYUSD_ADMIN, 'upgrade');
    assert.ok(p.proven);
    assert.deepEqual(p.signers, [PYUSD_KEY]);
  });

  it('SAC admin is the admin contract', () => {
    assert.deepEqual(find(proofs, PYUSD_SAC, 'set_admin').signers, [PYUSD_ADMIN]);
  });

  it('skips role functions honestly when role names are unknown', () => {
    const p = find(proofs, PYUSD_ADMIN, 'grant_role');
    assert.equal(p.proven, false);
    assert.match(p.skipped ?? '', /no role names known/);
    assert.equal(p.attempts.length, 0);
  });
});

describe('prove: USDY', async () => {
  const { proofs } = await run('USDY');

  it('USDY CCD3…: recording-auth proves the signer set for grant_role', () => {
    assert.deepEqual(find(proofs, USDY_ADMIN, 'grant_role').signers, [USDY_OWNER]);
  });

  it('reports a failed upgrade simulation as not proven, with the error', () => {
    const p = find(proofs, USDY_ADMIN, 'upgrade');
    assert.equal(p.proven, false);
    assert.equal(p.status, 'not-proven');
    assert.ok(p.attempts.length > 0);
    assert.match(p.attempts.at(-1)!.error ?? '', /Error\(Contract, #\d+\)/);
  });
});

describe('prove: rules', () => {
  function fakeReader(spec: any[], answer: (fn: string, args: any[]) => any): ChainReader {
    return {
      net: 'mainnet', passphrase: '', ledger: () => 1,
      instance: async () => null, account: async () => null,
      spec: async () => spec,
      call: async (_id: string, fn: string, args: any[] = []) => answer(fn, args),
    } as unknown as ChainReader;
  }
  const C = 'CAJ4WISNJNHNL6EMO75K7L4EBMUUNFTAQ3MFAQAFNLYRTB72B2NYJIIX';
  const A = 'GDXXIU24VDETZWRNH5NPRNK5F36MTFIF5MSSIYQ4CMSHAKLKSDUVCN3C';
  const B = 'GDJGIQ2CAX7KJUPZAJXCWLFWICLTI2OGCLWZDVX4HCQN7KAF7L3ACSE3';
  const res = (): Resolution => ({
    input: C, network: 'mainnet', ledger: 1, target: C, notes: [],
    nodes: { [C]: { address: C, kind: 'contract', wasmHash: 'aa'.repeat(32), adapters: ['getters'] } },
    roles: [A, B].map((h, i) => ({
      at: C, role: i ? 'owner' : 'pauser', holder: h, holderKind: 'account' as const, sources: [],
      powers: [], powerBasis: 'unknown' as const, pinlock: 'not-visible' as const, depth: 1,
    })),
  });

  it('tries each role holder as the operator and keeps only those that succeed', async () => {
    const spec = [{ name: 'pause', inputs: [{ name: 'operator', type: 'scSpecTypeAddress' }], output: 'none' }];
    const reader = fakeReader(spec, (_fn, args) =>
      args[0].v === B ? { ok: true, value: null, signers: [B] } : { ok: false, error: 'Error(Contract, #1)' });
    const [p] = await prove(res(), reader);
    assert.equal(p.attempts.length, 2);
    assert.ok(p.proven);
    assert.deepEqual(p.signers, [B]);
  });

  it('upgrade is simulated with the contract\'s own current hash (a no-op)', async () => {
    const spec = [{ name: 'upgrade', inputs: [{ name: 'new_wasm_hash', type: 'scSpecTypeBytesN' }], output: 'none' }];
    let seen = '';
    const reader = fakeReader(spec, (_fn, args) => { seen = args[0].v; return { ok: true, value: null, signers: [A] }; });
    await prove(res(), reader);
    assert.equal(seen, 'aa'.repeat(32));
  });

  const mintSpec = [{ name: 'mint', inputs: [{ name: 'to', type: 'scSpecTypeAddress' }, { name: 'amount', type: 'scSpecTypeI128' }], output: 'none' }];

  it('early return on a tiny amount is NOT reported as open', async () => {
    // Like a contract that does `if amount < MIN { return }` before require_auth.
    const reader = fakeReader(mintSpec, (_fn, args) =>
      BigInt(args[1].v) < 1_000_000n ? { ok: true, value: null, signers: [] } : { ok: true, value: null, signers: [B] });
    const [p] = await prove(res(), reader);
    assert.notEqual(p.status, 'open');
    assert.equal(p.status, 'needs-signers');
    assert.deepEqual(p.signers, [B]);
    assert.equal(p.attempts.at(-1)!.phase, 'realistic');
  });

  it('early return, and the realistic re-check fails: unproven, not open', async () => {
    const reader = fakeReader(mintSpec, (_fn, args) =>
      BigInt(args[1].v) < 1_000_000n ? { ok: true, value: null, signers: [] } : { ok: false, error: 'Error(Contract, #4)' });
    const [p] = await prove(res(), reader);
    assert.equal(p.status, 'unproven-no-auth');
    assert.equal(p.proven, false);
    assert.deepEqual(p.signers, []);
  });

  it('early return on an empty list stays unproven (a non-empty list cannot be built)', async () => {
    const spec = [{ name: 'blocklist', inputs: [{ name: 'accounts', type: 'scSpecTypeVec' }], output: 'none' }];
    const calls: unknown[] = [];
    const reader = fakeReader(spec, (_fn, args) => { calls.push(args); return { ok: true, value: null, signers: [] }; });
    const [p] = await prove(res(), reader);
    assert.equal(p.status, 'unproven-no-auth');
    assert.equal(calls.length, 1, 'no realistic call is sent');
    assert.match(p.attempts.at(-1)!.args, /non-empty list/);
  });

  it('open only when realistic args also need zero signers', async () => {
    const seen: string[] = [];
    const reader = fakeReader(mintSpec, (_fn, args) => { seen.push(args[1].v); return { ok: true, value: null, signers: [] }; });
    const [p] = await prove(res(), reader);
    assert.equal(p.status, 'open');
    assert.ok(p.proven);
    assert.deepEqual(seen, ['1', '10000000000']);
  });

  it('the realistic re-check uses a real holder, not a placeholder', async () => {
    let to = '';
    const reader = fakeReader(mintSpec, (_fn, args) => { if (args[1].v !== '1') to = args[0].v; return { ok: true, value: null, signers: [] }; });
    await prove(res(), reader);
    assert.equal(to, A);
  });

  it('rendered text never says "anyone can" for an unproven zero-signer success', async () => {
    const reader = fakeReader(mintSpec, (_fn, args) =>
      args[1].v === '1' ? { ok: true, value: null, signers: [] } : { ok: false, error: 'Error(Contract, #4)' });
    const r = res();
    const text = renderText(r, await prove(r, reader));
    assert.doesNotMatch(text, /anyone can/i);
    assert.match(text, /unproven: succeeded without auth on placeholder args, check manually/);
  });

  it('never proves anything from a failed simulation', async () => {
    const spec = [{ name: 'clawback', inputs: [{ name: 'from', type: 'scSpecTypeAddress' }, { name: 'amount', type: 'scSpecTypeI128' }], output: 'none' }];
    const [p] = await prove(res(), fakeReader(spec, () => ({ ok: false, error: 'Error(Contract, #9)' })));
    assert.equal(p.proven, false);
    assert.deepEqual(p.signers, []);
  });

  it('skips functions whose arguments it cannot build', async () => {
    const spec = [{ name: 'migrate', inputs: [{ name: 'data', type: 'scSpecTypeBytes' }], output: 'none' }];
    const [p] = await prove(res(), fakeReader(spec, () => { throw new Error('should not be called'); }));
    assert.match(p.skipped ?? '', /data: Bytes/);
  });

  it('ignores non-sensitive functions', async () => {
    const spec = [{ name: 'balance', inputs: [{ name: 'id', type: 'scSpecTypeAddress' }], output: 'other' }];
    assert.deepEqual(await prove(res(), fakeReader(spec, () => { throw new Error('no'); })), []);
  });
});

describe('prove: mainnet fixture has no unchecked zero-signer successes', () => {
  for (const asset of ['USDC', 'PYUSD', 'USDY']) {
    it(asset, async () => {
      const { proofs } = await run(asset);
      for (const p of proofs) {
        const zero = p.attempts.some((a) => a.ok && a.signers.length === 0 && a.phase !== 'realistic');
        if (zero) assert.ok(p.attempts.some((a) => a.phase === 'realistic'), `${p.fn} was not re-checked`);
        if (p.status === 'open') assert.ok(p.attempts.some((a) => a.phase === 'realistic' && a.ok && a.signers.length === 0));
      }
    });
  }
});
