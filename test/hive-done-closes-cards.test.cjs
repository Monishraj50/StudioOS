'use strict';

// An agent's `done` closes its own open kanban cards by itself: the board must
// not wait for the orchestrator to move them (Bela finished, card stayed "doing").

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');

const { setOfficePaths } = loadTs('src/core/paths.ts');
const { HiveManager } = loadTs('src/main/hive.ts');
const REPO = path.resolve(__dirname, '..');

async function floor(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'md-done-cards-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'md-done-cards-ud-'));
  t.after(() => fs.rmSync(userData, { recursive: true, force: true }));
  setOfficePaths({ userData: () => userData, bundled: (n) => path.join(REPO, 'resources', n) });
  const hive = new HiveManager(() => home);
  await hive.ensureAgent({ id: 'god-1', name: 'Michael', provider: 'claude', cwd: home, isGod: true });
  await hive.ensureAgent({ id: 'bela-1', name: 'Bela', provider: 'claude', cwd: home });
  await hive.ensureAgent({ id: 'ola-1', name: 'Ola', provider: 'claude', cwd: home });
  const card = (id, assignee, status, extra = {}) => ({ id, title: id, status, assignee, dependsOn: [], priority: 1, createdAt: new Date().toISOString(), ...extra });
  hive.writeTasks([card('T-1', 'bela-1', 'doing'), card('T-2', 'bela-1', 'todo'), card('T-3', 'ola-1', 'doing'), card('T-4', 'bela-1', 'blocked')]);
  const outbox = path.join(home, 'hive', 'agents', 'bela-1', 'outbox');
  return { hive, outbox };
}

const status = (hive) => Object.fromEntries(hive.tasks().tasks.map((c) => [c.title, c.status]));

test('an unnamed done closes that agent\'s doing cards with the summary, not its unstarted todo cards', async (t) => {
  const { hive, outbox } = await floor(t);
  fs.writeFileSync(path.join(outbox, 'm-1.json'), JSON.stringify({ to: 'god', act: 'done', subject: 'finished', body: 'API is ready' }), 'utf8');
  hive.routeOnce();
  assert.deepEqual(status(hive), { 'T-1': 'done', 'T-2': 'todo', 'T-3': 'doing', 'T-4': 'blocked' });
  const t1 = hive.tasks().tasks.find((c) => c.title === 'T-1');
  assert.equal(t1.result, 'API is ready');
  assert.ok(t1.doneAt);
});

test('a done that names one card closes just that card', async (t) => {
  const { hive, outbox } = await floor(t);
  fs.writeFileSync(path.join(outbox, 'm-1.json'), JSON.stringify({ to: 'god', act: 'done', subject: 'one', body: 'x', work: hive.tasks().tasks.find((c) => c.title === 'T-2').id }), 'utf8');
  hive.routeOnce();
  assert.deepEqual(status(hive), { 'T-1': 'doing', 'T-2': 'done', 'T-3': 'doing', 'T-4': 'blocked' });
});

test('an unnamed done with nothing doing closes only the oldest todo card', async (t) => {
  const { hive, outbox } = await floor(t);
  const old = new Date(Date.now() - 60_000).toISOString();
  hive.writeTasks([
    { id: 'T-5', title: 'T-5', status: 'todo', assignee: 'bela-1', dependsOn: [], priority: 1, createdAt: new Date().toISOString() },
    { id: 'T-6', title: 'T-6', status: 'todo', assignee: 'bela-1', dependsOn: [], priority: 1, createdAt: old },
  ]);
  fs.writeFileSync(path.join(outbox, 'm-1.json'), JSON.stringify({ to: 'god', act: 'done', subject: 'finished', body: 'ok' }), 'utf8');
  hive.routeOnce();
  assert.deepEqual(status(hive), { 'T-5': 'todo', 'T-6': 'done' });
});

test('a message that is not done leaves the board alone', async (t) => {
  const { hive, outbox } = await floor(t);
  fs.writeFileSync(path.join(outbox, 'm-1.json'), JSON.stringify({ to: 'god', act: 'inform', subject: 'progress', body: 'half way' }), 'utf8');
  hive.routeOnce();
  assert.deepEqual(status(hive), { 'T-1': 'doing', 'T-2': 'todo', 'T-3': 'doing', 'T-4': 'blocked' });
});
