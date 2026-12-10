'use strict';

/**
 * TokenGateway — the real `node:http` server, exercised end to end against
 * two tiny fake upstreams on loopback (never the real network): one that
 * always fails, one that always succeeds. Pins the fallback cascade and the
 * cache actually skipping a repeat call to the upstream.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const loadTs = require('./load-ts.cjs');

const { TokenGateway } = loadTs('src/main/tokenGateway.ts');

/** A fake upstream that always 500s. Counts calls so a test can assert the
 *  gateway skipped straight past it instead of retrying forever. */
function failingUpstream() {
  let calls = 0;
  const server = createServer((req, res) => {
    calls++;
    res.writeHead(500).end('nope');
  });
  return { server, calls: () => calls };
}

/** A fake upstream that always answers a fixed chat-completion body. */
function workingUpstream(body) {
  let calls = 0;
  const server = createServer((req, res) => {
    calls++;
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(body));
  });
  return { server, calls: () => calls };
}

function listen(server) {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
}

async function post(port, payload) {
  const res = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  });
  return { status: res.status, body: await res.json() };
}

test('falls back past a failing target to the next one, and records which tier served it', async (t) => {
  const bad = failingUpstream();
  const good = workingUpstream({ id: 'chatcmpl-1', choices: [{ message: { content: 'hi' } }] });
  const badPort = await listen(bad.server);
  const goodPort = await listen(good.server);
  t.after(() => { bad.server.close(); good.server.close(); });

  const gw = new TokenGateway({
    aliases: {
      'auto/fast': [],
      'auto/cheap': [
        { label: 'bad', baseUrl: `http://127.0.0.1:${badPort}`, model: 'm', tier: 'free' },
        { label: 'good', baseUrl: `http://127.0.0.1:${goodPort}`, model: 'm', tier: 'local' }
      ],
      'auto/coding': []
    }
  });
  const { port } = await gw.start(0);
  t.after(() => gw.stop());

  const r1 = await post(port, { model: 'auto/cheap', messages: [{ role: 'user', content: 'hello' }] });
  assert.equal(r1.status, 200);
  assert.equal(r1.body.id, 'chatcmpl-1');
  assert.equal(bad.calls(), 1, 'the failing target was tried exactly once');
  assert.equal(good.calls(), 1);

  let stats = gw.stats();
  assert.equal(stats.requests, 1);
  assert.equal(stats.freeOrLocalServed, 1, 'served by a local-tier target counts as free/local');

  // Same request again — now served from cache, the good upstream is NOT hit again.
  const r2 = await post(port, { model: 'auto/cheap', messages: [{ role: 'user', content: 'hello' }] });
  assert.equal(r2.status, 200);
  assert.deepEqual(r2.body, r1.body);
  assert.equal(good.calls(), 1, 'the cache hit never reached the upstream');

  stats = gw.stats();
  assert.equal(stats.requests, 2);
  assert.equal(stats.cacheHits, 1);
});

test('answers 502 when every target in the cascade fails', async (t) => {
  const bad = failingUpstream();
  const badPort = await listen(bad.server);
  t.after(() => bad.server.close());

  const gw = new TokenGateway({
    aliases: {
      'auto/fast': [{ label: 'bad', baseUrl: `http://127.0.0.1:${badPort}`, model: 'm', tier: 'free' }],
      'auto/cheap': [],
      'auto/coding': []
    }
  });
  const { port } = await gw.start(0);
  t.after(() => gw.stop());

  const r = await post(port, { model: 'auto/fast', messages: [{ role: 'user', content: 'hi' }] });
  assert.equal(r.status, 502);
  assert.ok(r.body.error);
  assert.equal(gw.stats().requests, 1, 'a fully-failed cascade still counts as a request the dashboard saw');
  assert.equal(gw.stats().freeOrLocalServed, 0, 'but nothing actually served it');
});

test('answers 400 for a model with no route (no alias, no literal resolver)', async (t) => {
  const gw = new TokenGateway({ aliases: { 'auto/fast': [], 'auto/cheap': [], 'auto/coding': [] } });
  const { port } = await gw.start(0);
  t.after(() => gw.stop());

  const r = await post(port, { model: 'not-a-real-model', messages: [] });
  assert.equal(r.status, 400);
  assert.equal(gw.stats().requests, 1, 'an unroutable request still counts toward the REQUESTS total');
});

test('rejects anything that is not a loopback-origin POST to /v1/chat/completions', async (t) => {
  const gw = new TokenGateway({ aliases: { 'auto/fast': [], 'auto/cheap': [], 'auto/coding': [] } });
  const { port } = await gw.start(0);
  t.after(() => gw.stop());

  const res = await fetch(`http://127.0.0.1:${port}/not-a-route`, { method: 'POST', body: '{}' });
  assert.equal(res.status, 404);

  const getRes = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, { method: 'GET' });
  assert.equal(getRes.status, 404);
});
