'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');
const { quickFix, isQuickFixCard, QUICK_FIX_TEMP, QUICK_FIX_TEMP_MODEL } = loadTs('src/main/quickFix.ts');

function fake(agents = { fe: { name: 'Frontend' }, old: { name: 'Old', archived: true }, god: { name: 'Michael', isGod: true } }) {
  const cards = []; const sent = [];
  return {
    cards, sent,
    hive: {
      enabled: () => true,
      registry: () => ({ agents, godId: 'god' }),
      addTask: (t) => { cards.push(t); return true; },
      send: (m, from) => { sent.push({ ...m, from }); }
    }
  };
}

test('to an agent: a doing card, a message from the human naming it, nothing to the orchestrator', () => {
  const f = fake();
  const r = quickFix({ text: 'Make the button blue', target: 'fe' }, { hive: f.hive, spawnRequestsDir: () => null, defaultCwd: () => '', now: () => 1000 });
  assert.equal(r.ok, true);
  assert.equal(f.cards[0].status, 'doing');
  assert.equal(f.cards[0].assignee, 'fe');
  assert.ok(isQuickFixCard(f.cards[0]));
  assert.equal(f.sent.length, 1);
  assert.equal(f.sent[0].to, 'fe');
  assert.equal(f.sent[0].from, 'human');
  assert.equal(f.sent[0].work, r.cardId);
  assert.match(f.sent[0].body, /to "human" with "act":"done"/);
});

test('refuses the orchestrator, an archived agent, an unknown one and empty text', () => {
  const f = fake();
  const deps = { hive: f.hive, spawnRequestsDir: () => null, defaultCwd: () => '' };
  assert.equal(quickFix({ text: 'x', target: 'god' }, deps).ok, false);
  assert.equal(quickFix({ text: 'x', target: 'old' }, deps).ok, false);
  assert.equal(quickFix({ text: 'x', target: 'nobody' }, deps).ok, false);
  assert.equal(quickFix({ text: '  ', target: 'fe' }, deps).ok, false);
  assert.equal(f.cards.length, 0);
  assert.equal(f.sent.length, 0);
});

test('to a temp: a spawn request on Haiku, from the person, with its own card', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qf-'));
  const f = fake();
  const r = quickFix({ text: 'Fix the typo in README', target: QUICK_FIX_TEMP }, { hive: f.hive, spawnRequestsDir: () => dir, defaultCwd: () => '/proj', now: () => 5000 });
  assert.equal(r.ok, true);
  const req = JSON.parse(fs.readFileSync(path.join(dir, `${r.cardId}.json`), 'utf8'));
  assert.equal(req.origin, 'inbound');
  assert.equal(req.model, QUICK_FIX_TEMP_MODEL);
  assert.equal(req.cwd, '/proj');
  assert.equal(f.cards[0].assignee, `worker-${r.cardId}`);
  assert.equal(f.sent.length, 0);
  fs.rmSync(dir, { recursive: true, force: true });
});
