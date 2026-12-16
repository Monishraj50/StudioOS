'use strict';

/**
 * Token Router phases 1–3 (OMNIROUTE-ADAPTATION-PLAN.md): field pass-through,
 * tool-safe compression, streaming, /v1/models, key pools, breaker, lockout,
 * idempotency, cost headers and the call log. Every upstream is a fake on
 * loopback — never the real network.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const loadTs = require('./load-ts.cjs');

const { TokenGateway } = loadTs('src/main/tokenGateway.ts');
const core = loadTs('src/shared/tokenGatewayCore.ts');

function upstream(handler) {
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

const ok = (res, body = { id: 'x', choices: [{ message: { content: 'hi' } }], usage: { prompt_tokens: 10, completion_tokens: 5 } }) =>
  res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(body));

function aliases(cheap) {
  return { 'auto/fast': [], 'auto/cheap': cheap, 'auto/coding': [] };
}

async function gateway(t, deps) {
  const gw = new TokenGateway(deps);
  const { port } = await gw.start(0);
  t.after(() => gw.stop());
  return { gw, port };
}

async function post(port, payload, headers = {}) {
  const res = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(payload)
  });
  return { status: res.status, headers: res.headers, text: await res.text() };
}

// ─── core ───

test('compression keeps tool messages, their ids, null content, and code indentation', () => {
  const input = [
    { role: 'user', content: 'run   it\n```py\nif x:\n    y  =  1\n```' },
    { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'f', arguments: '{}' } }] },
    { role: 'tool', tool_call_id: 'c1', content: 'same' },
    { role: 'tool', tool_call_id: 'c2', content: 'same' }
  ];
  const { messages } = core.compressMessages(input);
  assert.equal(messages.length, 4, 'two tool results with the same text are both kept');
  assert.equal(messages[0].content, 'run it\n```py\nif x:\n    y  =  1\n```', 'code block untouched, prose squeezed');
  assert.deepEqual(messages[1], input[1]);
  assert.equal(messages[2].tool_call_id, 'c1');
  assert.equal(messages[3].tool_call_id, 'c2');
});

test('compression squeezes only text parts of list content and keeps indentation outside code', () => {
  const img = { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } };
  const { messages } = core.compressMessages([{ role: 'user', content: [{ type: 'text', text: 'look   here' }, img] }]);
  assert.deepEqual(messages[0].content, [{ type: 'text', text: 'look here' }, img]);
  assert.equal(core.squeezeText('- item   one\n    - nested   two'), '- item one\n    - nested two', 'indentation of later lines kept');
});

test('cache key covers tools and temperature; streamed and random requests are not cacheable', () => {
  const m = [{ role: 'user', content: 'hi' }];
  assert.notEqual(core.cacheKeyFor('m', m, { tools: [{ a: 1 }] }), core.cacheKeyFor('m', m, {}));
  assert.notEqual(core.cacheKeyFor('m', m, { temperature: 0 }), core.cacheKeyFor('m', m, {}));
  assert.equal(core.cacheKeyFor('m', m, { stream: true, model: 'a' }), core.cacheKeyFor('m', m, { model: 'b' }));
  assert.equal(core.isCacheable({}), true, 'unset temperature stays cacheable, as before');
  assert.equal(core.isCacheable({ temperature: 0 }), true);
  assert.equal(core.isCacheable({ temperature: 0.7 }), false);
  assert.equal(core.isCacheable({ stream: true }), false);
});

test('breaker opens after 12 provider failures, then lets one probe through after 30 s', () => {
  let now = 0;
  const h = new core.GatewayHealth(() => now);
  const t = { label: 'a', baseUrl: 'http://a', model: 'm', tier: 'free' };
  for (let i = 0; i < 11; i++) h.fail(t, 'target', 'down');
  assert.equal(h.canTry(t), true);
  h.fail(t, 'target', 'down');
  assert.equal(h.canTry(t), false);
  assert.equal(h.snapshot([t])[0].state, 'open');
  now += 30_001;
  assert.equal(h.canTry(t), true, 'half-open probe');
  assert.equal(h.canTry(t), false, 'only one probe at a time');
  h.fail(t, 'target', 'still down');
  assert.equal(h.canTry(t), false, 'a failed probe reopens it');
  now += 30_001;
  assert.equal(h.canTry(t), true);
  h.ok(t);
  assert.equal(h.canTry(t), true);
  assert.equal(h.snapshot([t])[0].state, 'up');
});

test('key cooldown grows exponentially; model lockout is per key and model', () => {
  let now = 0;
  const h = new core.GatewayHealth(() => now);
  const t = { label: 'a', baseUrl: 'http://a', model: 'm', tier: 'free' };
  const t2 = { ...t, model: 'm2' };
  h.fail(t, 'key', '401', { key: 'K#0' });
  assert.equal(h.keyUsable('K#0', t), false);
  now += 3_001;
  assert.equal(h.keyUsable('K#0', t), true);
  h.fail(t, 'key', '401', { key: 'K#0' });
  now += 3_001;
  assert.equal(h.keyUsable('K#0', t), false, 'second strike: 6 s');
  now += 3_000;
  assert.equal(h.keyUsable('K#0', t), true);

  h.fail(t, 'model', '429', { key: 'K#1', retryAfterMs: 10_000 });
  assert.equal(h.keyUsable('K#1', t), false);
  assert.equal(h.keyUsable('K#1', t2), true, 'other models on that key still work');
  assert.deepEqual(h.keyOrder('K', 2, t), [0]);
});

test('costOf: provider cost wins, then the price table, else unknown; local is free', () => {
  const t = { tier: 'free', model: 'llama', id: 'groq/llama' };
  assert.equal(core.costOf(t, { prompt_tokens: 1, completion_tokens: 1, cost: 0.5 }), 0.5);
  assert.equal(core.costOf(t, { prompt_tokens: 1_000_000, completion_tokens: 0 }, { 'groq/llama': { inPerM: 2, outPerM: 4 } }), 2);
  assert.equal(core.costOf(t, { prompt_tokens: 10 }), null);
  assert.equal(core.costOf({ tier: 'local', model: 'x' }, undefined), 0);
});

test('summarizeCalls groups by provider, model and agent and counts unpriced calls', () => {
  const rows = [
    { ts: 10, agent: 'jim', requested: 'auto/cheap', target: 'Groq', model: 'llama', tokensIn: 10, tokensOut: 5, costUsd: 0.01, cache: false, stream: false, latencyMs: 1, status: 200, attempts: 1 },
    { ts: 20, agent: 'jim', requested: 'auto/cheap', target: 'Groq', model: 'llama', costUsd: null, cache: false, stream: false, latencyMs: 1, status: 200, attempts: 1 },
    { ts: 1, requested: 'auto/cheap', target: 'Old', cache: false, stream: false, latencyMs: 1, status: 200, attempts: 1 }
  ];
  const s = core.summarizeCalls(rows, 5);
  assert.equal(s.calls, 2);
  assert.equal(s.byAgent[0].key, 'jim');
  assert.equal(s.byProvider[0].unpriced, 1);
  assert.ok(Math.abs(s.costUsd - 0.01) < 1e-9);
  assert.match(core.callsToCsv(rows), /^time,agent,requested/);
});

test('reviveUsage keeps numeric counters and drops junk', () => {
  const u = core.reviveUsage({ requests: 3, spendUsd: 1.5, evil: 'x', cacheHits: -1 });
  assert.equal(u.requests, 3);
  assert.equal(u.spendUsd, 1.5);
  assert.equal(u.cacheHits, 0);
  assert.equal(u.evil, undefined);
});

// ─── server ───

test('passes every field through, rewrites model per target, keeps tool_call_id', async (t) => {
  const up = await upstream((req, res) => ok(res));
  t.after(() => up.server.close());
  const { port } = await gateway(t, { aliases: aliases([{ label: 'u', baseUrl: up.url, model: 'real-model', tier: 'free' }]) });
  const payload = {
    model: 'auto/cheap', temperature: 0.2, max_tokens: 50, tool_choice: 'auto',
    tools: [{ type: 'function', function: { name: 'f', parameters: {} } }],
    messages: [
      { role: 'user', content: 'go' },
      { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'f', arguments: '{}' } }] },
      { role: 'tool', tool_call_id: 'c1', content: 'done' }
    ]
  };
  const r = await post(port, payload);
  assert.equal(r.status, 200);
  const sent = up.seen[0].body;
  assert.equal(sent.model, 'real-model');
  assert.deepEqual(sent.tools, payload.tools);
  assert.equal(sent.max_tokens, 50);
  assert.equal(sent.temperature, 0.2);
  assert.equal(sent.tool_choice, 'auto');
  assert.equal(sent.messages[2].tool_call_id, 'c1');
  assert.equal(sent.messages[1].content, null);
  assert.equal(r.headers.get('x-studioos-provider'), 'u');
  assert.equal(r.headers.get('x-studioos-tokens-in'), '10');
  assert.equal(r.headers.get('x-studioos-cache'), 'MISS');
  assert.equal(r.headers.get('x-studioos-cost'), 'unknown');

  await post(port, payload);
  assert.equal(up.seen.length, 2, 'temperature 0.2 is never served from cache');
});

test('relays a streamed reply chunk by chunk and records its usage', async (t) => {
  const up = await upstream((req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write('data: {"choices":[{"delta":{"content":"he"}}]}\n\n');
    setTimeout(() => {
      res.write('data: {"choices":[],"usage":{"prompt_tokens":7,"completion_tokens":3}}\n\n');
      res.end('data: [DONE]\n\n');
    }, 20);
  });
  t.after(() => up.server.close());
  const calls = [];
  const { gw, port } = await gateway(t, {
    aliases: aliases([{ label: 'u', baseUrl: up.url, model: 'm', tier: 'free' }]),
    logCall: (r) => calls.push(r)
  });
  const r = await post(port, { model: 'auto/cheap', stream: true, messages: [{ role: 'user', content: 'x' }] });
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /event-stream/);
  assert.match(r.text, /"he"/);
  assert.match(r.text, /\[DONE\]/);
  assert.equal(up.seen[0].body.stream, true);
  assert.equal(calls[0].stream, true);
  assert.equal(calls[0].tokensIn, 7);
  assert.equal(gw.stats().tokensOut, 3);
});

test('a stream that fails before its first byte falls back to the next target', async (t) => {
  const bad = await upstream((req, res) => res.writeHead(503).end('busy'));
  const good = await upstream((req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end('data: {"choices":[{"delta":{"content":"ok"}}]}\n\ndata: [DONE]\n\n');
  });
  t.after(() => { bad.server.close(); good.server.close(); });
  const { port } = await gateway(t, {
    aliases: aliases([
      { label: 'bad', baseUrl: bad.url, model: 'm', tier: 'free' },
      { label: 'good', baseUrl: good.url, model: 'm', tier: 'free' }
    ])
  });
  const r = await post(port, { model: 'auto/cheap', stream: true, messages: [{ role: 'user', content: 'x' }] });
  assert.equal(r.status, 200);
  assert.match(r.text, /"ok"/);
  assert.equal(r.headers.get('x-studioos-provider'), 'good');
  assert.equal(r.headers.get('x-studioos-fallback-attempts'), '1');
});

test('a slow target times out and the next one serves', async (t) => {
  const slow = await upstream(() => { /* never answers */ });
  const good = await upstream((req, res) => ok(res));
  t.after(() => { slow.server.closeAllConnections?.(); slow.server.close(); good.server.close(); });
  const { port } = await gateway(t, {
    headerTimeoutMs: 100,
    aliases: aliases([
      { label: 'slow', baseUrl: slow.url, model: 'm', tier: 'free' },
      { label: 'good', baseUrl: good.url, model: 'm', tier: 'free' }
    ])
  });
  const r = await post(port, { model: 'auto/cheap', messages: [{ role: 'user', content: 'x' }] });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('x-studioos-provider'), 'good');
});

test('/v1/models lists aliases and target ids, and every listed id routes', async (t) => {
  const up = await upstream((req, res) => ok(res));
  t.after(() => up.server.close());
  const { port } = await gateway(t, {
    aliases: aliases([{ id: 'groq/llama', label: 'u', baseUrl: up.url, model: 'llama', tier: 'free' }])
  });
  const res = await fetch(`http://127.0.0.1:${port}/v1/models`);
  const list = await res.json();
  const ids = list.data.map((d) => d.id);
  // Phase 7 adds auto/thrifty and auto/lkgp after the original three (the empty auto/subscription and auto/offline are left out).
  assert.deepEqual(ids, ['auto/fast', 'auto/cheap', 'auto/coding', 'auto/thrifty', 'auto/lkgp', 'groq/llama']);
  const r = await post(port, { model: 'groq/llama', messages: [{ role: 'user', content: 'x' }] });
  assert.equal(r.status, 200);
  assert.equal(up.seen[0].body.model, 'llama');
});

test('rotates through a key pool and skips a rate-limited key for that model', async (t) => {
  const up = await upstream((req, res) => {
    if (req.headers.authorization === 'Bearer k1') { res.writeHead(429, { 'retry-after': '60' }).end('slow down'); return; }
    ok(res);
  });
  t.after(() => up.server.close());
  const { gw, port } = await gateway(t, {
    getKeys: () => ['k1', 'k2'],
    aliases: aliases([{ label: 'u', baseUrl: up.url, model: 'm', tier: 'free', apiKeyEnv: 'X_KEY' }])
  });
  const r1 = await post(port, { model: 'auto/cheap', temperature: 1, messages: [{ role: 'user', content: 'a' }] });
  assert.equal(r1.status, 200);
  assert.deepEqual(up.seen.map((s) => s.auth), ['Bearer k1', 'Bearer k2']);
  const r2 = await post(port, { model: 'auto/cheap', temperature: 1, messages: [{ role: 'user', content: 'b' }] });
  assert.equal(r2.status, 200);
  assert.equal(up.seen[2].auth, 'Bearer k2', 'k1 is locked out for this model, so it is not tried again');
  assert.equal(gw.healthRows()[0].state, 'cooling');
});

test('a 400 from one target falls back to the next, without hurting its health', async (t) => {
  const a = await upstream((req, res) => res.writeHead(400, { 'content-type': 'application/json' }).end('{"error":"context too long"}'));
  const b = await upstream((req, res) => ok(res));
  t.after(() => { a.server.close(); b.server.close(); });
  const { gw, port } = await gateway(t, {
    aliases: aliases([{ label: 'a', baseUrl: a.url, model: 'm', tier: 'free' }, { label: 'b', baseUrl: b.url, model: 'm', tier: 'free' }])
  });
  const r = await post(port, { model: 'auto/cheap', messages: [{ role: 'user', content: 'x' }] });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('x-studioos-provider'), 'b');
  assert.equal(gw.healthRows()[0].consecutiveFailures, 0);
});

test('when every target refuses the request, the provider\'s own 400 is relayed', async (t) => {
  const a = await upstream((req, res) => res.writeHead(400, { 'content-type': 'application/json' }).end('{"error":"bad tools"}'));
  const b = await upstream((req, res) => res.writeHead(500).end('down'));
  t.after(() => { a.server.close(); b.server.close(); });
  const { port } = await gateway(t, {
    aliases: aliases([{ label: 'a', baseUrl: a.url, model: 'm', tier: 'free' }, { label: 'b', baseUrl: b.url, model: 'm', tier: 'free' }])
  });
  const r = await post(port, { model: 'auto/cheap', messages: [{ role: 'user', content: 'x' }] });
  assert.equal(r.status, 400);
  assert.equal(r.text, '{"error":"bad tools"}');
});

test('when every target is rate limited, answers 429 with the soonest Retry-After', async (t) => {
  const a = await upstream((req, res) => res.writeHead(429, { 'retry-after': '20' }).end('slow'));
  const b = await upstream((req, res) => res.writeHead(429, { 'retry-after': '5' }).end('slow'));
  t.after(() => { a.server.close(); b.server.close(); });
  const { port } = await gateway(t, {
    aliases: aliases([{ label: 'a', baseUrl: a.url, model: 'm', tier: 'free' }, { label: 'b', baseUrl: b.url, model: 'm', tier: 'free' }])
  });
  const r = await post(port, { model: 'auto/cheap', messages: [{ role: 'user', content: 'x' }] });
  assert.equal(r.status, 429);
  assert.equal(r.headers.get('retry-after'), '5');
});

test('a cancelled request stops at once: no next target, no penalty for the provider', async (t) => {
  const slow1 = await upstream(() => { /* never answers */ });
  const slow2 = await upstream(() => { /* never answers */ });
  t.after(() => {
    slow1.server.closeAllConnections?.(); slow1.server.close();
    slow2.server.closeAllConnections?.(); slow2.server.close();
  });
  const calls = [];
  const { gw, port } = await gateway(t, {
    logCall: (r) => calls.push(r),
    aliases: aliases([{ label: 's1', baseUrl: slow1.url, model: 'm', tier: 'free' }, { label: 's2', baseUrl: slow2.url, model: 'm', tier: 'free' }])
  });
  const ac = new AbortController();
  const p = fetch(`http://127.0.0.1:${port}/v1/chat/completions`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, signal: ac.signal,
    body: JSON.stringify({ model: 'auto/cheap', messages: [{ role: 'user', content: 'x' }] })
  }).catch(() => null);
  await new Promise((r) => setTimeout(r, 80));
  ac.abort();
  await p;
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(slow1.seen.length, 1);
  assert.equal(slow2.seen.length, 0, 'the next target was never called');
  assert.equal(gw.healthRows()[0].consecutiveFailures, 0, 'the provider is not blamed');
  assert.equal(calls[0].status, 499);
});

test('the same Idempotency-Key within 5 s gets the first reply without a second upstream call', async (t) => {
  const up = await upstream((req, res) => setTimeout(() => ok(res), 30));
  t.after(() => up.server.close());
  const { port } = await gateway(t, { aliases: aliases([{ label: 'u', baseUrl: up.url, model: 'm', tier: 'free' }]) });
  const payload = { model: 'auto/cheap', temperature: 1, messages: [{ role: 'user', content: 'x' }] };
  const [r1, r2] = await Promise.all([
    post(port, payload, { 'idempotency-key': 'abc' }),
    post(port, payload, { 'idempotency-key': 'abc' })
  ]);
  assert.equal(r1.status, 200);
  assert.equal(r2.status, 200);
  assert.equal(r1.text, r2.text);
  assert.equal(up.seen.length, 1);
});

test('call log: cost from the price table, agent header, cache hits free, no-log honoured, no prompt text', async (t) => {
  const up = await upstream((req, res) => ok(res));
  t.after(() => up.server.close());
  const calls = [];
  const { port } = await gateway(t, {
    prices: () => ({ 'groq/m': { inPerM: 1_000_000, outPerM: 0 } }),
    logCall: (r) => calls.push(r),
    aliases: aliases([{ id: 'groq/m', label: 'u', baseUrl: up.url, model: 'm', tier: 'free' }])
  });
  const payload = { model: 'auto/cheap', messages: [{ role: 'user', content: 'secret prompt' }] };
  const r1 = await post(port, payload, { 'x-studioos-agent': 'jim' });
  assert.equal(r1.headers.get('x-studioos-cost'), '10.000000');
  const r2 = await post(port, payload, { 'x-studioos-agent': 'jim' });
  assert.equal(r2.headers.get('x-studioos-cache'), 'HIT');
  assert.equal(r2.headers.get('x-studioos-cost-saved'), '10.000000');
  await post(port, { ...payload, temperature: 1 }, { 'x-studioos-no-log': 'true' });
  assert.equal(calls.length, 2);
  assert.equal(calls[0].agent, 'jim');
  assert.equal(calls[0].costUsd, 10);
  assert.equal(calls[1].cache, true);
  assert.equal(calls[1].costUsd, 0);
  assert.ok(!JSON.stringify(calls).includes('secret prompt'));
});

test('usage counters load from and save to the injected store', async (t) => {
  const up = await upstream((req, res) => ok(res));
  t.after(() => up.server.close());
  let saved = null;
  const gw = new TokenGateway({
    loadUsage: () => ({ requests: 41 }),
    saveUsage: (u) => { saved = u; },
    aliases: aliases([{ label: 'u', baseUrl: up.url, model: 'm', tier: 'free' }])
  });
  const { port } = await gw.start(0);
  await post(port, { model: 'auto/cheap', messages: [{ role: 'user', content: 'x' }] });
  gw.stop();
  assert.equal(saved.requests, 42);
  assert.equal(saved.tokensIn, 10);
});
