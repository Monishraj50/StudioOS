'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const loadTs = require('./load-ts.cjs');
const { overLimits } = loadTs('src/shared/tokenLimits.ts');

const used = (m) => (id) => m[id] ?? 0;

test('agentDefault covers an agent with no own limit', () => {
  const over = overLimits({
    limits: { agentDefault: { period: 'day', cap: 100 } },
    managed: ['a', 'b'], counted: ['a', 'b'], used: used({ a: 150, b: 50 })
  });
  assert.deepEqual([...over.keys()], ['a']);
});

test('an own limit wins over the default', () => {
  const over = overLimits({
    limits: { agentDefault: { period: 'day', cap: 100 }, agents: { a: { period: 'day', cap: 500 } } },
    managed: ['a'], counted: ['a'], used: used({ a: 150 })
  });
  assert.equal(over.size, 0);
});

test('no default and no own limit: nothing trips', () => {
  const over = overLimits({ limits: {}, managed: ['a'], counted: ['a'], used: used({ a: 1e9 }) });
  assert.equal(over.size, 0);
});
