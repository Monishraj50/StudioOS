'use strict';

// With task approvals on "ask", Michael's task to an agent is held, not delivered; with no gate (auto) it goes out.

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
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'md-task-gate-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'md-task-gate-ud-'));
  t.after(() => fs.rmSync(userData, { recursive: true, force: true }));
  setOfficePaths({ userData: () => userData, bundled: (n) => path.join(REPO, 'resources', n) });
  const hive = new HiveManager(() => home);
  await hive.ensureAgent({ id: 'god-1', name: 'Michael', provider: 'claude', cwd: home, isGod: true });
  await hive.ensureAgent({ id: 'bela-1', name: 'Bela', provider: 'claude', cwd: home });
  const inbox = path.join(home, 'hive', 'agents', 'bela-1', 'inbox');
  const mail = () => (fs.existsSync(inbox) ? fs.readdirSync(inbox).filter((f) => f.endsWith('.json')) : []);
  return { hive, mail };
}

test('an ask gate holds the orchestrator\'s task and logs it', async (t) => {
  const { hive, mail } = await floor(t);
  const held = [];
  hive.setTaskGate((msg, to) => { held.push([msg.id, to]); return true; });
  hive.send({ to: 'bela-1', act: 'request', subject: 'build it', body: 'x' }, 'god-1');
  assert.equal(held.length, 1);
  assert.equal(held[0][1], 'bela-1');
  assert.equal(mail().length, 0);
});

test('no gate, or a gate that lets it pass, delivers it', async (t) => {
  const { hive, mail } = await floor(t);
  hive.send({ to: 'bela-1', act: 'request', subject: 'one', body: 'x' }, 'god-1');
  hive.setTaskGate(() => false);
  hive.send({ to: 'bela-1', act: 'request', subject: 'two', body: 'x' }, 'god-1');
  assert.equal(mail().length, 2);
});

test('the gate only looks at the orchestrator\'s work for an agent', async (t) => {
  const { hive, mail } = await floor(t);
  let asked = 0;
  hive.setTaskGate(() => { asked++; return true; });
  hive.send({ to: 'bela-1', act: 'inform', subject: 'fyi', body: 'x' }, 'god-1');
  hive.send({ to: 'bela-1', act: 'request', subject: 'from a peer', body: 'x' }, 'bela-1');
  hive.send({ to: 'god-1', act: 'request', subject: 'to michael', body: 'x' }, 'bela-1');
  assert.equal(asked, 0);
  assert.equal(mail().length, 1);
});
