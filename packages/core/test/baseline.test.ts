// Pinlock check baseline: what counts as a change, and how it is shown.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { baselineFrom, diffBaseline, renderChanges } from '../src/baseline.ts';
import type { PinPlan } from '../src/pinplan.ts';

const C = 'CALCXELELS46QW7LATCZJAZSTWKDHOXFYYGHY7VSHXKPWNS6YAX42PP5';
const ORACLE = 'CCGVTWV5WPW4CW7WIAG27NSKF7ZQRQSTZX3D65BRPAAZYJBGB5SKNDJ3';
const TOKEN = 'CBKBR7R7ZFBHYBPYEAKXGHG62SVBME4PUN5KHBRC2MN7AO5OZGPEIAGP';
const ADMIN = 'GBL2UDOR6GQMWYPFJKNRN7FCXOJZ5ABDOWYVVHDIHGVHRT6BIX4FNVJL';
const ADMIN2 = 'GA5JO52JUWRPPSEJAUXPPN3RYSQJ542UBTHP5ZV66PGMXDC7QB7S4A5Q';
const H1 = 'a'.repeat(64), H2 = 'b'.repeat(64);

function plan(o: { hash?: string; admin?: string; minter?: string; ledger?: number } = {}): PinPlan {
  return {
    input: C, network: 'testnet', ledger: o.ledger ?? 100, notes: ['ignored'], notPinnable: [],
    pins: [
      { dep: ORACLE, pin: 'Code', hash: o.hash ?? H1, via: 'direct', depth: 1, path: [C, ORACLE], stored: { found: true, value: { pin: 'Code', hash: H1 }, active: true, queued: false, matches: true } },
      { dep: TOKEN, pin: 'Sac', asset: 'PLD', admin: o.admin ?? ADMIN, adminExec: { kind: 'account' }, via: 'direct', depth: 1, path: [C, TOKEN] },
    ],
    notCovered: [{ at: ORACLE, role: 'minter', holder: o.minter ?? ADMIN, holderKind: 'account', sources: [], powers: [], powerBasis: 'role-name' as never, kind: 'minter', note: '' as never }],
  } as unknown as PinPlan;
}

describe('pin-plan baseline', () => {
  it('is unchanged when only the ledger, notes or stored-pin status differ', () => {
    const a = baselineFrom(plan(), 'd1');
    const b = baselineFrom({ ...plan({ ledger: 999 }), notes: [] }, 'd2');
    assert.deepEqual(diffBaseline(a, b), []);
    assert.match(renderChanges(a, b, []), /^No change since the baseline: 2 dependencies, 0 contracts' stored addresses and 1 role holders match/);
  });

  it('reports a dependency code change, a SAC admin change and a role holder change', () => {
    const a = baselineFrom(plan());
    const b = baselineFrom(plan({ hash: H2, admin: ADMIN2, minter: ADMIN2 }));
    const ch = diffBaseline(a, b);
    // Dependencies first (sorted by address: TOKEN's C B… before ORACLE's C C…), then roles.
    assert.deepEqual(ch.map((c) => `${c.kind} ${c.key}`), [`dependency ${TOKEN}`, `dependency ${ORACLE}`, `role minter at ${ORACLE}`]);
    const txt = renderChanges(a, b, ch);
    assert.match(txt, /^3 changes since the baseline \(ledger 100 -> 100\):/);
    assert.match(txt, new RegExp(`~ dependency ${ORACLE}:\\n      baseline: code ${H1}\\n      now:      code ${H2}`));
    assert.match(txt, new RegExp(`baseline: sac admin ${ADMIN} admin_code account\\n      now:      sac admin ${ADMIN2}`));
    assert.match(txt, /update the baseline/);
  });

  it('reports dependencies that appear or disappear', () => {
    const a = baselineFrom(plan());
    const p = plan();
    p.pins = p.pins.slice(0, 1);
    const ch = diffBaseline(a, baselineFrom(p));
    assert.equal(ch.length, 1);
    assert.match(renderChanges(a, baselineFrom(p), ch), new RegExp(`- dependency ${TOKEN}: gone`));
  });

  it('refuses a baseline taken for another contract', () => {
    const a = baselineFrom(plan());
    const b = { ...baselineFrom(plan()), contract: ORACLE };
    assert.match(renderChanges(a, b, diffBaseline(a, b)), /baseline is for .* but the plan is for/);
  });
});
