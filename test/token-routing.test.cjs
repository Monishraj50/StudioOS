'use strict';

/**
 * "Route through Token Router" (OMNIROUTE-ADAPTATION-PLAN.md phase 8): the pure
 * per-engine plan, the router reading the agent from its URL, and the whole qwen
 * path end to end — the hive's real proxy sidecar (PROXY_BRIDGE_SHIM) with its
 * upstream set to a router, which in turn calls a fake provider. Loopback only.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const net = require('node:net');
const { spawn } = require('node:child_process');
const { mkdtempSync, writeFileSync, rmSync } = require('node:fs');
const { join } = require('node:path');
const os = require('node:os');
const loadTs = require('./load-ts.cjs');

const routing = loadTs('src/shared/tokenRouting.ts');
const { TokenGateway } = loadTs('src/main/tokenGateway.ts');

const IDS = ['auto/fast', 'auto/cheap', 'auto/coding', 'groq/llama-3.3-70b-versatile'];

test('routingSupport: qwen, opencode and Claude Code can be routed; others say why not', () => {
  assert.deepEqual(routing.routingSupport('qwen'), { ok: true, mode: 'sidecar' });
  assert.deepEqual(routing.routingSupport('opencode'), { ok: true, mode: 'opencode' });
  assert.deepEqual(routing.routingSupport('claude'), { ok: true, mode: 'anthropic' });
  assert.deepEqual(routing.routingSupport(undefined), { ok: true, mode: 'anthropic' }, 'no provider means Claude Code');
  for (const p of ['codex', 'crush', 'pi', 'gemini']) {
    const r = routing.routingSupport(p);
    assert.equal(r.ok, false, String(p));
    assert.ok(r.reason.length > 10);
  }
});

test('agent URL ends in /v1 and round-trips through splitAgentPath', () => {
  const url = routing.agentRouterUrl('http://127.0.0.1:5000/', 'jim mx1');
  assert.equal(url, 'http://127.0.0.1:5000/a/jim%20mx1/v1');
  assert.deepEqual(routing.splitAgentPath('/a/jim%20mx1/v1/chat/completions'), { agent: 'jim mx1', path: '/v1/chat/completions' });
  assert.deepEqual(routing.splitAgentPath('/v1/models'), { path: '/v1/models' });
});

test('routedModel: choice, else own model when served, else auto/coding', () => {
  assert.equal(routing.routedModel('auto/cheap', 'x', IDS), 'auto/cheap');
  assert.equal(routing.routedModel(undefined, 'groq/llama-3.3-70b-versatile', IDS), 'groq/llama-3.3-70b-versatile');
  assert.equal(routing.routedModel(undefined, 'qwen3-coder-plus', IDS), 'auto/coding');
  assert.equal(routing.routedModel('gone-model', undefined, IDS), 'auto/coding');
});

test('qwen plan: model set, sidecar upstream is the agent URL, nothing else', () => {
  const plan = routing.planRouting({ provider: 'qwen', args: ['--yolo', '--model', 'qwen3-coder-plus'], agentId: 'q1', routerBase: 'http://127.0.0.1:9', routerIds: IDS });
  assert.deepEqual(plan.args, ['--yolo', '--model', 'auto/coding']);
  assert.equal(plan.proxyUpstream, 'http://127.0.0.1:9/a/q1/v1');
  assert.equal(plan.opencodeProvider, undefined);
  const noModel = routing.planRouting({ provider: 'qwen', args: ['--yolo'], agentId: 'q1', routerBase: 'http://127.0.0.1:9', routerIds: IDS });
  assert.deepEqual(noModel.args, ['--yolo', '--model', 'auto/coding']);
});

test('opencode plan: studioos provider in the app\'s existing shape, model prefixed, idempotent', () => {
  const plan = routing.planRouting({ provider: 'opencode', args: ['--model', 'groq/llama-3.3-70b-versatile'], agentId: 'o1', routerBase: 'http://127.0.0.1:9', routerIds: IDS });
  assert.deepEqual(plan.args, ['--model', 'studioos/groq/llama-3.3-70b-versatile']);
  const p = plan.opencodeProvider.studioos;
  assert.equal(p.npm, '@ai-sdk/openai-compatible');
  assert.equal(p.options.baseURL, 'http://127.0.0.1:9/a/o1/v1');
  assert.deepEqual(Object.keys(p.models), IDS);
  assert.equal(plan.proxyUpstream, undefined);
  const again = routing.planRouting({ provider: 'opencode', args: plan.args, agentId: 'o1', routerBase: 'http://127.0.0.1:9', routerIds: IDS });
  assert.deepEqual(again.args, plan.args, 'a saved studioos/… model is not prefixed twice');
});

test('unsupported engines are skipped with a reason and their args untouched', () => {
  const plan = routing.planRouting({ provider: 'codex', args: ['--model', 'gpt'], agentId: 'c', routerBase: 'http://x', routerIds: IDS });
  assert.ok(plan.skip);
});

function listen(server) {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
}

test('the router reads the agent from /a/<id>/v1 and serves /v1/models there too', async (t) => {
  const up = createServer((req, res) => res.writeHead(200, { 'content-type': 'application/json' }).end('{"choices":[]}'));
  const upPort = await listen(up);
  t.after(() => up.close());
  const calls = [];
  const gw = new TokenGateway({
    logCall: (r) => calls.push(r),
    aliases: { 'auto/fast': [], 'auto/cheap': [], 'auto/coding': [{ label: 'u', baseUrl: `http://127.0.0.1:${upPort}`, model: 'm', tier: 'free' }] }
  });
  const { port } = await gw.start(0);
  t.after(() => gw.stop());
  const models = await (await fetch(`http://127.0.0.1:${port}/a/jim/v1/models`)).json();
  assert.ok(models.data.some((m) => m.id === 'auto/coding'));
  const r = await fetch(`http://127.0.0.1:${port}/a/jim/v1/chat/completions`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'auto/coding', messages: [{ role: 'user', content: 'x' }] })
  });
  assert.equal(r.status, 200);
  assert.equal(calls[0].agent, 'jim');
});

test('qwen path end to end: CLI → hive sidecar → router (/a/<id>/v1) → provider; sidecar still emits hive events', async (t) => {
  // hive.ts pulls in electron-free modules only through load-ts (other tests load it the same way).
  const { PROXY_BRIDGE_SHIM } = loadTs('src/main/hive.ts');
  const dir = mkdtempSync(join(os.tmpdir(), 'route-e2e-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  // Fake provider.
  const seenByProvider = [];
  const provider = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      seenByProvider.push(JSON.parse(raw));
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({
        id: 'r1', model: 'real-model', choices: [{ message: { role: 'assistant', content: 'done' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 12, completion_tokens: 3 }
      }));
    });
  });
  const providerPort = await listen(provider);
  t.after(() => provider.close());

  // Router.
  const calls = [];
  const gw = new TokenGateway({
    logCall: (r) => calls.push(r),
    aliases: { 'auto/fast': [], 'auto/cheap': [], 'auto/coding': [{ label: 'p', baseUrl: `http://127.0.0.1:${providerPort}`, model: 'real-model', tier: 'free' }] }
  });
  const { port: routerPort } = await gw.start(0);
  t.after(() => gw.stop());

  // Hive socket stub that collects the sidecar's events.
  const sock = join(dir, 'h.sock');
  const events = [];
  const hiveSock = net.createServer((c) => {
    let buf = '';
    c.on('data', (d) => { buf += d; });
    c.on('end', () => { for (const line of buf.split('\n')) if (line.trim()) events.push(JSON.parse(line)); });
  });
  await new Promise((r) => hiveSock.listen(sock, r));
  t.after(() => hiveSock.close());

  // The real sidecar, upstream = this agent's router address.
  const script = join(dir, 'hive-proxy.cjs');
  writeFileSync(script, PROXY_BRIDGE_SHIM);
  const plan = routing.planRouting({ provider: 'qwen', args: [], agentId: 'qwen-1', routerBase: `http://127.0.0.1:${routerPort}`, routerIds: gw.modelIds() });
  const child = spawn(process.execPath, [script], {
    env: { ...process.env, HIVE_SOCK: sock, AGENT_ID: 'qwen-1', UPSTREAM_BASE_URL: plan.proxyUpstream, HIVE_PROXY_SESSION: 's1', HIVE_PROXY_API: 'openai' },
    stdio: ['ignore', 'pipe', 'ignore']
  });
  t.after(() => child.kill());
  const sidecarPort = await new Promise((resolve, reject) => {
    child.stdout.once('data', (d) => resolve(JSON.parse(String(d).split('\n')[0]).port));
    child.once('error', reject);
  });
  assert.ok(sidecarPort > 0);

  // What qwen does with OPENAI_BASE_URL=<sidecar>: POST <base>/chat/completions.
  const res = await fetch(`http://127.0.0.1:${sidecarPort}/chat/completions`, {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer agent-own-key' },
    body: JSON.stringify({ model: plan.model, messages: [{ role: 'user', content: 'hi' }] })
  });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).choices[0].message.content, 'done');
  assert.equal(seenByProvider[0].model, 'real-model', 'the router resolved auto/coding');
  assert.equal(calls[0].agent, 'qwen-1');
  assert.equal(calls[0].tokensIn, 12);

  // Sidecar events: cost sample now, Stop after its ~800 ms debounce.
  await new Promise((r) => setTimeout(r, 1200));
  const kinds = events.map((e) => e.hook_event_name);
  assert.ok(kinds.includes('CostSample'), `events: ${kinds}`);
  assert.ok(kinds.includes('Stop'), `events: ${kinds}`);
});
