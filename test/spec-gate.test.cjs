'use strict';

/**
 * Spec gate (Phase 6): a lightweight tripwire on the todo/blocked → doing
 * move, catching a task with no real description before an agent starts
 * building blind. See src/shared/specGate.ts for the policy; this pins the
 * boundary cases that policy is supposed to catch and the ones it must not.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const loadTs = require('./load-ts.cjs');

const { specGateCheck } = loadTs('src/shared/specGate.ts');

test('blocks an empty or missing description', () => {
  assert.equal(specGateCheck(undefined).ok, false);
  assert.equal(specGateCheck('').ok, false);
  assert.equal(specGateCheck('   ').ok, false);
});

test('blocks a too-short description', () => {
  assert.equal(specGateCheck('fix the bug').ok, false);
});

test('blocks common placeholders regardless of case/punctuation', () => {
  for (const text of ['TBD', 'tbd.', 'todo', 'wip', 'n/a', 'none', 'fix it', 'fix it!', 'do this']) {
    assert.equal(specGateCheck(text).ok, false, `expected "${text}" to be blocked`);
  }
});

test('passes a real description', () => {
  const result = specGateCheck('Add a retry with backoff around the hive commit queue flush so a transient git lock does not drop a delivery.');
  assert.equal(result.ok, true);
  assert.equal(result.reason, undefined);
});
