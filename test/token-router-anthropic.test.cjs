'use strict';

/**
 * Claude Code pass-through (OMNIROUTE-ADAPTATION-PLAN.md phase 5a). The router
 * must forward everything unchanged — path, query, headers (the agent's own
 * key or plan login), body bytes — stream replies as they come, relay errors
 * as they are, and read only the usage numbers. A fake Anthropic on loopback.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const loadTs = require('./load-ts.cjs');

const { TokenGateway } = loadTs('src/main/tokenGateway.ts');
const core = loadTs('src/shared/tokenGatewayCore.ts');
const routing = loadTs('src/shared/tokenRouting.ts');

function fakeAnthropic(handler) {
  const seen = [];
  const server = createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(chunks) });
      handler(req, res, seen.length);
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, seen, url: `http://127.0.0.1:${server.address().port}` })));
}

async function gateway(t, upstreamUrl, extra = {}) {
  const calls = [];
  const gw = new TokenGateway({
    aliases: { 'auto/fast': [], 'auto/cheap': [], 'auto/coding': [] },
    anthropicBaseUrl: upstreamUrl,
    logCall: (r) => calls.push(r),
    ...extra
  });
  const { port } = await gw.start(0);
  t.after(() => gw.stop());
  return { gw, port, calls, base: routing.agentAnthropicUrl(`http://127.0.0.1:${port}`, 'claude-7') };
}

test('AnthropicStreamUsage folds message_start and message_delta usage', () => {
  const u = new core.AnthropicStreamUsage();
  u.push('event: message_start\ndata: {"type":"message_start","message":{"model":"claude-opus-5-5","usage":{"input_tokens":10,"cache_read_input_tokens":900,"cache_creation_input_tokens":50,"output_tokens":1}}}\n\n');
  u.push('event: ping\ndata: {"type":"ping"}\n\nevent: message_delta\ndata: {"type":"message_delta","delta":{},"usage":{"output_to');
  u.push('kens":42}}\n\n');
  assert.deepEqual(u.result(), { input: 10, output: 42, cacheRead: 900, cacheWrite: 50, model: 'claude-opus-5-5' });
  assert.equal(new core.AnthropicStreamUsage().result(), undefined);
});

test('routing plan for Claude Code: only ANTHROPIC_BASE_URL, args and model untouched', () => {
  const plan = routing.planRouting({ provider: 'claude', args: ['--model', 'opus', '--resume', 'x'], agentId: 'c 1', routerBase: 'http://127.0.0.1:9', routerIds: ['auto/coding'] });
  assert.deepEqual(plan.args, ['--model', 'opus', '--resume', 'x']);
  assert.deepEqual(plan.env, { ANTHROPIC_BASE_URL: 'http://127.0.0.1:9/a/c%201/anthropic' });
  assert.equal(plan.proxyUpstream, undefined);
});

test('a JSON call passes through byte for byte, with its own credentials, and only usage is logged', async (t) => {
  const reply = { id: 'msg_1', model: 'claude-opus-5-5', content: [{ type: 'text', text: 'hi' }], usage: { input_tokens: 5, output_tokens: 7, cache_read_input_tokens: 1200, cache_creation_input_tokens: 30 } };
  const up = await fakeAnthropic((req, res) => res.writeHead(200, { 'content-type': 'application/json', 'request-id': 'req_9' }).end(JSON.stringify(reply)));
  t.after(() => up.server.close());
  const { gw, calls, base } = await gateway(t, up.url);

  const body = '{"model":"claude-opus-5-5","max_tokens":64,"system":[{"type":"text","text":"x   y","cache_control":{"type":"ephemeral"}}],"messages":[{"role":"user","content":"hello   there"}]}';
  const res = await fetch(`${base}/v1/messages?beta=true`, {
    method: 'POST', body,
    headers: {
      'content-type': 'application/json', authorization: 'Bearer sk-ant-oat-SECRET', 'x-api-key': 'sk-ant-api-SECRET',
      'anthropic-version': '2023-06-01', 'anthropic-beta': 'oauth-2025-04-20,claude-code-20250219', 'x-claude-code-session-id': 's1',
      'accept-encoding': 'gzip'
    }
  });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('request-id'), 'req_9');
  assert.deepEqual(await res.json(), reply);

  const got = up.seen[0];
  assert.equal(got.url, '/v1/messages?beta=true');
  assert.equal(got.body.toString('utf8'), body, 'body bytes unchanged — no compression, no rewriting');
  assert.equal(got.headers.authorization, 'Bearer sk-ant-oat-SECRET');
  assert.equal(got.headers['x-api-key'], 'sk-ant-api-SECRET');
  assert.equal(got.headers['anthropic-version'], '2023-06-01');
  assert.equal(got.headers['anthropic-beta'], 'oauth-2025-04-20,claude-code-20250219');
  assert.equal(got.headers['x-claude-code-session-id'], 's1');
  assert.equal(got.headers['accept-encoding'], undefined);

  assert.equal(calls.length, 1);
  const c = calls[0];
  assert.equal(c.agent, 'claude-7');
  assert.equal(c.passthrough, true);
  assert.equal(c.model, 'claude-opus-5-5');
  assert.equal(c.tokensIn, 5);
  assert.equal(c.tokensOut, 7);
  assert.equal(c.cacheReadTokens, 1200);
  assert.equal(c.cacheWriteTokens, 30);
  assert.equal(c.costUsd, undefined, 'cost stays with the cost ledger');
  assert.ok(!JSON.stringify(calls).includes('SECRET'), 'no credential in the log');
  assert.ok(!JSON.stringify(calls).includes('hello'), 'no prompt text in the log');
  assert.equal(gw.stats().passthroughCalls, 1);
  assert.equal(core.summarizeCalls(calls).byAgent[0].unpriced, 0, 'pass-through calls are not shown as unpriced');
});

test('a streamed reply is relayed as it arrives, pings included, and its usage is read', async (t) => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const up = await fakeAnthropic(async (req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write('event: message_start\ndata: {"type":"message_start","message":{"model":"claude-sonnet-5-5","usage":{"input_tokens":3,"cache_read_input_tokens":100,"output_tokens":1}}}\n\n');
    res.write('event: ping\ndata: {"type":"ping"}\n\n');
    await gate;
    res.write('event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":9}}\n\n');
    res.end('event: message_stop\ndata: {"type":"message_stop"}\n\n');
  });
  t.after(() => up.server.close());
  const { calls, base } = await gateway(t, up.url);

  const res = await fetch(`${base}/v1/messages`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': 'k' },
    body: JSON.stringify({ model: 'claude-sonnet-5-5', stream: true, max_tokens: 10, messages: [{ role: 'user', content: 'x' }] })
  });
  assert.match(res.headers.get('content-type'), /event-stream/);
  const reader = res.body.getReader();
  const first = new TextDecoder().decode((await reader.read()).value);
  assert.match(first, /message_start/, 'the first events arrive before the stream is finished');
  release();
  let rest = '';
  for (;;) { const { done, value } = await reader.read(); if (done) break; rest += new TextDecoder().decode(value); }
  assert.match(first + rest, /"type":"ping"/);
  assert.match(rest, /message_stop/);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(calls[0].stream, true);
  assert.equal(calls[0].tokensOut, 9);
  assert.equal(calls[0].cacheReadTokens, 100);
});

test('count_tokens and the startup probe pass through but are not logged as calls', async (t) => {
  const up = await fakeAnthropic((req, res) => {
    if (req.method === 'HEAD') { res.writeHead(200).end(); return; }
    res.writeHead(200, { 'content-type': 'application/json' }).end('{"input_tokens":12}');
  });
  t.after(() => up.server.close());
  const { calls, base } = await gateway(t, up.url);
  const r1 = await fetch(`${base}/v1/messages/count_tokens?beta=true`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"model":"m","messages":[]}' });
  assert.deepEqual(await r1.json(), { input_tokens: 12 });
  const r2 = await fetch(`${base}/api/hello`, { method: 'HEAD' });
  assert.equal(r2.status, 200);
  assert.deepEqual(up.seen.map((s) => `${s.method} ${s.url}`), ['POST /v1/messages/count_tokens?beta=true', 'HEAD /api/hello']);
  assert.equal(calls.length, 0);
});

test('an error from Anthropic is relayed unmodified, Retry-After included', async (t) => {
  const errBody = '{"type":"error","error":{"type":"rate_limit_error","message":"slow down"}}';
  const up = await fakeAnthropic((req, res) => res.writeHead(429, { 'content-type': 'application/json', 'retry-after': '17' }).end(errBody));
  t.after(() => up.server.close());
  const { calls, base } = await gateway(t, up.url);
  const res = await fetch(`${base}/v1/messages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"model":"m","messages":[]}' });
  assert.equal(res.status, 429);
  assert.equal(res.headers.get('retry-after'), '17');
  assert.equal(await res.text(), errBody);
  assert.equal(up.seen.length, 1, 'never retried by the router');
  assert.equal(calls[0].status, 429);
  assert.equal(calls[0].errorType, 'rate_limit_error');
  assert.equal(calls[0].errorMessage, 'slow down');
});

test('a cancelled turn cancels the call to Anthropic', async (t) => {
  let closed = false;
  const up = await fakeAnthropic((req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write('event: message_start\ndata: {"type":"message_start","message":{"usage":{"input_tokens":1}}}\n\n');
    res.on('close', () => { closed = true; });
  });
  t.after(() => { up.server.closeAllConnections?.(); up.server.close(); });
  const { base } = await gateway(t, up.url);
  const ac = new AbortController();
  const res = await fetch(`${base}/v1/messages`, { method: 'POST', signal: ac.signal, headers: { 'content-type': 'application/json' }, body: '{"model":"m","stream":true,"messages":[]}' });
  await res.body.getReader().read();
  ac.abort();
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(closed, true);
});

test('Anthropic unreachable: an Anthropic-shaped 502 the agent can read', async (t) => {
  const { base } = await gateway(t, 'http://127.0.0.1:1');
  const res = await fetch(`${base}/v1/messages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  assert.equal(res.status, 502);
  const j = await res.json();
  assert.equal(j.type, 'error');
  assert.match(j.error.message, /could not reach Anthropic/);
});

test('web pages are refused: an Origin, a cross-site fetch, or a foreign Host never reaches a provider', async (t) => {
  const up = await fakeAnthropic((req, res) => res.writeHead(200, { 'content-type': 'application/json' }).end('{}'));
  t.after(() => up.server.close());
  const { port } = await gateway(t, up.url);
  const http = require('node:http');
  const send = (headers, path = '/v1/chat/completions') => new Promise((resolve) => {
    const r = http.request({ host: '127.0.0.1', port, method: 'POST', path, headers: { 'content-type': 'text/plain', ...headers } }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
    r.end('{"model":"auto/cheap","messages":[]}');
  });
  assert.equal(await send({ origin: 'https://evil.example' }), 403);
  assert.equal(await send({ 'sec-fetch-site': 'cross-site' }), 403);
  assert.equal(await send({ host: `evil.example:${port}` }), 403, 'DNS rebinding');
  assert.equal(await send({ origin: 'https://evil.example' }, '/a/x/anthropic/v1/messages'), 403);
  assert.equal(up.seen.length, 0);
  assert.equal(await send({ host: `localhost:${port}` }), 400, 'a local program by name is served (no route for an empty alias table)');
});

test('claudeRouteConflict finds settings that already send Claude elsewhere', () => {
  assert.equal(routing.claudeRouteConflict({ PATH: '/bin' }, undefined), undefined);
  assert.equal(routing.claudeRouteConflict({ CLAUDE_CODE_USE_BEDROCK: '1' }), 'CLAUDE_CODE_USE_BEDROCK');
  assert.equal(routing.claudeRouteConflict({}, { ANTHROPIC_BASE_URL: 'https://gw.example' }), 'ANTHROPIC_BASE_URL');
  assert.equal(routing.claudeRouteConflict({ CLAUDE_CODE_USE_VERTEX: '0' }), undefined);
  assert.equal(routing.claudeRouteConflict({ HTTPS_PROXY: 'http://proxy:8080' }), 'HTTPS_PROXY');
});
