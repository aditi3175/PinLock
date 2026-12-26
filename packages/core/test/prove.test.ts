// Offline tests for the prove step, replaying the mainnet fixture
// (recorded with `npm run scan:record`, which runs resolve + prove).

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { loadFixture, bySigner, prove, renderText, resolve, type ChainReader, type Proof, type Resolution } from '../src/index.ts';

const fx = () => loadFixture(new URL('./fixtures/mainnet.json', import.meta.url));
const sx = () => loadFixture(new URL('./fixtures/synthetic-assets.json', import.meta.url)); // made-up assets, see the fixture

async function run(input: string, reader = fx()) {
  const r = await resolve(input, reader);
  return { r, proofs: await prove(r, reader) };
}

const find = (ps: Proof[], at: string, fn: string) => {
  const p = ps.find((x) => x.at === at && x.fn === fn);
  assert.ok(p, `no proof for ${at.slice(0, 4)}.${fn}`);
  return p!;
};

const SYNA_SAC = 'CAE3G4WWM73QY3BCRYO47WVVPQLNMJSKNM4NO6PCU3AGWG6A5TTTCXHE';
const SYNA_ADMIN = 'CAZJJ3UYJ77A6LMAU6AA63BHX6RHA4OHL3EBIMLVJERI5OWPO73WFCL5';
const SYNTHB_SAC = 'CDPVB4YQEVIGUR25LP5CAM5WNOUPWXQR5ZCGICNPDJPZQ7BG44JIEH77';
const SYNTHB_ADMIN = 'CB6FI5EZHN4BFTCFPRQ5GCBELZQVVPGTXMDYYUH6XE2EP324J62ZG34X';
const SYNTHB_KEY = 'GANDOFZYRJPXCT32EF3LGXZSTJZFL4USXU3GWGZMMP3AY72Y5NMFU3O2';
const USDY_ADMIN = 'CCD3RTQ4YBRLNPIVPT7LQUGT7VXZFIYYOG7ISGOCFMHUT6C6QT6MMBCH';
const USDY_OWNER = 'GDJGIQ2CAX7KJUPZAJXCWLFWICLTI2OGCLWZDVX4HCQN7KAF7L3ACSE3';

describe('prove: synthetic asset SYNA', async () => {
  const { r, proofs } = await run('SYNA:GDYEMJHNIPMZMRDND5OIR5O3K4C3PILFSMZEUDHWGSPMNIKWRYOZTEJK', sx());

  it('SAC admin powers need the admin contract', () => {
    assert.deepEqual(find(proofs, SYNA_SAC, 'set_admin').signers, [SYNA_ADMIN]);
    assert.deepEqual(find(proofs, SYNA_SAC, 'mint').signers, [SYNA_ADMIN]);
  });

 it('asset G: recording-auth proves the signer set for blocklist', () => {
    const p = find(proofs, SYNA_ADMIN, 'blocklist');
    assert.ok(p.proven);
    assert.deepEqual(p.signers, ['GDKZOHERZDZCMYZAABQISTZIC2NCJCTK6N23GFLIERKL6R3Z45Q7BYEP']);
  });

  it('upgrade needs the admin account, pause needs the pauser', () => {
    assert.deepEqual(find(proofs, SYNA_ADMIN, 'upgrade').signers, ['GCWVMYKMD3A7UK6SGV27KCYGXYE4GTCHDUC3CNCGQ6YHKVC5IOWOEQWU']);
    assert.deepEqual(find(proofs, SYNA_ADMIN, 'pause').signers, ['GDDNMCLOIIAF5V4GTNBLAAPEOY66DJEWTV7W4GRPYNUIU2P5U6T3EGRR']);
  });

  it('groups proofs by signer with the roles that signer holds', () => {
    const s = bySigner(r, proofs).find((x) => x.signer === 'GDKZOHERZDZCMYZAABQISTZIC2NCJCTK6N23GFLIERKL6R3Z45Q7BYEP');
    assert.ok(s);
    assert.ok(s!.roles.some((x) => x.startsWith('blocklister@')));
    assert.deepEqual(s!.canCall.map((c) => c.fn).sort(), ['blocklist', 'unblocklist']);
  });
});

describe('prove: synthetic asset SYNTHB', async () => {
  const { proofs } = await run('SYNTHB:GD6GY3I46I2PV4NV3NUJHJEWNX2I46MDWHVI6XDIKGVKV7NOPLM23SJU', sx());

  it('upgrading the admin contract needs one account', () => {
    const p = find(proofs, SYNTHB_ADMIN, 'upgrade');
    assert.ok(p.proven);
    assert.deepEqual(p.signers, [SYNTHB_KEY]);
  });

  it('SAC admin is the admin contract', () => {
    assert.deepEqual(find(proofs, SYNTHB_SAC, 'set_admin').signers, [SYNTHB_ADMIN]);
  });

  it('skips role functions honestly when role names are unknown', () => {
    const p = find(proofs, SYNTHB_ADMIN, 'grant_role');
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
  const A = 'GDKZOHERZDZCMYZAABQISTZIC2NCJCTK6N23GFLIERKL6R3Z45Q7BYEP';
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

describe('prove: recorded fixtures have no unchecked zero-signer successes', () => {
  for (const [asset, reader] of [['SYNA:GDYEMJHNIPMZMRDND5OIR5O3K4C3PILFSMZEUDHWGSPMNIKWRYOZTEJK', sx], ['SYNTHB:GD6GY3I46I2PV4NV3NUJHJEWNX2I46MDWHVI6XDIKGVKV7NOPLM23SJU', sx], ['USDY', fx]] as const) {
    it(asset, async () => {
      const { proofs } = await run(asset, reader());
      for (const p of proofs) {
        const zero = p.attempts.some((a) => a.ok && a.signers.length === 0 && a.phase !== 'realistic');
        if (zero) assert.ok(p.attempts.some((a) => a.phase === 'realistic'), `${p.fn} was not re-checked`);
        if (p.status === 'open') assert.ok(p.attempts.some((a) => a.phase === 'realistic' && a.ok && a.signers.length === 0));
      }
    });
  }
});
