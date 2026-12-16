'use strict';

// Projects view (PROJECTS-VIEW-PLAN.md, phase 1): cards grouped by `work`, one-card jobs kept apart, status, folder
// and link, and the cost rule (own card first, then shared by the projects running, then "between projects").

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');

const { buildProjects, projectName, CARD_TAIL_MS, PLAN_LEAD_MS, WRAP_UP_MS } = loadTs('src/shared/projects.ts');

const T0 = Date.parse('2026-12-01T10:00:00Z');
const min = (m) => T0 + m * 60_000;
const iso = (m) => new Date(min(m)).toISOString();
// running totals per agent, as the ledger writes them
function ledger(turns) {
  const tot = new Map();
  return turns.map(([agent, m, usd]) => {
    const v = (tot.get(agent) ?? 0) + usd;
    tot.set(agent, v);
    return { agent_id: agent, ts: min(m), usd: v };
  });
}
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

test('project names: common prefix before ":" or "—", else the first title', () => {
  assert.equal(projectName(['Recipe Box: design note', 'Recipe Box: build', 'Recipe Box — QA']), 'Recipe Box');
  assert.equal(projectName(['Fix the login bug']), 'Fix the login bug');
  assert.equal(projectName(['Alpha thing', 'Beta thing']), 'Alpha thing');
  assert.equal(projectName(['Build Pomodoro Timer app', 'QA the timer'], 'pomodoro-timer'), 'Pomodoro Timer');
  assert.equal(projectName(['Tiny fix'], 'pomodoro-timer'), 'Tiny fix');
});

test('cards group by work; archive counts; the live copy wins; one-card jobs are small', () => {
  const r = buildProjects({
    cards: [
      { id: 'A-1', title: 'Box: build', status: 'done', assignee: 'dev', work: 'w1', startedAt: iso(0), doneAt: iso(30) },
      { id: 'A-2', title: 'Box: QA', status: 'in_progress', assignee: 'qa', work: 'w1', startedAt: iso(31) },
      { id: 'S-1', title: 'Tiny fix', status: 'done', assignee: 'dev', startedAt: iso(100), doneAt: iso(105) },
    ],
    archive: [
      { id: 'A-0', title: 'Box: design', status: 'done', assignee: 'des', work: 'w1', startedAt: iso(-20), doneAt: iso(-5) },
      { id: 'A-2', title: 'stale copy', status: 'done', work: 'w1' },
    ],
    rows: [],
    now: min(200),
  });
  assert.equal(r.projects.length, 1);
  const p = r.projects[0];
  assert.equal(p.name, 'Box');
  assert.equal(p.total, 3);
  assert.equal(p.done, 2);
  assert.equal(p.status, 'active');
  assert.equal(p.cards.find((c) => c.id === 'A-2').title, 'Box: QA');
  assert.equal(p.startedAt, min(-20));
  assert.equal(p.endedAt, null);
  assert.equal(r.small.length, 1);
  assert.equal(r.small[0].name, 'Tiny fix');
});

test('status: waiting on you beats blocked beats in progress; all done is done', () => {
  const mk = (cards) => buildProjects({ cards: cards.map((c, i) => ({ id: `X-${i}`, title: `P: ${i}`, work: 'w', ...c })), rows: [], now: min(10) }).projects[0].status;
  assert.equal(mk([{ status: 'done', doneAt: iso(1) }, { status: 'done', doneAt: iso(2) }]), 'done');
  assert.equal(mk([{ status: 'done' }, { status: 'in_progress' }]), 'active');
  assert.equal(mk([{ status: 'blocked' }, { status: 'in_progress' }]), 'blocked');
  assert.equal(mk([{ status: 'blocked' }, { status: 'in_progress', humanQA: [{ q: 'Which colour?' }] }]), 'waiting');
  assert.equal(mk([{ status: 'in_progress', humanQA: [{ q: 'Which colour?', a: 'Blue' }] }, { status: 'todo' }]), 'active');
});

test('cost: own open card first, then shared by the projects running, then between; total is kept', () => {
  const cards = [
    // project 1 (w1): dev works 0..30, finishes at 30
    { id: 'P1-a', title: 'One: a', status: 'done', assignee: 'dev', work: 'w1', startedAt: iso(0), doneAt: iso(30) },
    { id: 'P1-b', title: 'One: b', status: 'done', assignee: 'qa', work: 'w1', startedAt: iso(31), doneAt: iso(40) },
    // project 2 (w2): des works 20..60
    { id: 'P2-a', title: 'Two: a', status: 'done', assignee: 'des', work: 'w2', startedAt: iso(20), doneAt: iso(60) },
    { id: 'P2-b', title: 'Two: b', status: 'done', assignee: 'dev', work: 'w2', startedAt: iso(45), doneAt: iso(55) },
  ];
  const rows = ledger([ // in time order: the ledger keeps running totals
    ['god', -10, 0.5],  // only project 1's lead-in (starts at -15) → project 1
    ['dev', 10, 1.0],   // P1-a open → project 1
    ['des', 25, 2.0],   // P2-a open → project 2
    ['god', 25, 0.6],   // both windows → split 0.3 / 0.3
    ['dev', 50, 0.8],   // P2-b open → project 2
    ['god', 300, 4.0],  // nothing running → between
  ]);
  const r = buildProjects({ cards, rows, now: min(400) });
  const one = r.projects.find((p) => p.name === 'One');
  const two = r.projects.find((p) => p.name === 'Two');
  close(one.usd, 1.0 + 0.3 + 0.5);
  close(two.usd, 2.0 + 0.3 + 0.8);
  close(r.betweenUsd, 4.0);
  close(r.totalUsd, 8.9);
  close(one.usd + two.usd + r.smallUsd + r.betweenUsd, r.totalUsd);
  close(one.cards.find((c) => c.id === 'P1-a').usd, 1.0);
  close(one.byAgent.find((a) => a.agentId === 'god').usd, 0.8);
  assert.equal(one.status, 'done');
  assert.equal(one.endedAt, min(40));
  assert.ok(CARD_TAIL_MS > 0 && PLAN_LEAD_MS > 0 && WRAP_UP_MS > 0);
});

test('folder from cards that name projects/<x>; link from Michael\'s output by name, else a server in the folder', () => {
  const cards = [
    { id: 'R-1', title: 'Recipe Box: build', status: 'done', work: 'w', description: 'Build it in projects/recipe-box', startedAt: iso(0), doneAt: iso(10) },
    { id: 'R-2', title: 'Recipe Box: QA', status: 'done', work: 'w', result: 'Checked projects/recipe-box/index.html', startedAt: iso(11), doneAt: iso(20) },
  ];
  const withOut = buildProjects({ cards, rows: [], now: min(30), outputs: [{ title: 'Recipe Box is live', summary: 'Done.', url: 'http://localhost:5173', at: iso(21) }] }).projects[0];
  assert.equal(withOut.folder, 'recipe-box');
  assert.equal(withOut.url, 'http://localhost:5173');
  assert.equal(withOut.summary, 'Done.');
  const withServer = buildProjects({ cards, rows: [], now: min(30), servers: [{ url: 'http://localhost:4000', cwd: '/x/hive/projects/recipe-box' }] }).projects[0];
  assert.equal(withServer.url, 'http://localhost:4000');
  const none = buildProjects({ cards, rows: [], now: min(30), outputs: [{ title: 'Habit Tracker', url: 'http://localhost:1' }] }).projects[0];
  assert.equal(none.url, null);
});

test('bad input does not throw', () => {
  const r = buildProjects({ cards: [null, {}, { id: 5 }, { id: 'ok', title: 'Lone' }], rows: [{}, { agent_id: 'x' }], outputs: [null], servers: [null], now: 0 });
  assert.equal(r.small.length, 1);
  assert.equal(r.totalUsd, 0);
});

// The test hive, when it is there: every dollar lands somewhere.
const HIVE = '/Users/monish/Documents/Test_StudioOS/hive';
test('test hive: projects + small + between equals the ledger', { skip: !fs.existsSync(path.join(HIVE, 'cost-ledger.jsonl')) }, () => {
  const { parseLedger } = loadTs('src/shared/costReport.ts');
  const read = (f, d) => { try { return JSON.parse(fs.readFileSync(path.join(HIVE, f), 'utf8')); } catch { return d; } };
  const r = buildProjects({
    cards: read('tasks.json', { tasks: [] }).tasks ?? [],
    archive: read('tasks-archive.json', { tasks: [] }).tasks ?? [],
    rows: parseLedger(fs.readFileSync(path.join(HIVE, 'cost-ledger.jsonl'), 'utf8')),
    now: Date.now(),
  });
  const sum = r.projects.reduce((s, p) => s + p.usd, 0) + r.smallUsd + r.betweenUsd;
  assert.ok(Math.abs(sum - r.totalUsd) < 1e-6, `${sum} vs ${r.totalUsd}`);
});
