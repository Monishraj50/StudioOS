/**
 * "Route through Token Router" — the per-agent switch (OMNIROUTE-ADAPTATION-PLAN.md,
 * Phase 8, "hook agents up"). Pure: decides, for one agent's start, what changes
 * so its model calls go through the local router. Nothing here touches files,
 * the network or process.env.
 *
 * How an engine is pointed at the router:
 *  - qwen rides the hive's per-agent proxy sidecar (hive-proxy.cjs), which already
 *    carries all its traffic. Only the sidecar's UPSTREAM changes, to the router,
 *    so the hive's synthesized Status/Stop/cost events keep working.
 *  - opencode gets one extra provider, `studioos`, in its injected config (same
 *    shape as the app's existing `local` provider), and its model becomes
 *    `studioos/<router id>`.
 *  - claude (Claude Code) gets ANTHROPIC_BASE_URL = …/a/<agent>/anthropic, a pure
 *    pass-through to Anthropic with its own credentials (plan phase 5a): same
 *    model, same prompt, same headers, so prompt caching is untouched. Only the
 *    usage numbers are read.
 *  - crush and pi are not switched on yet: their custom-provider formats haven't
 *    been confirmed against their docs. Codex speaks OpenAI's Responses API;
 *    Gemini, Copilot and the rest have their own APIs.
 *
 * The agent is named in the URL (`/a/<agentId>/v1`), because an environment
 * variable can't add an HTTP header to a CLI's requests.
 */

export const ROUTER_PROVIDER_ID = 'studioos';
export const DEFAULT_ROUTED_MODEL = 'auto/coding';

export type RoutingMode = 'sidecar' | 'opencode' | 'anthropic';

const MODES: Record<string, RoutingMode> = { qwen: 'sidecar', opencode: 'opencode', claude: 'anthropic' };

const REASONS: Record<string, string> = {
  codex: 'Codex uses OpenAI\'s Responses API, which the router does not serve.',
  crush: 'Not switched on yet: Crush\'s custom-provider format has not been checked.',
  pi: 'Not switched on yet: Pi\'s custom-provider format has not been checked.'
};

export type RoutingSupport = { ok: true; mode: RoutingMode } | { ok: false; reason: string };

export function routingSupport(provider: string | undefined): RoutingSupport {
  const p = provider ?? 'claude';
  const mode = MODES[p];
  if (mode) return { ok: true, mode };
  return { ok: false, reason: REASONS[p] ?? 'This engine uses its own API, which the router does not serve.' };
}

/** The router address for one agent. Must end in `/v1`: the sidecar appends the
 *  CLI's request path (`/chat/completions`) to its upstream as it is. */
export function agentRouterUrl(routerBase: string, agentId: string): string {
  return `${routerBase.replace(/\/+$/, '')}/a/${encodeURIComponent(agentId)}/v1`;
}

/** Claude Code's base URL for one agent: it appends `/v1/messages` itself. */
export function agentAnthropicUrl(routerBase: string, agentId: string): string {
  return `${routerBase.replace(/\/+$/, '')}/a/${encodeURIComponent(agentId)}/anthropic`;
}

/** Split a router path into the agent it names (if any) and the rest:
 *  `/a/jim-1/v1/chat/completions` → { agent: 'jim-1', path: '/v1/chat/completions' }. */
export function splitAgentPath(path: string): { agent?: string; path: string } {
  const m = /^\/a\/([^/]+)(\/.*)?$/.exec(path);
  if (!m) return { path };
  let agent: string | undefined;
  try { agent = decodeURIComponent(m[1]).slice(0, 120); } catch { agent = undefined; }
  return { agent, path: m[2] ?? '/' };
}

/** The model a routed agent asks the router for: the person's choice, else the
 *  agent's own model when the router serves it by that name (the OSS quick-pick
 *  slugs are exactly the router's ids), else `auto/coding`. */
export function routedModel(choice: string | undefined, current: string | undefined, routerIds: readonly string[]): string {
  if (choice && routerIds.includes(choice)) return choice;
  if (current && routerIds.includes(current)) return current;
  return routerIds.includes(DEFAULT_ROUTED_MODEL) || routerIds.length === 0 ? DEFAULT_ROUTED_MODEL : routerIds[0];
}

/** The value after `flag` in args, if any. */
export function argValue(args: readonly string[], flag: string): string | undefined {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
}

/** args with `flag value` set: replaced where it is, else appended. Called
 *  before the hive adds any positional prompt, so appending is safe. */
export function withArg(args: readonly string[], flag: string, value: string): string[] {
  const out = [...args];
  const i = out.indexOf(flag);
  if (i >= 0 && i + 1 < out.length) out[i + 1] = value;
  else if (i >= 0) out.push(value);
  else out.push(flag, value);
  return out;
}

/** OpenCode provider entry for the router, in the same shape as the app's
 *  existing `local` provider. The key is a placeholder: the router uses the
 *  keys kept in the app, never one sent by the agent. */
export function opencodeRouterProvider(url: string, routerIds: readonly string[]): Record<string, unknown> {
  const models: Record<string, { name: string }> = {};
  for (const id of routerIds) models[id] = { name: id };
  return {
    [ROUTER_PROVIDER_ID]: {
      npm: '@ai-sdk/openai-compatible',
      name: 'StudioOS Token Router',
      options: { baseURL: url, apiKey: 'studioos-token-router' },
      models
    }
  };
}

export interface RoutingPlan {
  /** New argument list (model rewritten). */
  args: string[];
  /** The model id the router will see. */
  model: string;
  /** For qwen: the sidecar's upstream. */
  proxyUpstream?: string;
  /** For opencode: provider entries to merge into its injected config. */
  opencodeProvider?: Record<string, unknown>;
  /** For claude: environment to add to the agent's start. */
  env?: Record<string, string>;
}

/** Everything that changes for one routed agent's start, or the reason it
 *  can't be routed. `modelFlag` is the engine's model flag (`--model`). */
export function planRouting(input: {
  provider: string | undefined;
  args: readonly string[];
  modelFlag?: string;
  agentId: string;
  routerBase: string;
  routerIds: readonly string[];
  choice?: string;
}): RoutingPlan | { skip: string } {
  const support = routingSupport(input.provider);
  if (!support.ok) return { skip: support.reason };
  const flag = input.modelFlag ?? '--model';
  const url = agentRouterUrl(input.routerBase, input.agentId);
  if (support.mode === 'anthropic') {
    // Nothing about the model or the arguments changes: only where calls go.
    return {
      args: [...input.args], model: argValue(input.args, flag) ?? '',
      env: { ANTHROPIC_BASE_URL: agentAnthropicUrl(input.routerBase, input.agentId) }
    };
  }
  const current = argValue(input.args, flag);
  if (support.mode === 'sidecar') {
    const model = routedModel(input.choice, current, input.routerIds);
    return { args: withArg(input.args, flag, model), model, proxyUpstream: url };
  }
  // opencode: an earlier routed start may have left `studioos/…` in a saved command.
  const own = current?.startsWith(`${ROUTER_PROVIDER_ID}/`) ? current.slice(ROUTER_PROVIDER_ID.length + 1) : current;
  const model = routedModel(input.choice, own, input.routerIds);
  return {
    args: withArg(input.args, flag, `${ROUTER_PROVIDER_ID}/${model}`),
    model,
    opencodeProvider: opencodeRouterProvider(url, input.routerIds)
  };
}

/** Settings that already send Claude Code's calls somewhere other than
 *  Anthropic's API (a gateway, a cloud platform, a proxy). Routing would
 *  override them and send credentials meant for that place to Anthropic. */
export const CLAUDE_ROUTE_CONFLICTS = [
  'ANTHROPIC_BASE_URL', 'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX', 'CLAUDE_CODE_USE_FOUNDRY',
  'HTTPS_PROXY', 'https_proxy'
] as const;

/** The first such setting found among the given environments, if any. */
export function claudeRouteConflict(...envs: (Record<string, string | undefined> | undefined)[]): string | undefined {
  for (const env of envs) {
    if (!env) continue;
    for (const k of CLAUDE_ROUTE_CONFLICTS) {
      const v = env[k];
      if (typeof v === 'string' && v.trim() !== '' && v !== '0' && v.toLowerCase() !== 'false') return k;
    }
  }
  return undefined;
}
