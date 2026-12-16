/**
 * Builds the Token Router's `AliasTable` from the existing OSS model catalog
 * (`shared/ossModels.ts`, already curated for the Add-Agent modal's quick-picks
 * — Phase 7 reuses it rather than keeping a second list) plus the user's
 * `tokenGateway` config. Pure / electron-free — no network, no fs.
 *
 * Known OpenAI-compatible base URLs for the providers `OSS_PROVIDER_PICKS`
 * already names (their slugs are `provider/model...`; the provider prefix
 * selects the base URL, the rest is the model id that provider expects).
 */
import { OSS_PROVIDER_PICKS, type OssProviderPick } from '../shared/ossModels';
import type { AliasTable, GatewayTarget } from '../shared/tokenGatewayCore';
import type { TokenGatewayConfig } from './config';

const PROVIDER_BASE_URLS: Record<string, string> = {
  groq: 'https://api.groq.com/openai/v1',
  openrouter: 'https://openrouter.ai/api/v1',
  deepseek: 'https://api.deepseek.com/v1'
};

function toTarget(pick: OssProviderPick): GatewayTarget | undefined {
  const slash = pick.slug.indexOf('/');
  if (slash < 0) return undefined;
  const providerPrefix = pick.slug.slice(0, slash);
  const baseUrl = PROVIDER_BASE_URLS[providerPrefix];
  if (!baseUrl) return undefined;
  return { id: pick.slug, label: pick.label, baseUrl, model: pick.slug.slice(slash + 1), apiKeyEnv: pick.keyEnv, tier: 'free' };
}

function ollamaTarget(cfg: TokenGatewayConfig): GatewayTarget | undefined {
  if (!cfg.ollamaModel) return undefined;
  return {
    id: `ollama/${cfg.ollamaModel}`,
    label: `Ollama · ${cfg.ollamaModel}`,
    baseUrl: cfg.ollamaBaseUrl ?? 'http://127.0.0.1:11434/v1',
    model: cfg.ollamaModel,
    tier: 'local'
  };
}

/** `auto/fast`: Groq first (its whole pitch is inference speed), then
 *  whatever else resolves, then the Ollama fallback. */
export function buildAliasTable(cfg: TokenGatewayConfig): AliasTable {
  const resolved = OSS_PROVIDER_PICKS.map(toTarget).filter((t): t is GatewayTarget => !!t);
  const ollama = ollamaTarget(cfg);
  const withOllama = (targets: GatewayTarget[]): GatewayTarget[] => (ollama ? [...targets, ollama] : targets);

  const fast = [...resolved].sort((a) => (a.label.includes('Groq') ? -1 : 1));
  const coding = [...resolved].sort((a) => (a.label.includes('Coder') ? -1 : 1));

  return {
    'auto/fast': withOllama(fast),
    'auto/cheap': withOllama(resolved),
    'auto/coding': withOllama(coding)
  };
}
