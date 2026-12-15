'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const loadTs = require('./load-ts.cjs');
const { parsePlanRequest } = loadTs('src/shared/planRequest.ts');

test('a full plan is read with tasks, hires and questions', () => {
  const p = parsePlanRequest({
    title: 'Pomodoro app', report: 'Build a timer.',
    tasks: [{ title: 'Design spec', role: 'UX Designer' }, { title: 'Build UI', role: 'Frontend Engineer', agent: 'frontend-engineer-x', deps: ['Design spec'] }, 'QA pass'],
    hires: ['UX Designer', { role: 'QA Engineer' }],
    questions: [{ q: 'Dark mode?', options: ['Yes', { label: 'No' }] }, 'Which browser?']
  }, 'plan-1', '2026-12-15T00:00:00Z');
  assert.equal(p.title, 'Pomodoro app');
  assert.equal(p.tasks.length, 3);
  assert.deepEqual(p.tasks[1], { title: 'Build UI', role: 'Frontend Engineer', agent: 'frontend-engineer-x', deps: ['Design spec'] });
  assert.equal(p.tasks[2].title, 'QA pass');
  assert.deepEqual(p.hires, ['UX Designer', 'QA Engineer']);
  assert.deepEqual(p.questions[0], { q: 'Dark mode?', options: ['Yes', 'No'] });
  assert.deepEqual(p.questions[1], { q: 'Which browser?', options: undefined });
});

test('a plan without a title or a report is refused', () => {
  assert.equal(parsePlanRequest({ report: 'x' }, 'a', ''), null);
  assert.equal(parsePlanRequest({ title: 'x' }, 'a', ''), null);
  assert.equal(parsePlanRequest('nonsense', 'a', ''), null);
});

test('summary is accepted for report, and junk entries are dropped', () => {
  const p = parsePlanRequest({ title: 'T', summary: 'S', tasks: [{}, 5, { title: '  ' }], hires: [null, ''], questions: [{}, { question: 'Q?' }] }, 'b', '');
  assert.equal(p.report, 'S');
  assert.deepEqual(p.tasks, []);
  assert.deepEqual(p.hires, []);
  assert.deepEqual(p.questions, [{ q: 'Q?', options: undefined }]);
});
