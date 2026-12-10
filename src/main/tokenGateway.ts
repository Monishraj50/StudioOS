/**
 * TokenGateway — the real `node:http` server behind the Token Router (Phase 7).
 *
 * Loopback-only (127.0.0.1), same shape as `IntegrationBroker`: `start`/`stop`/
 * `running`/`url`. Exposes one route, `POST /v1/chat/completions`, OpenAI-
 * compatible, so any engine that can be told a custom base URL (opencode,
 * crush, pi — see `hasOssQuickPicks` in shared/ossModels.ts) can point at it.
 *
 * Request flow: resolve the requested model/alias to an ordered target list →
 * compress the messages → check the exact-match cache → walk the targets,
 * fetching each in turn, until one answers 2xx → cache + record usage + return.
 * A target that 4xx/5xx/times-out is skipped, not fatal — that is the whole
 * point of the fallback cascade.
 *
 * Usage stats are in-memory only (reset on app restart) — this is a live
 * dashboard of the current session, not a billing ledger, so there is nothing
 * worth the extra persistence/migration surface for v1.
 */
import { createServer, type Server, type IncomingMessage, type ServerResponse } from 'node:http';
import {
  compressMessages, cacheKeyFor, resolveTargets, estimateTokens, recordRequest, recordFailedRequest,
  ResponseCache, EMPTY_USAGE,
  type AliasTable, type ChatMessage, type GatewayTarget, type GatewayUsage, type ServedBy
} from '../shared/tokenGatewayCore';

const MAX_BODY_BYTES = 2 * 1024 * 1024;
const CACHE_TTL_MS = 10 * 60_000;
const UPSTREAM_TIMEOUT_MS = 30_000;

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

function tierOf(target: GatewayTarget): ServedBy {
  return target.tier;
}

/** One target attempt. Returns the upstream's parsed JSON on 2xx, or throws
 *  (caller moves to the next target). A target without `apiKeyEnv` (a local
 *  Ollama tag) sends no Authorization header at all. */
async function tryTarget(target: GatewayTarget, model: string, messages: ChatMessage[]): Promise<unknown> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (target.apiKeyEnv) {
    const key = process.env[target.apiKeyEnv];
    if (!key) throw new Error(`missing ${target.apiKeyEnv}`);
    headers.authorization = `Bearer ${key}`;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    const res = await fetch(`${target.baseUrl.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ model: target.model, messages }),
      signal: controller.signal
    });
    if (!res.ok) throw new Error(`${target.label} responded ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export interface TokenGatewayDeps {
  aliases: AliasTable;
  /** Resolve a literal (non-alias) model id to a single target, e.g. for a
   *  direct pass-through call. Undefined when the caller must use an alias. */
  resolveLiteral?: (model: string) => GatewayTarget | undefined;
  /** One line per request, for a console/activity trail. Optional. */
  log?: (line: string) => void;
}

export class TokenGateway {
  private server: Server | null = null;
  private port = 0;
  private readonly cache = new ResponseCache();
  private usage: GatewayUsage = EMPTY_USAGE;
  private readonly deps: TokenGatewayDeps;

  constructor(deps: TokenGatewayDeps) {
    this.deps = deps;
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

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const remote = req.socket.remoteAddress ?? '';
    if (!isLoopback(remote)) { res.writeHead(403).end(); return; }
    if (req.method !== 'POST' || req.url !== '/v1/chat/completions') { res.writeHead(404).end(); return; }

    let body: { model?: string; messages?: ChatMessage[] };
    try {
      body = await readJsonBody(req) as typeof body;
    } catch (e) {
      res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ error: (e as Error).message }));
      return;
    }

    const requestedModel = body.model ?? '';
    const rawMessages = Array.isArray(body.messages) ? body.messages : [];
    const { messages, charsSaved } = compressMessages(rawMessages);

    const literal = this.deps.resolveLiteral?.(requestedModel);
    const targets = resolveTargets(requestedModel, this.deps.aliases, literal);
    if (targets.length === 0) {
      this.usage = recordFailedRequest(this.usage, charsSaved);
      res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ error: `no route for model "${requestedModel}"` }));
      return;
    }

    const requestTokens = estimateTokens(JSON.stringify(messages));
    const key = cacheKeyFor(targets[0].model, messages);
    const cached = this.cache.get(key);
    if (cached !== undefined) {
      this.usage = recordRequest(this.usage, 'cache', requestTokens, charsSaved);
      this.deps.log?.(`cache hit — ${targets[0].label}`);
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(cached));
      return;
    }

    let lastError: Error | null = null;
    for (const target of targets) {
      try {
        const response = await tryTarget(target, requestedModel, messages);
        this.cache.set(key, response, CACHE_TTL_MS);
        this.usage = recordRequest(this.usage, tierOf(target), requestTokens, charsSaved);
        this.deps.log?.(`served by ${target.label} (${target.tier})`);
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(response));
        return;
      } catch (e) {
        lastError = e as Error;
        this.deps.log?.(`${target.label} failed: ${lastError.message} — falling back`);
      }
    }
    this.usage = recordFailedRequest(this.usage, charsSaved);
    res.writeHead(502, { 'content-type': 'application/json' }).end(
      JSON.stringify({ error: `every target failed for "${requestedModel}"`, lastError: lastError?.message })
    );
  }
}
