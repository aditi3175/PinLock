// node --test scripts/test-blend.test.mjs (part of npm run verify)
// The proofs writer of scripts/test-blend.mjs must never record a run under
// another entry's key (it once wrote the integration run over `fork`).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { LABELS, planWrite } from './test-blend.mjs';

const TREES = { 'f3c8edf': 'tree-upstream', '89868ae': 'tree-fork' };
const treeAt = (c) => TREES[c] ?? `tree-of-${c}`;
const file = () => ({
  upstream: { what: LABELS.upstream.what, tree: 'tree-upstream', passed: 481 },
  fork: { what: LABELS.fork.what, tree: 'tree-fork', passed: 481 },
  integration: { what: LABELS.integration.what, tree: 'tree-int-old', passed: 486 },
});
const run = (tree, passed = 488) => ({ tree, passed, failed: 0, total: passed });

describe('test-blend: planWrite', () => {
  it('records an integration run under its own key and keeps the others byte-identical', () => {
    const before = file();
    const next = planWrite(before, 'integration', run('tree-int-new'), treeAt);
    assert.equal(next.integration.tree, 'tree-int-new');
    assert.equal(next.integration.what, LABELS.integration.what);
    assert.deepEqual(next.upstream, before.upstream);
    assert.deepEqual(next.fork, before.fork);
    assert.deepEqual(before, file(), 'the input object is not modified');
  });

  it('refuses the mistake that happened: an integration run recorded as `fork`', () => {
    assert.throws(() => planWrite(file(), 'fork', run('tree-int-new'), treeAt), /--label fork records the SDK-30 fork.*refusing to overwrite/);
  });

  it('accepts a re-run of a fixed baseline on its own commit tree', () => {
    const next = planWrite(file(), 'fork', run('tree-fork', 481), treeAt);
    assert.equal(next.fork.tree, 'tree-fork');
  });

  it('refuses a tree that another entry already records', () => {
    assert.throws(() => planWrite(file(), 'integration', run('tree-fork'), treeAt), /already recorded as "fork"/);
  });

  it('refuses a missing or unknown label', () => {
    assert.throws(() => planWrite(file(), undefined, run('x'), treeAt), /--label is required/);
    assert.throws(() => planWrite(file(), 'forkk', run('x'), treeAt), /unknown --label forkk/);
  });
});
