'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const loadTs = require('./load-ts.cjs');
const { wakesReceiver, NOTE_HOLD_MS } = loadTs('src/shared/hiveNudge.ts');

const now = Date.parse('2026-12-16T10:00:00Z');
const msg = (extra) => ({ act: 'note', from: 'fe', created_at: new Date(now - 60_000).toISOString(), ...extra });

test('a quick fix done filed as a note waits, and wakes after the hold', () => {
  assert.equal(wakesReceiver(msg({ heldFor: 'quick-fix' }), now), false);
  assert.equal(wakesReceiver(msg({ heldFor: 'quick-fix', created_at: new Date(now - NOTE_HOLD_MS - 1).toISOString() }), now), true);
});

test('a plain note from a lasting agent still wakes at once', () => {
  assert.equal(wakesReceiver(msg({}), now), true);
});
