/**
 * TokenGateway — the real `node:http` server behind the Token Router.
 *
 * Loopback-only (127.0.0.1), same shape as `IntegrationBroker`: `start`/`stop`/
 * `running`/`url`. OpenAI-compatible, so any engine that can be told a custom
 * base URL (opencode, crush, pi — see `hasOssQuickPicks` in shared/ossModels.ts)
 * can point at it. Routes:
 *   POST /v1/chat/completions — the request, every field passed through, with
 *                               `model` rewritten per target; streams when asked.
 *   GET  /v1/models           — the aliases and every target id.
 *
 * Request flow: resolve the requested model/alias to an ordered target list →
 * compress the messages → check the exact-match cache → walk the targets (and,
 * within a target, its pool of keys) until one answers 2xx → cache + record
 * usage + log the call + return. A streamed reply falls back to the next target
 * only before its first byte has been sent.
 *
 * Resilience, cost headers and the call log are adapted from OmniRoute's
 * circuit breaker, key cooldowns, model lockout, idempotency window and
 * `X-OmniRoute-*` headers (see OMNIROUTE-ADAPTATION-PLAN.md phases 1–3).
 * Everything stays in this process; nothing is sent anywhere but the target.
 */
import { createServer, request as httpRequest, type Server, type IncomingMessage, type ServerResponse } from 'node:http';
import { request as httpsRequest } from 'node:https';
import {
  compressMessages, cacheKeyFor, isCacheable, resolveTargets, estimateTokens, recordRequest, recordFailedRequest,
  reviveUsage, classifyFailure, parseRetryAfter, costOf, anthropicUsageFromJson, AnthropicStreamUsage, errorSummary,
  ResponseCache, GatewayHealth, IdempotencyCache, EMPTY_USAGE,
  isGatewayAlias, isExtraAlias, extraAliasTargets, orderTargets, uniqueTargets, routeKey, TargetStatsBook, COMBO_PREFIX, EXTRA_ALIASES,
  type ComboConfig, type AliasTable, type ChatMessage, type GatewayTarget, type GatewayUsage, type ServedBy,
  type ModelPrice, type GatewayCallRecord, type TargetHealthRow
} from '../shared/tokenGatewayCore';
import { splitAgentPath } from '../shared/tokenRouting';

/** Content given as parts can carry base64 images, so this is generous. */
const MAX_BODY_BYTES = 32 * 1024 * 1024;
const CACHE_TTL_MS = 10 * 60_000;
/** No response headers from the target within this → try the next one. */
const HEADER_TIMEOUT_MS = 30_000;
/** A non-streamed body must arrive within this once headers are in. */
const BODY_TIMEOUT_MS = 5 * 60_000;
/** A stream that sends nothing for this long is cut. */
const STREAM_IDLE_MS = 2 * 60_000;
const SAVE_DEBOUNCE_MS = 2_000;
const MAX_ERROR_BODY = 64 * 1024;

function isLoopback(addr: string): boolean {
  const a = addr.replace(/^::ffff:/, '');
  return a === '::1' || a.startsWith('127.');
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += (chunk as Buffer).length;
    if (bytes > MAX_BODY_BYTES) throw new Error('body too large');
    chunks.push(chunk as Buffer);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  return text ? JSON.parse(text) : {};
}

/** Header values must be plain ASCII. */
function hv(v: string): string {
  return v.replace(/·/g, '-').replace(/→/g, '->').replace(/[^\x20-\x7e]/g, '').slice(0, 512);
}

function header(req: IncomingMessage, name: string): string | undefined {
  const v = req.headers[name];
  return Array.isArray(v) ? v[0] : v;
}

/** Default key lookup: `NAME`, then `NAME_2` … `NAME_9` from the environment. */
function envKeys(envName: string): string[] {
  const out: string[] = [];
  for (const n of [envName, ...Array.from({ length: 8 }, (_, i) => `${envName}_${i + 2}`)]) {
    const v = process.env[n];
    if (v && !out.includes(v)) out.push(v);
  }
  return out;
}

interface UpstreamUsage { prompt_tokens?: number; completion_tokens?: number; cost?: number }

interface Reply {
  status: number;
  headers: Record<string, string>;
  body: string;
}

type AttemptFailure = { ok: false; status?: number; error: string; retryAfterMs?: number; body?: string; contentType?: string; clientGone?: boolean };
type AttemptSuccess = { ok: true; response: Response; controller: AbortController };

export interface TokenGatewayDeps {
  aliases: AliasTable;
  /** Resolve a literal (non-alias) model id to a single target. Defaults to
   *  looking the id up among the alias table's targets (what `/v1/models` lists). */
  resolveLiteral?: (model: string) => GatewayTarget | undefined;
  /** One line per request, for a console/activity trail. Optional. */
  log?: (line: string) => void;
  /** Every key for an env-var name, in pool order: the encrypted store first,
   *  then the environment. Defaults to the environment only. */
  getKeys?: (envName: string) => string[];
  /** Price per target id or model, $ per million tokens. */
  prices?: () => Record<string, ModelPrice>;
  /** One record per call, never with prompt or reply text. */
  logCall?: (record: GatewayCallRecord) => void;
  /** Saved counters from the last session, and where to save them. */
  loadUsage?: () => unknown;
  saveUsage?: (usage: GatewayUsage) => void;
  /** Your own providers' targets (plan phase 7), read live from config. */
  customTargets?: () => GatewayTarget[];
  /** Your saved combos by name (`combo/<name>`), read live from config. */
  combos?: () => Record<string, ComboConfig>;
  /** Uniform in [0, 1), for the weighted and p2c strategies. Default Math.random. */
  rand?: () => number;
  /** Where Claude Code's calls go on (plan phase 5a). Default https://api.anthropic.com. */
  anthropicBaseUrl?: string;
  /** Test hooks. */
  headerTimeoutMs?: number;
  streamIdleMs?: number;
  now?: () => number;
}

export class TokenGateway {
  private server: Server | null = null;
  private port = 0;
  private readonly cache: ResponseCache;
  private readonly health: GatewayHealth;
  private readonly idem: IdempotencyCache<Reply>;
  private usage: GatewayUsage;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly deps: TokenGatewayDeps;
  private readonly now: () => number;
  private readonly routeStats = new TargetStatsBook();
  private readonly comboTurns = new Map<string, number>();
  /** Route key of the target that last answered (auto/lkgp). */
  private lastGood: string | undefined;

  constructor(deps: TokenGatewayDeps) {
    this.deps = deps;
    this.now = deps.now ?? Date.now;
    this.cache = new ResponseCache(500, this.now);
    this.health = new GatewayHealth(this.now);
    this.idem = new IdempotencyCache<Reply>(5_000, this.now);
    let saved: unknown;
    try { saved = deps.loadUsage?.(); } catch { saved = undefined; }
    this.usage = saved ? reviveUsage(saved) : { ...EMPTY_USAGE };
  }

  start(preferredPort = 0): Promise<{ ok: boolean; port?: number; error?: string }> {
    return new Promise((resolve) => {
      if (this.server) { resolve({ ok: true, port: this.port }); return; }
      const server = createServer((req, res) => void this.handle(req, res));
      const onError = (e: Error): void => { server.off('listening', onListening); resolve({ ok: false, error: e.message }); };
      const onListening = (): void => {
        server.off('error', onError);
        this.server = server;
        const addr = server.address();
        this.port = addr && typeof addr === 'object' ? addr.port : preferredPort;
        resolve({ ok: true, port: this.port });
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(preferredPort, '127.0.0.1'); // loopback only — never tunneled
    });
  }

  stop(): void {
    try { this.server?.close(); } catch { /* noop */ }
    this.server = null;
    this.port = 0;
    this.flushUsage();
  }

  running(): boolean {
    return !!this.server && this.port > 0;
  }

  url(): string {
    return `http://127.0.0.1:${this.port}`;
  }

  stats(): GatewayUsage {
    return this.usage;
  }

  private fromLocalProgram(req: IncomingMessage): boolean {
    if (req.headers.origin !== undefined) return false;
    const site = header(req, 'sec-fetch-site');
    if (site !== undefined && site !== 'none') return false;
    const host = (header(req, 'host') ?? '').toLowerCase();
    return host === `127.0.0.1:${this.port}` || host === `localhost:${this.port}` || host === `[::1]:${this.port}`;
  }

  /** Every distinct target: the aliases', then your own providers'. */
  private allTargets(): GatewayTarget[] {
    let custom: GatewayTarget[] = [];
    try { custom = this.deps.customTargets?.() ?? []; } catch { custom = []; }
    return uniqueTargets([...Object.values(this.deps.aliases).flat(), ...custom]);
  }

  private combos(): Record<string, ComboConfig> {
    try { return this.deps.combos?.() ?? {}; } catch { return {}; }
  }

  /** The targets for a request, in the order to try them (plan phase 7). The
   *  three original aliases and literal ids resolve exactly as before. */
  private route(requestedModel: string, pin: string | undefined): { targets: GatewayTarget[]; error?: string } {
    if (pin) {
      const t = this.allTargets().find((x) => x.id === pin);
      return t ? { targets: [t] } : { targets: [], error: `no target "${pin}" to pin to` };
    }
    if (isGatewayAlias(requestedModel)) return { targets: resolveTargets(requestedModel, this.deps.aliases) };
    if (isExtraAlias(requestedModel)) {
      const targets = extraAliasTargets(requestedModel, this.allTargets(), { prices: this.deps.prices?.(), lastGood: this.lastGood });
      if (targets.length > 0) return { targets };
      return { targets, error: requestedModel === 'auto/subscription'
        ? 'no subscription providers: mark one of your providers as a subscription'
        : 'no local targets: set an Ollama model or add a provider with tier "local"' };
    }
    if (requestedModel.startsWith(COMBO_PREFIX)) {
      const name = requestedModel.slice(COMBO_PREFIX.length);
      const combo = Object.prototype.hasOwnProperty.call(this.combos(), name) ? this.combos()[name] : undefined;
      if (!combo) return { targets: [], error: `no combo "${name}"` };
      const byId = new Map(this.allTargets().filter((t) => t.id).map((t) => [t.id!, t]));
      const listed = combo.targets.map((id) => byId.get(id)).filter((t): t is GatewayTarget => !!t);
      if (listed.length === 0) return { targets: [], error: `combo "${name}" has no target the router knows` };
      const turn = this.comboTurns.get(name) ?? 0;
      this.comboTurns.set(name, turn + 1);
      return { targets: orderTargets(combo.strategy, listed, {
        stats: (k) => this.routeStats.get(k), rand: this.deps.rand ?? Math.random, turn, weights: combo.weights, prices: this.deps.prices?.()
      }) };
    }
    return { targets: resolveTargets(requestedModel, this.deps.aliases, this.literal(requestedModel)) };
  }

  /** One row per target: up, cooling (a model locked out) or open (breaker). */
  healthRows(): TargetHealthRow[] {
    return this.health.snapshot(this.allTargets());
  }

  /** Ids a caller can ask for: the aliases, then each target id. */
  modelIds(): string[] {
    const ids = Object.keys(this.deps.aliases);
    const all = this.allTargets();
    for (const a of EXTRA_ALIASES) if (extraAliasTargets(a, all).length > 0) ids.push(a);
    for (const name of Object.keys(this.combos())) ids.push(`${COMBO_PREFIX}${name}`);
    for (const t of all) if (t.id && !ids.includes(t.id)) ids.push(t.id);
    return ids;
  }

  private literal(model: string): GatewayTarget | undefined {
    if (this.deps.resolveLiteral) return this.deps.resolveLiteral(model);
    return this.allTargets().find((t) => t.id === model);
  }

  private record(next: GatewayUsage): void {
    this.usage = next;
    if (!this.deps.saveUsage || this.saveTimer) return;
    this.saveTimer = setTimeout(() => { this.saveTimer = null; this.flushUsage(); }, SAVE_DEBOUNCE_MS);
    (this.saveTimer as { unref?: () => void }).unref?.();
  }

  private flushUsage(): void {
    if (this.saveTimer) { clearTimeout(this.saveTimer); this.saveTimer = null; }
    try { this.deps.saveUsage?.(this.usage); } catch { /* best effort */ }
  }

  private logCall(rec: GatewayCallRecord, noLog: boolean): void {
    if (noLog) return;
    try { this.deps.logCall?.(rec); } catch { /* the log must never break a reply */ }
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const remote = req.socket.remoteAddress ?? '';
    if (!isLoopback(remote)) { res.writeHead(403).end(); return; }
    // A web page open in the person's browser is also on this machine. The
    // router spends the person's own keys, so it serves programs only: anything
    // a browser sends (an Origin, a cross-site fetch) is refused, and so is any
    // Host other than this address (which also stops DNS rebinding).
    if (!this.fromLocalProgram(req)) {
      res.writeHead(403, { 'content-type': 'application/json' }).end(JSON.stringify({ error: 'the Token Router only serves programs on this machine, not web pages' }));
      return;
    }
    // A routed agent's address names it: /a/<agentId>/v1/… (shared/tokenRouting.ts).
    const { agent: pathAgent, path } = splitAgentPath((req.url ?? '').split('?')[0].replace(/\/+$/, ''));

    // Claude Code (ANTHROPIC_BASE_URL = …/a/<agent>/anthropic): every path passes through unchanged.
    if (path === '/anthropic' || path.startsWith('/anthropic/')) {
      const rawPath = (req.url ?? '').replace(/^\/a\/[^/]+/, '').slice('/anthropic'.length) || '/';
      await this.passthrough(req, res, pathAgent, rawPath);
      return;
    }
    if (req.method === 'GET' && path === '/v1/models') {
      const data = this.modelIds().map((id) => ({ id, object: 'model', created: 0, owned_by: 'studioos-token-router' }));
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ object: 'list', data }));
      return;
    }
    if (req.method !== 'POST' || path !== '/v1/chat/completions') { res.writeHead(404).end(); return; }

    let body: Record<string, unknown>;
    try {
      const parsed = await readJsonBody(req);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('body must be a JSON object');
      body = parsed as Record<string, unknown>;
    } catch (e) {
      res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ error: (e as Error).message }));
      return;
    }

    const idemKey = header(req, 'idempotency-key');
    if (idemKey && body.stream !== true) {
      const { value, replay } = this.idem.run(`${idemKey} ${JSON.stringify(body)}`, async () => (await this.serve(req, null, body, false, pathAgent)) as Reply);
      let reply: Reply;
      try { reply = await value; } catch (e) {
        reply = { status: 500, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ error: (e as Error).message }) };
      }
      const headers = replay ? { ...reply.headers, 'x-studioos-idempotent-replay': 'true' } : reply.headers;
      if (!res.writableEnded) res.writeHead(reply.status, headers).end(reply.body);
      return;
    }
    const reply = await this.serve(req, res, body, body.stream === true, pathAgent);
    if (reply && !res.headersSent) res.writeHead(reply.status, reply.headers).end(reply.body);
  }

  /** Serve one request. With `streamTo`, a successful streamed reply is written
   *  straight to `res` and null is returned; every other outcome is returned as
   *  a Reply for the caller to write. `res` closing early aborts the upstream. */
  private async serve(req: IncomingMessage, res: ServerResponse | null, body: Record<string, unknown>, streamTo: boolean, pathAgent?: string): Promise<Reply | null> {
    // The client leaving (an agent's turn cancelled) stops everything at once:
    // no further targets, no penalty for the provider. A request's own 'close'
    // fires once its body is read, so the response's early 'close' is the signal.
    // The idempotent path passes no response: a second caller may be waiting.
    const client = new AbortController();
    if (res) res.once('close', () => { if (!res.writableEnded) client.abort(); });
    const started = this.now();
    const agent = pathAgent ?? header(req, 'x-studioos-agent')?.slice(0, 120);
    const noLog = header(req, 'x-studioos-no-log') === 'true';
    const requestedModel = typeof body.model === 'string' ? body.model : '';
    const stream = body.stream === true;
    const rawMessages = Array.isArray(body.messages) ? (body.messages as ChatMessage[]) : [];
    const { messages, charsSaved } = compressMessages(rawMessages);
    const json = (status: number, payload: unknown, extra: Record<string, string> = {}): Reply =>
      ({ status, headers: { 'content-type': 'application/json', ...extra }, body: JSON.stringify(payload) });
    const base: Omit<GatewayCallRecord, 'latencyMs' | 'status' | 'attempts' | 'cache'> = { ts: started, agent, requested: requestedModel, stream };

    const pin = header(req, 'x-studioos-route')?.trim() || undefined;
    const { targets, error: routeError } = this.route(requestedModel, pin);
    if (targets.length === 0) {
      this.record(recordFailedRequest(this.usage, charsSaved));
      this.logCall({ ...base, cache: false, latencyMs: this.now() - started, status: 400, attempts: 0 }, noLog);
      return json(400, { error: routeError ?? `no route for model "${requestedModel}"` });
    }

    const requestTokens = estimateTokens(JSON.stringify(messages));
    const cacheable = isCacheable(body);
    // A combo or new alias may put a different target first each call; its
    // replies are cached under its own name so a repeat still hits.
    const reordered = !pin && (isExtraAlias(requestedModel) || requestedModel.startsWith(COMBO_PREFIX));
    const key = cacheKeyFor(reordered ? requestedModel : targets[0].model, messages, body);
    const cached = cacheable ? this.cache.get(key) as { payload: unknown; target: GatewayTarget; costUsd: number | null } | undefined : undefined;
    if (cached !== undefined) {
      this.record(recordRequest(this.usage, 'cache', requestTokens, charsSaved));
      this.deps.log?.(`cache hit — ${cached.target.label}`);
      this.logCall({
        ...base, target: cached.target.label, model: cached.target.model, tier: 'cache', tokensIn: 0, tokensOut: 0, costUsd: 0,
        cache: true, latencyMs: this.now() - started, status: 200, attempts: 0
      }, noLog);
      return json(200, cached.payload, {
        'x-studioos-provider': hv(cached.target.label), 'x-studioos-model': hv(cached.target.model), 'x-studioos-cache': 'HIT',
        'x-studioos-cost': '0', 'x-studioos-cost-saved': cached.costUsd == null ? 'unknown' : cached.costUsd.toFixed(6),
        'x-studioos-fallback-attempts': '0', 'x-studioos-decision': hv(`${requestedModel} -> cache (${cached.target.label})`)
      });
    }

    const upstreamBodyFor = (t: GatewayTarget): string => JSON.stringify({ ...body, model: t.model, messages });
    const skipped: string[] = [];
    let attempts = 0;
    let lastError: string | null = null;
    let clientError: AttemptFailure | null = null;
    let all429 = true;
    let minRetryMs: number | undefined;

    for (const target of targets) {
      if (client.signal.aborted) break;
      if (!this.health.canTry(target)) { skipped.push(`${target.label}: breaker open`); continue; }
      let pool: string[] = [''];
      let poolName = '';
      if (target.apiKeyEnv) {
        poolName = target.apiKeyEnv;
        pool = (this.deps.getKeys ?? envKeys)(target.apiKeyEnv);
        if (pool.length === 0) { this.health.release(target); lastError = `missing ${target.apiKeyEnv}`; skipped.push(`${target.label}: no key`); continue; }
      }
      const order = poolName ? this.health.keyOrder(poolName, pool.length, target) : [0];
      if (order.length === 0) { this.health.release(target); skipped.push(`${target.label}: keys cooling`); continue; }

      let tried = false;
      for (const idx of order) {
        if (client.signal.aborted) break;
        tried = true;
        attempts += 1;
        const keyName = poolName ? `${poolName}#${idx}` : undefined;
        const attemptStart = this.now();
        const r = await this.attempt(target, pool[idx], upstreamBodyFor(target), client.signal);
        if (!r.ok && r.clientGone) break;
        this.routeStats.record(routeKey(target), r.ok, r.ok ? this.now() - attemptStart : undefined);
        if (r.ok) this.lastGood = routeKey(target);
        if (!r.ok) {
          const kind = classifyFailure(r.status);
          if (r.status === 429) { if (r.retryAfterMs !== undefined) minRetryMs = Math.min(minRetryMs ?? Infinity, r.retryAfterMs); } else all429 = false;
          this.health.fail(target, kind, r.error, { key: keyName, retryAfterMs: r.retryAfterMs });
          lastError = r.error;
          skipped.push(`${target.label}: ${r.status ?? 'error'}`);
          this.deps.log?.(`${target.label} failed: ${r.error} — falling back`);
          // A refusal of the request itself (too long for this model, a field it
          // won't take) is kept to relay if nothing else works, but the next
          // target may well accept it, so the cascade goes on.
          if (kind === 'request') clientError = r;
          if (kind === 'target' || kind === 'request') break;
          continue; // model locked or key refused: the next key in the pool
        }

        const decision = hv([`${requestedModel} -> ${target.label}`, ...skipped.map((s) => `skipped ${s}`)].join('; '));
        const common = {
          'x-studioos-provider': hv(target.label), 'x-studioos-model': hv(target.model), 'x-studioos-cache': 'MISS',
          'x-studioos-fallback-attempts': String(attempts - 1), 'x-studioos-decision': decision
        };
        const ctype = r.response.headers.get('content-type') ?? '';

        if (streamTo && ctype.includes('text/event-stream')) {
          const usage = await this.relayStream(r, res!, { 'content-type': ctype, 'cache-control': 'no-cache', ...common });
          this.health.ok(target, keyName);
          const costUsd = costOf(target, usage, this.deps.prices?.());
          this.record(recordRequest(this.usage, target.tier as ServedBy, requestTokens, charsSaved,
            { tokensIn: usage?.prompt_tokens, tokensOut: usage?.completion_tokens, costUsd }));
          this.logCall({
            ...base, target: target.label, model: target.model, tier: target.tier, tokensIn: usage?.prompt_tokens, tokensOut: usage?.completion_tokens,
            costUsd, cache: false, latencyMs: this.now() - started, status: 200, attempts
          }, noLog);
          this.deps.log?.(`streamed by ${target.label} (${target.tier})`);
          return null;
        }

        let payload: unknown;
        try {
          const text = await this.readBody(r);
          payload = JSON.parse(text);
        } catch (e) {
          this.health.fail(target, 'target', `unreadable reply: ${(e as Error).message}`, { key: keyName });
          lastError = `${target.label} sent an unreadable reply`;
          skipped.push(`${target.label}: unreadable`);
          break;
        }
        this.health.ok(target, keyName);
        const usage = (payload as { usage?: UpstreamUsage })?.usage;
        const costUsd = costOf(target, usage, this.deps.prices?.());
        if (cacheable) this.cache.set(key, { payload, target, costUsd }, CACHE_TTL_MS);
        this.record(recordRequest(this.usage, target.tier as ServedBy, requestTokens, charsSaved,
          { tokensIn: usage?.prompt_tokens, tokensOut: usage?.completion_tokens, costUsd }));
        this.logCall({
          ...base, target: target.label, model: target.model, tier: target.tier, tokensIn: usage?.prompt_tokens, tokensOut: usage?.completion_tokens,
          costUsd, cache: false, latencyMs: this.now() - started, status: 200, attempts
        }, noLog);
        this.deps.log?.(`served by ${target.label} (${target.tier})`);
        return json(200, payload, {
          ...common,
          ...(usage?.prompt_tokens !== undefined ? { 'x-studioos-tokens-in': String(usage.prompt_tokens) } : {}),
          ...(usage?.completion_tokens !== undefined ? { 'x-studioos-tokens-out': String(usage.completion_tokens) } : {}),
          'x-studioos-cost': costUsd == null ? 'unknown' : costUsd.toFixed(6)
        });
      }
      if (!tried) this.health.release(target);
    }

    this.record(recordFailedRequest(this.usage, charsSaved));
    if (client.signal.aborted) {
      this.logCall({ ...base, cache: false, latencyMs: this.now() - started, status: 499, attempts }, noLog);
      this.deps.log?.(`client left — ${requestedModel} cancelled`);
      return null;
    }
    const extra: Record<string, string> = { 'x-studioos-fallback-attempts': String(Math.max(0, attempts - 1)), 'x-studioos-decision': hv(skipped.join('; ')) };
    if (clientError) {
      // Every target refused or failed, and one refused the request itself:
      // relay the provider's own answer, so the agent can see what to fix.
      const status = clientError.status ?? 400;
      this.logCall({ ...base, cache: false, latencyMs: this.now() - started, status, attempts }, noLog);
      return { status, headers: { 'content-type': clientError.contentType || 'application/json', ...extra }, body: clientError.body ?? JSON.stringify({ error: clientError.error }) };
    }
    if (attempts > 0 && all429) {
      // Everything is rate limited: say so, with the soonest retry, so agents back off.
      if (minRetryMs !== undefined) extra['retry-after'] = String(Math.max(1, Math.ceil(minRetryMs / 1000)));
      this.logCall({ ...base, cache: false, latencyMs: this.now() - started, status: 429, attempts }, noLog);
      return json(429, { error: `every target is rate limited for "${requestedModel}"`, lastError }, extra);
    }
    this.logCall({ ...base, cache: false, latencyMs: this.now() - started, status: 502, attempts }, noLog);
    return json(502, { error: `every target failed for "${requestedModel}"`, lastError }, extra);
  }

  /**
   * Claude Code pass-through (OMNIROUTE-ADAPTATION-PLAN.md phase 5a). The request
   * goes on to Anthropic exactly as the agent sent it: same method, path, query,
   * headers (its own API key or plan login included) and body bytes; the reply
   * comes back the same way, streamed. Nothing is rewritten, compressed, cached
   * or retried, so Anthropic's prompt caching is untouched. The only change is
   * `accept-encoding`, dropped so the reply can be read for its usage figures
   * (as the hive's proxy sidecar does). No header or body is ever logged or
   * kept: only the model name and the usage numbers.
   */
  private async passthrough(req: IncomingMessage, res: ServerResponse, agent: string | undefined, rawPath: string): Promise<void> {
    const started = this.now();
    const noLog = header(req, 'x-studioos-no-log') === 'true';
    let body: Buffer;
    try {
      const chunks: Buffer[] = [];
      let bytes = 0;
      for await (const chunk of req) {
        bytes += (chunk as Buffer).length;
        if (bytes > MAX_BODY_BYTES) throw new Error('body too large');
        chunks.push(chunk as Buffer);
      }
      body = Buffer.concat(chunks);
    } catch (e) {
      res.writeHead(413, { 'content-type': 'application/json' }).end(JSON.stringify({ error: (e as Error).message }));
      return;
    }
    const base = (this.deps.anthropicBaseUrl ?? 'https://api.anthropic.com').replace(/\/+$/, '');
    let target: URL;
    try { target = new URL(base + rawPath); } catch {
      res.writeHead(502, { 'content-type': 'application/json' }).end(JSON.stringify({ error: 'bad upstream address' }));
      return;
    }
    const pathOnly = rawPath.split('?')[0];
    const isMessages = req.method === 'POST' && pathOnly === '/v1/messages';
    let requestedModel = '';
    let stream = false;
    if (isMessages) {
      try {
        const parsed = JSON.parse(body.toString('utf8')) as { model?: unknown; stream?: unknown };
        if (typeof parsed.model === 'string') requestedModel = parsed.model;
        stream = parsed.stream === true;
      } catch { /* not JSON: still forwarded as it is */ }
    }

    const headers: Record<string, string | string[]> = {};
    for (const [k, v] of Object.entries(req.headers)) {
      if (v === undefined) continue;
      const key = k.toLowerCase();
      // Hop-by-hop headers and our own markers stay here.
      if (['host', 'connection', 'keep-alive', 'transfer-encoding', 'upgrade', 'proxy-connection', 'accept-encoding', 'content-length'].includes(key)) continue;
      if (key.startsWith('x-studioos-')) continue;
      headers[key] = v;
    }
    if (body.length > 0 || req.method === 'POST') headers['content-length'] = String(body.length);

    let finished = false;
    const finish = (status: number, usage: ReturnType<typeof anthropicUsageFromJson>, errBody?: string): void => {
      if (finished) return;
      finished = true;
      if (!isMessages) return; // count_tokens and the rest: forwarded, not counted
      this.record({
        ...this.usage,
        requests: this.usage.requests + 1,
        passthroughCalls: (this.usage.passthroughCalls ?? 0) + 1,
        tokensIn: (this.usage.tokensIn ?? 0) + (usage?.input ?? 0),
        tokensOut: (this.usage.tokensOut ?? 0) + (usage?.output ?? 0)
      });
      this.logCall({
        ts: started, agent, requested: requestedModel || '(unknown)', target: 'Anthropic', model: usage?.model ?? requestedModel,
        tokensIn: usage?.input, tokensOut: usage?.output, cacheReadTokens: usage?.cacheRead, cacheWriteTokens: usage?.cacheWrite,
        passthrough: true, cache: false, stream, latencyMs: this.now() - started, status, attempts: 1,
        ...(status >= 400 && errBody ? errorSummary(errBody) : {})
      }, noLog);
    };

    await new Promise<void>((resolve) => {
      const lib = target.protocol === 'https:' ? httpsRequest : httpRequest;
      const upReq = lib({
        protocol: target.protocol, hostname: target.hostname, port: target.port || undefined,
        method: req.method, path: target.pathname + target.search, headers
      }, (upRes) => {
        const status = upRes.statusCode ?? 502;
        const outHeaders = { ...upRes.headers };
        delete outHeaders['content-length']; // the body is relayed chunk by chunk
        delete outHeaders['transfer-encoding'];
        delete outHeaders.connection;
        res.writeHead(status, outHeaders);
        res.flushHeaders?.();
        const ctype = String(upRes.headers['content-type'] ?? '');
        const sse = ctype.includes('event-stream') ? new AnthropicStreamUsage() : null;
        const jsonChunks: Buffer[] = [];
        let jsonBytes = 0;
        const decoder = new TextDecoder();
        upRes.on('data', (chunk: Buffer) => {
          if (res.destroyed) { upReq.destroy(); return; }
          res.write(chunk);
          if (!isMessages) return;
          if (sse) sse.push(decoder.decode(chunk, { stream: true }));
          else if (jsonBytes < 4 * 1024 * 1024) { jsonChunks.push(chunk); jsonBytes += chunk.length; }
        });
        upRes.on('end', () => {
          if (!res.writableEnded) res.end();
          let usage: ReturnType<typeof anthropicUsageFromJson>;
          if (sse) usage = sse.result();
          else if (isMessages && status < 400) {
            try { usage = anthropicUsageFromJson(JSON.parse(Buffer.concat(jsonChunks).toString('utf8'))); } catch { usage = undefined; }
          }
          finish(status, usage, status >= 400 ? Buffer.concat(jsonChunks).toString('utf8') : undefined);
          resolve();
        });
        upRes.on('error', () => { if (!res.writableEnded) res.end(); finish(499, undefined); resolve(); });
      });
      // The agent leaving (a cancelled turn) cancels the call to Anthropic too.
      res.once('close', () => { if (!res.writableEnded) upReq.destroy(); });
      upReq.on('error', (e) => {
        if (!res.headersSent) {
          res.writeHead(502, { 'content-type': 'application/json' }).end(JSON.stringify({
            type: 'error', error: { type: 'api_error', message: `StudioOS Token Router could not reach Anthropic: ${e.message}` }
          }));
          finish(502, undefined);
        } else {
          if (!res.writableEnded) res.end();
          finish(499, undefined);
        }
        resolve();
      });
      upReq.end(body);
    });
  }

  /** One try at one target with one key. Resolves once headers arrive. */
  private async attempt(target: GatewayTarget, key: string | undefined, payload: string, clientGone: AbortSignal): Promise<AttemptSuccess | AttemptFailure> {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (key) headers.authorization = `Bearer ${key}`;
    const controller = new AbortController();
    const onClose = (): void => controller.abort();
    clientGone.addEventListener('abort', onClose, { once: true });
    const timer = setTimeout(() => controller.abort(), this.deps.headerTimeoutMs ?? HEADER_TIMEOUT_MS);
    try {
      const response = await fetch(`${target.baseUrl.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST', headers, body: payload, signal: controller.signal
      });
      if (!response.ok) {
        let errBody = '';
        try { errBody = (await response.text()).slice(0, MAX_ERROR_BODY); } catch { /* ignore */ }
        clientGone.removeEventListener('abort', onClose);
        return {
          ok: false, status: response.status, error: `${target.label} responded ${response.status}`,
          retryAfterMs: parseRetryAfter(response.headers.get('retry-after'), this.now()),
          body: errBody, contentType: response.headers.get('content-type') ?? undefined
        };
      }
      return { ok: true, response, controller };
    } catch (e) {
      clientGone.removeEventListener('abort', onClose);
      if (clientGone.aborted) return { ok: false, error: 'client left', clientGone: true };
      const aborted = (e as Error).name === 'AbortError';
      return { ok: false, error: aborted ? `${target.label} timed out` : `${target.label}: ${(e as Error).message}` };
    } finally {
      clearTimeout(timer);
    }
  }

  private async readBody(r: AttemptSuccess): Promise<string> {
    const timer = setTimeout(() => r.controller.abort(), BODY_TIMEOUT_MS);
    try { return await r.response.text(); } finally { clearTimeout(timer); }
  }

  /** Pipe a server-sent-event stream through as it arrives, watching for a
   *  `usage` object (sent when the caller asked for one) along the way. */
  private async relayStream(r: AttemptSuccess, res: ServerResponse, headers: Record<string, string>): Promise<UpstreamUsage | undefined> {
    res.writeHead(200, headers);
    res.flushHeaders?.();
    const idleMs = this.deps.streamIdleMs ?? STREAM_IDLE_MS;
    let idle = setTimeout(() => r.controller.abort(), idleMs);
    const decoder = new TextDecoder();
    let tail = '';
    let usage: UpstreamUsage | undefined;
    try {
      const reader = r.response.body?.getReader();
      if (reader) {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (res.destroyed) { r.controller.abort(); break; } // the client left: stop paying for tokens
          clearTimeout(idle);
          idle = setTimeout(() => r.controller.abort(), idleMs);
          if (!res.writableEnded) res.write(value);
          tail += decoder.decode(value, { stream: true });
          const lines = tail.split('\n');
          tail = lines.pop() ?? '';
          for (const line of lines) {
            if (!line.startsWith('data:') || !line.includes('"usage"')) continue;
            try {
              const u = (JSON.parse(line.slice(5).trim()) as { usage?: UpstreamUsage }).usage;
              if (u && typeof u === 'object') usage = u;
            } catch { /* not JSON — ignore */ }
          }
          if (tail.length > 1_000_000) tail = '';
        }
      }
    } catch { /* upstream cut or client left — end what we have */ }
    finally {
      clearTimeout(idle);
      if (!res.writableEnded) res.end();
    }
    return usage;
  }
}
