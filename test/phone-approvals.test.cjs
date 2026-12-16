'use strict';

// Approve from your phone (Slack DM): the messages, how a reply reads, and the main side's rules (sent once, only
// the configured person decides, only replies in its threads are taken, a late reply hears it was decided).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');

const shared = loadTs('src/shared/phoneApprovals.ts');
const { PhoneApprovals } = loadTs('src/main/phoneApprovals.ts');

const plan = { id: 'p1', title: 'Recipe Box', report: 'A small app.', tasks: [{ title: 'Build', role: 'Frontend' }], hires: ['Designer'], questions: [] };

test('plan replies: approve words approve, anything else is changes', () => {
  for (const w of ['approve', 'Approved!', 'yes', 'OK', 'lgtm', 'go ahead', ':+1:', '👍', '<@U123> approve']) assert.deepEqual(shared.parsePlanReply(w), { kind: 'approve' }, w);
  assert.deepEqual(shared.parsePlanReply('yes but use Vue'), { kind: 'changes', text: 'yes but use Vue' });
  assert.deepEqual(shared.parsePlanReply('   '), { kind: 'empty' });
  assert.equal(shared.parsePlanReply('see <https://x.dev|this>').text, 'see this');
});

test('ask replies: an option number picks it (raw position), else free text', () => {
  const ask = { ref: { q: 'Colour?', labels: ['Red', 'Blue'] }, rawIndex: [0, 2] };
  assert.deepEqual(shared.parseAskReply('2', ask), { kind: 'answer', text: 'Blue', chosen: [2] });
  assert.deepEqual(shared.parseAskReply('#1', ask), { kind: 'answer', text: 'Red', chosen: [0] });
  assert.deepEqual(shared.parseAskReply('3', ask), { kind: 'answer', text: '3' });
  assert.deepEqual(shared.parseAskReply('Green please', ask), { kind: 'answer', text: 'Green please' });
});

test('openAsks finds each open question with the ref main matches on', () => {
  const asks = shared.openAsks([
    { id: 'T-1', title: 'Theme', status: 'blocked', humanQA: [{ q: 'Dark?', askedAt: '2026-12-01T00:00:00Z', options: ['Yes', 'No'] }] },
    { id: 'T-2', title: 'Done one', status: 'done', humanQA: [{ q: 'x' }] },
    { id: 'T-3', title: 'Answered', status: 'todo', humanQA: [{ q: 'x', a: 'y' }] },
    { id: 'T-4', title: 'No askedAt', status: 'todo', humanQA: [{ q: 'Again?', a: 'no' }, { q: 'Again?' }] },
  ]);
  assert.deepEqual(asks.map((a) => a.taskId), ['T-1', 'T-4']);
  assert.deepEqual(asks[0].ref, { q: 'Dark?', askedAt: '2026-12-01T00:00:00Z', labels: ['Yes', 'No'] });
  assert.equal(asks[1].ref.nth, 1);
  assert.match(shared.askMessage(asks[0]), /1\. Yes\n2\. No/);
  assert.match(shared.planMessage(plan), /\*approve\*/);
  assert.match(shared.planMessage({ ...plan, questions: [{ q: 'Vue?' }] }), /answers/);
});

function rig(over = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'phone-'));
  const log = { dms: [], replies: [], plans: [], asks: [] };
  let n = 0;
  const deps = {
    user: () => 'U1',
    dm: async (user, text) => { log.dms.push({ user, text }); n += 1; return { ok: true, channel: 'D9', ts: `100.${n}` }; },
    reply: async (channel, ts, text) => { log.replies.push({ channel, ts, text }); },
    statePath: () => path.join(dir, 'state.json'),
    resolvePlan: (id, r) => { log.plans.push({ id, r }); return { ok: true }; },
    answerAsk: (ask, text, chosen) => { log.asks.push({ ask, text, chosen }); return { ok: true }; },
    ...over,
  };
  return { pa: new PhoneApprovals(deps), log, deps, dir };
}
const planItem = (q = 0) => ({ kind: 'plan', key: 'plan:p1', id: 'p1', title: 'Recipe Box', questions: q, text: 'PLAN' });
const reply = (text, extra = {}) => ({ channel: 'D9', ts: '200.1', thread_ts: '100.1', text, user: 'U1', place: 'dm', ...extra });

test('each item is sent once, also after a restart; off sends nothing', async () => {
  const { pa, log, deps } = rig();
  await pa.sync([planItem()]);
  await pa.sync([planItem()]);
  assert.equal(log.dms.length, 1);
  const again = new PhoneApprovals(deps);
  await again.sync([planItem()]);
  assert.equal(log.dms.length, 1);
  const off = rig({ user: () => null });
  await off.pa.sync([planItem()]);
  assert.equal(off.log.dms.length, 0);
});

test('approve in the thread approves the plan; a late reply hears it is decided', async () => {
  const { pa, log } = rig();
  await pa.sync([planItem()]);
  assert.equal(await pa.handle(reply('approve')), true);
  assert.deepEqual(log.plans, [{ id: 'p1', r: { approved: true } }]);
  assert.match(log.replies.at(-1).text, /Approved/);
  assert.equal(await pa.handle(reply('wait, no')), true);
  assert.equal(log.plans.length, 1);
  assert.match(log.replies.at(-1).text, /already decided/);
});

test('changes go back as changes; a plan with questions takes answers and is not approved outright', async () => {
  const a = rig();
  await a.pa.sync([planItem()]);
  await a.pa.handle(reply('Use Vue'));
  assert.deepEqual(a.log.plans[0].r, { approved: false, changes: 'Use Vue' });
  const b = rig();
  await b.pa.sync([planItem(2)]);
  await b.pa.handle(reply('approve'));
  assert.equal(b.log.plans.length, 0);
  assert.match(b.log.replies.at(-1).text, /2 questions/);
  await b.pa.handle(reply('Vue, and blue'));
  assert.deepEqual(b.log.plans[0].r.answers, ['Vue, and blue', '(answered together with Q1)']);
  assert.equal(b.log.plans[0].r.approved, false);
});

test('only the person, only DMs, only its threads; everything else passes through', async () => {
  const { pa, log } = rig();
  await pa.sync([planItem()]);
  assert.equal(await pa.handle(reply('please build a timer app', { thread_ts: undefined })), false); // a new job, not in a thread
  assert.equal(await pa.handle(reply('approve', { thread_ts: '999.9' })), false);  // another thread
  assert.equal(await pa.handle(reply('approve', { place: 'channel' })), false);    // not a DM
  assert.equal(await pa.handle(reply('approve', { user: 'U2' })), true);           // its thread, someone else: swallowed, not decided
  assert.equal(log.plans.length, 0);
});

test('a question is answered from its thread; one decided in the app gets a note', async () => {
  const ask = { key: 'ask:T-1:a', taskId: 'T-1', title: 'Theme', q: 'Dark?', ref: { q: 'Dark?', askedAt: 'a', labels: ['Yes', 'No'] }, rawIndex: [0, 1] };
  const { pa, log } = rig();
  await pa.sync([planItem(), { kind: 'ask', key: ask.key, ask, text: 'ASK' }]);
  await pa.handle(reply('2', { thread_ts: '100.2' }));
  assert.deepEqual(log.asks.map((a) => [a.text, a.chosen]), [['No', [1]]]);
  await pa.sync([]); // the plan was decided in the app
  assert.ok(log.replies.some((r) => r.ts === '100.1' && /Decided in the app/.test(r.text)));
  assert.ok(!log.replies.some((r) => r.ts === '100.2' && /Decided in the app/.test(r.text)));
});

test('a question gone meanwhile is said so', async () => {
  const ask = { key: 'ask:T-1:a', taskId: 'T-1', title: 'Theme', q: 'Dark?', ref: { q: 'Dark?', labels: [] }, rawIndex: [] };
  const { pa, log } = rig({ answerAsk: () => ({ ok: false, error: 'gone' }) });
  await pa.sync([{ kind: 'ask', key: ask.key, ask, text: 'ASK' }]);
  await pa.handle(reply('yes'));
  assert.match(log.replies.at(-1).text, /changed or was already answered/);
});

test('a short reply typed in the DM (not the thread) decides the one open item, or asks which', async () => {
  const loose = (text, extra = {}) => reply(text, { thread_ts: undefined, ts: '300.1', ...extra });
  const one = rig();
  await one.pa.sync([planItem()]);
  assert.equal(await one.pa.handle(loose('approve')), true);
  assert.deepEqual(one.log.plans, [{ id: 'p1', r: { approved: true } }]);
  assert.equal(await one.pa.handle(loose('approve')), false); // nothing open now: goes on as a normal message
  assert.equal(await one.pa.handle(loose('approve', { user: 'U2' })), false);

  const two = rig();
  await two.pa.sync([planItem(), { kind: 'plan', key: 'plan:p2', id: 'p2', title: 'Two', questions: 0, text: 'PLAN2' }]);
  assert.equal(await two.pa.handle(loose('yes')), true);
  assert.equal(two.log.plans.length, 0);
  assert.match(two.log.replies.at(-1).text, /2 plans are waiting/);

  const ask = { key: 'ask:T-1:a', taskId: 'T-1', title: 'Theme', q: 'Dark?', ref: { q: 'Dark?', askedAt: 'a', labels: ['Yes', 'No'] }, rawIndex: [0, 1] };
  const q = rig();
  await q.pa.sync([planItem(), { kind: 'ask', key: ask.key, ask, text: 'ASK' }]);
  assert.equal(await q.pa.handle(loose('1')), true);
  assert.deepEqual(q.log.asks.map((a) => a.text), ['Yes']);
  assert.equal(q.log.plans.length, 0);
});
