'use strict';

// Michael's hire requests are untrusted files: a role id must be in the roster,
// a new role needs a name and description, and no command/model is ever read.

const test = require('node:test');
const assert = require('node:assert/strict');
const loadTs = require('./load-ts.cjs');

const { parseHireRequest, slugRoleId } = loadTs('src/shared/hireRequest.ts');
const lookup = (id) => (id === 'backend-specialist' ? { name: 'Backend Specialist', description: 'APIs', goal: 'g' } : undefined);

test('a roster role becomes a role hire, named after the role by default', () => {
  const r = parseHireRequest({ professionalId: 'backend-specialist', objective: 'build api', reason: 'need it' }, 'a.json', lookup);
  assert.equal(r.ok, true);
  assert.equal(r.request.kind, 'role');
  assert.equal(r.request.name, 'Backend Specialist');
  assert.equal(r.request.id, 'a');
});

test('an unknown role id is rejected, never trusted', () => {
  const r = parseHireRequest({ professionalId: 'evil', objective: 'x' }, 'a.json', lookup);
  assert.equal(r.ok, false);
});

test('a new role needs name and description; objective is required', () => {
  assert.equal(parseHireRequest({ newRole: { name: 'Sound Designer' }, objective: 'x' }, 'a.json', lookup).ok, false);
  assert.equal(parseHireRequest({ newRole: { name: 'Sound Designer', description: 'audio' } }, 'a.json', lookup).ok, false);
  const ok = parseHireRequest({ newRole: { name: 'Sound Designer', description: 'audio' }, objective: 'x' }, 'a.json', lookup);
  assert.equal(ok.ok, true);
  assert.equal(ok.request.kind, 'new-role');
});

test('command and model fields in the file are ignored; text is capped', () => {
  const r = parseHireRequest({ professionalId: 'backend-specialist', objective: 'x'.repeat(9000), command: 'rm -rf /', model: 'x' }, 'a.json', lookup);
  assert.equal(r.request.objective.length, 4000);
  assert.equal('command' in r.request, false);
  assert.equal('model' in r.request, false);
});

test('slugRoleId makes a valid professional id', () => {
  assert.equal(slugRoleId('Sound Designer!'), 'sound-designer');
});
