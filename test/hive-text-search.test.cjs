'use strict';

/** Memory-tab text search (was missing its main-side handler) and the filter for agent-CLI listeners. */

const test = require('node:test');
const assert = require('node:assert/strict');
const loadTs = require('./load-ts.cjs');

const { searchSources, queryWords, taskLines } = loadTs('src/shared/hiveTextSearch.ts');
const { isAgentCliListener } = loadTs('src/main/serverManager.ts');

const sources = [
  { source: 'god/memory.md', text: '# Memory\n- Orchestrator only: delegate work, never implement.\n- Plan flow works: write plan-requests/<id>.json' },
  { source: 'tasks', text: 'HAG-55 Word Counter: build the page FRONTEND ENGINEER\nHAG-56 Word Counter: write the README' },
];

test('finds a phrase that is in a memory file', () => {
  const r = searchSources(sources, 'Orchestrator only');
  assert.equal(r.length, 1);
  assert.equal(r[0].source, 'god/memory.md');
});

test('finds task titles and keeps the source', () => {
  const r = searchSources(sources, 'Word Counter');
  assert.deepEqual(r.map((x) => x.source), ['tasks', 'tasks']);
});

test('a spoken sentence finds the line that carries half of its words', () => {
  const r = searchSources(sources, 'what did the orchestrator say about delegate');
  assert.equal(r[0].source, 'god/memory.md');
});

test('lines with every word come before lines with some', () => {
  const r = searchSources([{ source: 's', text: 'banana\nbanana apple' }], 'banana apple pear fig');
  assert.deepEqual(r.map((x) => x.excerpt), ['banana apple']);
  const r2 = searchSources([{ source: 's', text: 'banana\nbanana apple' }], 'banana apple');
  assert.equal(r2[0].excerpt, 'banana apple');
});

test('no words, no match, no crash', () => {
  assert.deepEqual(searchSources(sources, '   '), []);
  assert.deepEqual(searchSources(sources, 'zzzxqv'), []);
  assert.deepEqual(queryWords('a the'), ['the']); // only filler: still searched
  assert.deepEqual(queryWords('a'), []);
});

test('long lines are shortened', () => {
  const r = searchSources([{ source: 's', text: 'needle ' + 'x'.repeat(500) }], 'needle');
  assert.ok(r[0].excerpt.length <= 240);
});

test('an agent CLI listener is told apart from a project server', () => {
  assert.equal(isAgentCliListener('2.1.348'), true);
  assert.equal(isAgentCliListener(' 10.0.1 '), true);
  assert.equal(isAgentCliListener('Python'), false);
  assert.equal(isAgentCliListener('node'), false);
  assert.equal(isAgentCliListener('python3.12'), false);
});

test('card lines come from the board file shape { tasks: [...] } and from a bare list', () => {
  const card = { id: 'HAG-55', title: 'Word Counter: build the page', assignee: 'frontend-engineer', status: 'done' };
  assert.equal(taskLines({ tasks: [card] }), 'HAG-55 Word Counter: build the page frontend-engineer done');
  assert.equal(taskLines([card]), taskLines({ tasks: [card] }));
  assert.equal(taskLines(null), '');
  assert.equal(taskLines({ tasks: 'x' }), '');
  const hit = searchSources([{ source: 'tasks', text: taskLines({ tasks: [card] }) }], 'Word Counter');
  assert.equal(hit.length, 1);
});
