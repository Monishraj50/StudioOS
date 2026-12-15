'use strict';

// Mail must wake an agent the hive knows even when roster.json has lost its row
// (Jim vanished from the floor that way); a retired or archived one stays asleep.

const test = require('node:test');
const assert = require('node:assert/strict');
const loadTs = require('./load-ts.cjs');
const { localDemandAllowed } = loadTs('src/shared/localDemand.ts');

const live = { archived: false, stopped: false };
const roster = (agents, restorable = []) => ({ agents, restorable });

test('an agent missing from the roster is still woken by mail', () => {
  assert.equal(localDemandAllowed('jim', live, roster([{ id: 'god' }]), 'god'), true);
  assert.equal(localDemandAllowed('jim', live, null, 'god'), true);
});

test('a roster row that retired or never started the agent keeps it asleep', () => {
  assert.equal(localDemandAllowed('jim', live, roster([{ id: 'jim', retiredOn: '2026-01-01' }]), 'god'), false);
  assert.equal(localDemandAllowed('jim', live, roster([{ id: 'jim', neverStarted: true }]), 'god'), false);
  assert.equal(localDemandAllowed('jim', live, roster([{ id: 'jim' }]), 'god'), true);
});

test('archived, stopped, held and temp agents are never woken', () => {
  for (const a of [{ archived: true }, { stopped: true }, { restoreHold: 'x' }, { onHold: true }, { role: 'temp' }]) {
    assert.equal(localDemandAllowed('jim', a, roster([]), 'god'), false);
  }
  assert.equal(localDemandAllowed('jim', undefined, roster([]), 'god'), false);
});
