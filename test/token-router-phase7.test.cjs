'use strict';

/**
 * Token Router phase 7 (OMNIROUTE-ADAPTATION-PLAN.md): routing. New aliases,
 * saved combos and their strategies, your own providers, the pin header, and
 * that the original aliases route exactly as before. Every upstream is a fake
 * on loopback — never the real network.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const loadTs = require('./load-ts.cjs');

const { TokenGateway } = loadTs('src/main/tokenGateway.ts');
const core = loadTs('src/shared/tokenGatewayCore.ts');

function upstream(handler = (req, res) => ok(res)) {
  const seen = [];
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const body = raw ? JSON.parse(raw) : {};
      seen.push({ body, auth: req.headers.authorization });
      handler(req, res, body, seen.length);
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, seen, url: `http://127.0.0.1:${server.address().port}` })));
}

const ok = (res) => res.writeHead(200, { 'content-type': 'application/json' })
  .end(JSON.stringify({ id: 'x', choices: [{ message: { content: 'hi' } }], usage: { prompt_tokens: 10, completion_tokens: 5 } }));

const tgt = (id, url, tier = 'free', extra = {}) => ({ id, label: id, baseUrl: url, model: id.split('/')[1], tier, ...extra });

async function gateway(t, deps) {
  const gw = new TokenGateway(deps);
  const { port } = await gw.start(0);
  t.after(() => gw.stop());
  return { gw, port };
}

async function post(port, model, headers = {}) {
  const res = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ model, messages: [{ role: 'user', content: `hi ${Math.random()}` }] })
  });
  return { status: res.status, headers: res.headers, json: await res.json().catch(() => null) };
}

// ─── core ───

const T = (id, tier = 'paid', extra = {}) => ({ id, label: id, baseUrl: `http://x/${id}`, model: id, tier, ...extra });
const ids = (list) => list.map((t) => t.id);
const ctx = (over = {}) => ({ stats: () => ({ calls: 0, ok: 0, fail: 0 }), rand: () => 0, turn: 0, ...over });

test('priority keeps the order; round-robin rotates by turn', () => {
  const list = [T('a'), T('b'), T('c')];
  assert.deepEqual(ids(core.orderTargets('priority', list, ctx())), ['a', 'b', 'c']);
  assert.deepEqual(ids(core.orderTargets('round-robin', list, ctx({ turn: 1 }))), ['b', 'c', 'a']);
  assert.deepEqual(ids(core.orderTargets('round-robin', list, ctx({ turn: 5 }))), ['c', 'a', 'b']);
});

test('least-used puts the fewest calls first, ties in order', () => {
  const calls = { a: 3, b: 1, c: 1 };
  const out = core.orderTargets('least-used', [T('a'), T('b'), T('c')], ctx({ stats: (k) => ({ calls: calls[k], ok: 0, fail: 0 }) }));
  assert.deepEqual(ids(out), ['b', 'c', 'a']);
});

test('cost-optimized and thrifty: free, local, priced paid, then unknown', () => {
  const list = [T('p-unknown'), T('p-dear'), T('l', 'local'), T('p-cheap'), T('f', 'free')];
  const prices = { 'p-dear': { inPerM: 5, outPerM: 15 }, 'p-cheap': { inPerM: 0.1, outPerM: 0.2 } };
  assert.deepEqual(ids(core.thriftyOrder(list, prices)), ['f', 'l', 'p-cheap', 'p-dear', 'p-unknown']);
  assert.deepEqual(ids(core.orderTargets('cost-optimized', list, ctx({ prices }))), ['f', 'l', 'p-cheap', 'p-dear', 'p-unknown']);
});

test('weighted picks by weight and keeps every target as a fallback', () => {
  const list = [T('a'), T('b'), T('c')];
  const weights = { a: 1, b: 0, c: 3 };
  assert.deepEqual(ids(core.orderTargets('weighted', list, ctx({ weights, rand: () => 0.1 }))), ['a', 'c', 'b']);
  assert.deepEqual(ids(core.orderTargets('weighted', list, ctx({ weights, rand: () => 0.9 }))), ['c', 'a', 'b']);
  // weight 0 is never picked first
  for (const r of [0, 0.24, 0.25, 0.5, 0.99]) assert.notEqual(core.orderTargets('weighted', list, ctx({ weights, rand: () => r }))[0].id, 'b');
});

test('p2c prefers the one of two with fewer failures, then lower latency', () => {
  const stats = { a: { calls: 10, ok: 5, fail: 5 }, b: { calls: 10, ok: 10, fail: 0, latencyMs: 900 }, c: { calls: 10, ok: 10, fail: 0, latencyMs: 100 } };
  const seq = (vals) => { let i = 0; return () => vals[i++]; };
  const s = (k) => stats[k];
  // a (0) vs b: b wins on failures
  assert.equal(core.orderTargets('p2c', [T('a'), T('b'), T('c')], ctx({ stats: s, rand: seq([0, 0]) }))[0].id, 'b');
  // b (1) vs c: c wins on latency
  const out = core.orderTargets('p2c', [T('a'), T('b'), T('c')], ctx({ stats: s, rand: seq([0.4, 0.9]) }));
  assert.equal(out[0].id, 'c');
  assert.equal(out.length, 3);
});

test('extra aliases: lkgp, subscription, offline', () => {
  const all = [T('a'), T('b', 'local'), T('c', 'paid', { subscription: true }), T('a')];
  assert.deepEqual(ids(core.extraAliasTargets('auto/lkgp', all, { lastGood: 'c' })), ['c', 'a', 'b']);
  assert.deepEqual(ids(core.extraAliasTargets('auto/lkgp', all, {})), ['a', 'b', 'c']);
  assert.deepEqual(ids(core.extraAliasTargets('auto/subscription', all)), ['c']);
  assert.deepEqual(ids(core.extraAliasTargets('auto/offline', all)), ['b']);
});

test('provider and combo checks', () => {
  const good = { id: 'together', name: 'Together', baseUrl: 'https://api.together.xyz/v1/', apiKeyEnv: 'TOGETHER_KEY', models: ['m1', 'm1', 'm2'], tier: 'paid' };
  assert.equal(core.providerProblem(good), null);
  assert.deepEqual(core.cleanProvider(good).models, ['m1', 'm2']);
  assert.equal(core.cleanProvider(good).baseUrl, 'https://api.together.xyz/v1');
  assert.match(core.providerProblem({ ...good, id: 'groq' }), /taken/);
  assert.match(core.providerProblem({ ...good, baseUrl: 'file:///etc' }), /http/);
  assert.match(core.providerProblem({ ...good, baseUrl: 'https://u:p@x.io' }), /password/);
  assert.match(core.providerProblem({ ...good, apiKeyEnv: 'lower' }), /key name/);
  assert.match(core.providerProblem({ ...good, models: ['has space'] }), /models/);
  assert.match(core.providerProblem({ ...good, tier: 'gold' }), /tier/);
  assert.deepEqual(ids(core.providerTargets(core.cleanProvider(good))), ['together/m1', 'together/m2']);

  const known = new Set(['together/m1', 'groq/x']);
  assert.equal(core.comboProblem('daily', { targets: ['together/m1', 'groq/x'], strategy: 'p2c' }, known), null);
  assert.match(core.comboProblem('Daily', { targets: ['groq/x'], strategy: 'p2c' }), /name/);
  assert.match(core.comboProblem('d', { targets: ['nope'], strategy: 'p2c' }, known), /unknown/);
  assert.match(core.comboProblem('d', { targets: ['groq/x', 'groq/x'], strategy: 'p2c' }), /once/);
  assert.match(core.comboProblem('d', { targets: ['groq/x'], strategy: 'fastest' }), /strategy/);
  assert.match(core.comboProblem('d', { targets: ['groq/x'], strategy: 'weighted', weights: { 'groq/x': -1 } }), /weights/);
});

// ─── server ───

test('original aliases and literal ids still route exactly as before', async (t) => {
  const a = await upstream();
  const b = await upstream();
  t.after(() => { a.server.close(); b.server.close(); });
  const aliases = { 'auto/fast': [], 'auto/cheap': [tgt('p/a', a.url), tgt('p/b', b.url)], 'auto/coding': [] };
  const { gw, port } = await gateway(t, { aliases, customTargets: () => [tgt('mine/z', b.url, 'paid')] });
  for (let i = 0; i < 3; i++) assert.equal((await post(port, 'auto/cheap')).headers.get('x-studioos-provider'), 'p/a');
  assert.equal(a.seen.length, 3);
  assert.equal((await post(port, 'p/b')).headers.get('x-studioos-provider'), 'p/b');
  const models = gw.modelIds();
  assert.deepEqual(models.slice(0, 3), ['auto/fast', 'auto/cheap', 'auto/coding']);
  assert.ok(models.includes('mine/z') && models.includes('auto/thrifty') && models.includes('auto/lkgp'));
  assert.ok(!models.includes('auto/subscription') && !models.includes('auto/offline'), 'empty aliases are not listed');
});

test('a custom provider target is served by id, with its key from getKeys', async (t) => {
  const up = await upstream();
  t.after(() => up.server.close());
  const { port } = await gateway(t, {
    aliases: { 'auto/fast': [], 'auto/cheap': [], 'auto/coding': [] },
    customTargets: () => core.providerTargets(core.cleanProvider({ id: 'mine', name: 'Mine', baseUrl: up.url, apiKeyEnv: 'MINE_KEY', models: ['big-model'], tier: 'paid' })),
    getKeys: (name) => (name === 'MINE_KEY' ? ['sk-mine'] : [])
  });
  const r = await post(port, 'mine/big-model');
  assert.equal(r.status, 200);
  assert.equal(up.seen[0].body.model, 'big-model');
  assert.equal(up.seen[0].auth, 'Bearer sk-mine');
});

test('combo round-robin spreads calls; unknown combo is a clear 400', async (t) => {
  const a = await upstream();
  const b = await upstream();
  t.after(() => { a.server.close(); b.server.close(); });
  const { gw, port } = await gateway(t, {
    aliases: { 'auto/fast': [], 'auto/cheap': [tgt('p/a', a.url), tgt('p/b', b.url)], 'auto/coding': [] },
    combos: () => ({ rr: { targets: ['p/a', 'p/b'], strategy: 'round-robin' } })
  });
  const served = [];
  for (let i = 0; i < 4; i++) served.push((await post(port, 'combo/rr')).headers.get('x-studioos-provider'));
  assert.deepEqual(served, ['p/a', 'p/b', 'p/a', 'p/b']);
  assert.ok(gw.modelIds().includes('combo/rr'));
  const bad = await post(port, 'combo/nope');
  assert.equal(bad.status, 400);
  assert.match(bad.json.error, /no combo "nope"/);
});

test('a combo still falls back when the first target fails', async (t) => {
  const down = await upstream((req, res) => res.writeHead(503).end('{}'));
  const up = await upstream();
  t.after(() => { down.server.close(); up.server.close(); });
  const { port } = await gateway(t, {
    aliases: { 'auto/fast': [], 'auto/cheap': [tgt('p/down', down.url), tgt('p/up', up.url)], 'auto/coding': [] },
    combos: () => ({ c: { targets: ['p/down', 'p/up'], strategy: 'priority' } })
  });
  const r = await post(port, 'combo/c');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('x-studioos-provider'), 'p/up');
  assert.equal(r.headers.get('x-studioos-fallback-attempts'), '1');
});

test('auto/lkgp tries the last target that answered first', async (t) => {
  const a = await upstream((req, res) => res.writeHead(503).end('{}'));
  const b = await upstream();
  t.after(() => { a.server.close(); b.server.close(); });
  const { port } = await gateway(t, { aliases: { 'auto/fast': [], 'auto/cheap': [tgt('p/a', a.url), tgt('p/b', b.url)], 'auto/coding': [] } });
  assert.equal((await post(port, 'auto/lkgp')).headers.get('x-studioos-provider'), 'p/b');
  const before = a.seen.length;
  const r = await post(port, 'auto/lkgp');
  assert.equal(r.headers.get('x-studioos-provider'), 'p/b');
  assert.equal(r.headers.get('x-studioos-fallback-attempts'), '0');
  assert.equal(a.seen.length, before, 'the failing target was not tried first again');
});

test('auto/subscription with none set up is a clear 400; with one, only it serves', async (t) => {
  const a = await upstream();
  const s = await upstream();
  t.after(() => { a.server.close(); s.server.close(); });
  let custom = [];
  const { port } = await gateway(t, { aliases: { 'auto/fast': [], 'auto/cheap': [tgt('p/a', a.url)], 'auto/coding': [] }, customTargets: () => custom });
  const none = await post(port, 'auto/subscription');
  assert.equal(none.status, 400);
  assert.match(none.json.error, /subscription/);
  custom = [tgt('sub/m', s.url, 'paid', { subscription: true })];
  const r = await post(port, 'auto/subscription');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('x-studioos-provider'), 'sub/m');
  assert.equal(a.seen.length, 0);
});

test('X-StudioOS-Route pins one target with no fallback', async (t) => {
  const down = await upstream((req, res) => res.writeHead(503).end('{}'));
  const up = await upstream();
  t.after(() => { down.server.close(); up.server.close(); });
  const { port } = await gateway(t, { aliases: { 'auto/fast': [], 'auto/cheap': [tgt('p/up', up.url), tgt('p/down', down.url)], 'auto/coding': [] } });
  const r = await post(port, 'auto/cheap', { 'x-studioos-route': 'p/down' });
  assert.equal(r.status, 502);
  assert.equal(up.seen.length, 0, 'no fallback when pinned');
  const unknown = await post(port, 'auto/cheap', { 'x-studioos-route': 'p/none' });
  assert.equal(unknown.status, 400);
  assert.match(unknown.json.error, /no target "p\/none"/);
});
