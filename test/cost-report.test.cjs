'use strict';
// Ledger rows are running totals per agent (main/costLifetime.ts): a turn's cost is the rise since that agent's
// previous row, a drop is a counter reset, and a repeated sample adds nothing.
const test = require('node:test');
const assert = require('node:assert/strict');
const loadTs = require('./load-ts.cjs');
const { costReport, parseLedger, ledgerTurns, cardCosts, GOD_SHARE_ALERT } = loadTs('src/shared/costReport.ts');

const NOW = new Date(2026, 11, 16, 15, 0, 0).getTime(); // a Wednesday
const DAY = 86400000;
const row = (agent, usd, ts, work = 0) => ({ agent_id: agent, ts, usd, input: 0, output: 0, cache_creation: work });

test('running totals become per-turn rises; a repeat adds nothing; a drop is a reset', () => {
  const t = NOW - 10000;
  const turns = ledgerTurns([row('fe', 1, t, 100), row('fe', 1, t + 1, 100), row('fe', 3, t + 2, 250), row('fe', 0.5, t + 3, 40)]);
  assert.deepEqual(turns.map((x) => x.usd), [1, 2, 0.5]);
  assert.deepEqual(turns.map((x) => x.workTokens), [100, 150, 40]);
});

test('today and this week are split, per agent, biggest first; the row before a period still counts as the base', () => {
  const rows = [
    row('qa', 5, NOW - 6 * DAY), // last week (Monday is 2 days back)
    row('fe', 1, NOW - 1 * DAY, 10), // this week, not today
    row('fe', 5, NOW - 1000, 60), // today: +4
    row('god', 2, NOW - 1000)
  ];
  const r = costReport(rows, NOW);
  assert.equal(r.today.totalUsd, 6);
  assert.deepEqual(r.today.agents.map((a) => a.agentId), ['fe', 'god']);
  assert.equal(r.today.agents[0].workTokens, 50);
  assert.equal(r.week.totalUsd, 7);
});

test('the orchestrator share is null while the day is small, and a ratio after', () => {
  assert.equal(costReport([row('god', 1, NOW - 1000)], NOW).godShareToday, null);
  const r = costReport([row('god', 3, NOW - 1000), row('fe', 3, NOW - 1000)], NOW);
  assert.equal(r.godShareToday, 0.5);
  assert.ok(r.godShareToday > GOD_SHARE_ALERT);
});

test('torn lines and zero rows are ignored', () => {
  const rows = parseLedger(`${JSON.stringify(row('fe', 0, NOW - 2000))}\n{"agent_id":"fe"\n${JSON.stringify(row('fe', 2, NOW - 1000))}`);
  assert.equal(costReport(rows, NOW).today.turns, 1);
});

test('a card costs its assignee\'s rises between start and done, plus a minute', () => {
  const t0 = NOW - 3600000;
  const rows = [
    row('fe', 4, t0 - 5000, 10), // before the card: the base
    row('fe', 5, t0 + 1000, 13), // +1
    row('fe', 7, t0 + 600000 + 30000, 16), // +2, inside the tail
    row('fe', 12, t0 + 600000 + 120000, 20), // after the tail
    row('qa', 7, t0 + 2000) // someone else
  ];
  const cards = [{ id: 'C-1', title: 'x', assignee: 'fe', status: 'done', startedAt: new Date(t0).toISOString(), doneAt: new Date(t0 + 600000).toISOString() },
    { id: 'C-2', title: 'open', assignee: 'fe', status: 'doing', startedAt: new Date(t0).toISOString() }];
  const out = cardCosts(rows, cards, 0);
  assert.equal(out.length, 1);
  assert.equal(out[0].usd, 3);
  assert.equal(out[0].workTokens, 6);
});
