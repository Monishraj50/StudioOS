/**
 * Token Router, plan phase 7: your own providers and saved combos, inside
 * TokenRouterPanel. Everything here is opt-in: the router's built-in aliases
 * route exactly as before; these add names an agent's model choice can use
 * (`<provider>/<model>`, `combo/<name>`, auto/thrifty, auto/lkgp,
 * auto/subscription, auto/offline). Main checks every value again
 * (shared/tokenGatewayCore.ts providerProblem / comboProblem).
 */
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PixelButton } from './PixelButton';
import { settingsKit } from './settings/classicChrome';

type Tier = 'free' | 'local' | 'paid';
interface Provider { id: string; name: string; baseUrl: string; apiKeyEnv?: string; models: string[]; tier: Tier; subscription?: boolean }
interface Combo { targets: string[]; strategy: string; weights?: Record<string, number> }
interface Routing { providers: Provider[]; combos: Record<string, Combo>; targets: string[]; strategies: string[] }

const mono = { fontFamily: 'var(--cth-font-mono)', fontSize: 11 } as const;
const hint = { fontSize: 11, color: 'var(--cth-ink-500)' } as const;
const box = { ...settingsKit.input, padding: '2px 6px', fontSize: 11 };

function ProviderForm({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation();
  const [id, setId] = useState('');
  const [name, setName] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [keyName, setKeyName] = useState('');
  const [models, setModels] = useState('');
  const [tier, setTier] = useState<Tier>('paid');
  const [subscription, setSubscription] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  const save = () => {
    const p: Provider = {
      id: id.trim(), name: name.trim() || id.trim(), baseUrl: baseUrl.trim(),
      ...(keyName.trim() ? { apiKeyEnv: keyName.trim() } : {}),
      models: models.split(/[\s,]+/).filter(Boolean), tier, ...(subscription ? { subscription: true } : {})
    };
    void window.cth?.tokenGatewaySetProvider?.(p).then((r) => {
      if (r.ok) onDone(); else setError(r.error);
    });
  };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: '4px 0' }}>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        <input style={{ ...box, width: 110 }} value={id} onChange={(e) => setId(e.target.value)} placeholder={t('tokenRouter.provId', { defaultValue: 'id, e.g. together' })} />
        <input style={{ ...box, width: 130 }} value={name} onChange={(e) => setName(e.target.value)} placeholder={t('tokenRouter.provName', { defaultValue: 'name' })} />
        <input style={{ ...box, width: 240 }} value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder={t('tokenRouter.provUrl', { defaultValue: 'https://…/v1 (OpenAI-compatible)' })} />
      </div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
        <input style={{ ...box, width: 150 }} value={keyName} onChange={(e) => setKeyName(e.target.value.toUpperCase())} placeholder={t('tokenRouter.provKey', { defaultValue: 'key name, e.g. TOGETHER_KEY' })} />
        <input style={{ ...box, width: 240 }} value={models} onChange={(e) => setModels(e.target.value)} placeholder={t('tokenRouter.provModels', { defaultValue: 'models, comma separated' })} />
        <select style={{ ...box, width: 'auto' }} value={tier} onChange={(e) => setTier(e.target.value as Tier)}>
          <option value="free">{t('tokenRouter.tierFree', { defaultValue: 'free' })}</option>
          <option value="local">{t('tokenRouter.tierLocal', { defaultValue: 'local' })}</option>
          <option value="paid">{t('tokenRouter.tierPaid', { defaultValue: 'paid' })}</option>
        </select>
        <label style={{ fontSize: 11, display: 'flex', gap: 4, alignItems: 'center' }}>
          <input type="checkbox" checked={subscription} onChange={(e) => setSubscription(e.target.checked)} />
          {t('tokenRouter.provSub', { defaultValue: 'flat-rate subscription' })}
        </label>
        <PixelButton variant="secondary" size="sm" onClick={save}>{t('tokenRouter.provSave', { defaultValue: 'Save provider' })}</PixelButton>
      </div>
      <div style={hint}>
        {t('tokenRouter.provKeyHint', { defaultValue: 'Save the key itself in Settings → Keys & Secrets under the same name (or set it in the environment). The router never stores it in its own settings.' })}
      </div>
      {error && <div style={settingsKit.errorText}>{error}</div>}
    </div>
  );
}

function ComboForm({ targets, strategies, onDone }: { targets: string[]; strategies: string[]; onDone: () => void }) {
  const { t } = useTranslation();
  const [name, setName] = useState('');
  const [strategy, setStrategy] = useState('priority');
  const [picked, setPicked] = useState<string[]>([]);
  const [weights, setWeights] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | undefined>(undefined);
  const toggle = (id: string, on: boolean) => setPicked((cur) => (on ? [...cur, id] : cur.filter((x) => x !== id)));
  const save = () => {
    const w: Record<string, number> = {};
    if (strategy === 'weighted') for (const id of picked) { const n = Number(weights[id]); if (weights[id] && Number.isFinite(n)) w[id] = n; }
    const combo: Combo = { targets: picked, strategy, ...(Object.keys(w).length ? { weights: w } : {}) };
    void window.cth?.tokenGatewaySetCombo?.({ name: name.trim(), combo }).then((r) => {
      if (r.ok) onDone(); else setError(r.error);
    });
  };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: '4px 0' }}>
      <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
        <input style={{ ...box, width: 140 }} value={name} onChange={(e) => setName(e.target.value.toLowerCase())} placeholder={t('tokenRouter.comboName', { defaultValue: 'name, e.g. daily' })} />
        <select style={{ ...box, width: 'auto' }} value={strategy} onChange={(e) => setStrategy(e.target.value)}>
          {strategies.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <PixelButton variant="secondary" size="sm" onClick={save} disabled={picked.length === 0}>{t('tokenRouter.comboSave', { defaultValue: 'Save combo' })}</PixelButton>
      </div>
      <div style={hint}>
        {t('tokenRouter.comboHint', { defaultValue: 'Tick targets in the order to try them. The strategy picks who goes first; the rest stay as fallbacks.' })}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2, maxHeight: 180, overflowY: 'auto' }}>
        {targets.map((id) => {
          const n = picked.indexOf(id);
          return (
            <label key={id} style={{ ...mono, display: 'flex', gap: 6, alignItems: 'center', color: 'var(--cth-ink-900)' }}>
              <input type="checkbox" checked={n >= 0} onChange={(e) => toggle(id, e.target.checked)} />
              <span style={{ width: 16, color: 'var(--cth-ink-500)' }}>{n >= 0 ? n + 1 : ''}</span>
              <span style={{ flex: 1 }}>{id}</span>
              {strategy === 'weighted' && n >= 0 && (
                <input style={{ ...box, width: 50 }} value={weights[id] ?? ''} placeholder="1"
                  onChange={(e) => setWeights((w) => ({ ...w, [id]: e.target.value }))} />
              )}
            </label>
          );
        })}
      </div>
      {error && <div style={settingsKit.errorText}>{error}</div>}
    </div>
  );
}

export function TokenRouterRouting({ running, onChange }: { running: boolean; onChange?: () => void }) {
  const { t } = useTranslation();
  const [data, setData] = useState<Routing | null>(null);
  const [adding, setAdding] = useState<'provider' | 'combo' | null>(null);
  const load = useCallback(() => {
    window.cth?.tokenGatewayRouting?.().then(setData).catch(() => { /* keep last good */ });
  }, []);
  useEffect(() => { load(); }, [load, running]);
  const changed = () => { setAdding(null); load(); onChange?.(); };
  if (!data) return null;
  const combos = Object.entries(data.combos);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, paddingTop: 6 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <span style={settingsKit.label}>{t('tokenRouter.routingTitle', { defaultValue: 'Your providers and combos' })}</span>
        <PixelButton variant={adding === 'provider' ? 'secondary' : 'ghost'} size="sm" onClick={() => setAdding(adding === 'provider' ? null : 'provider')}>
          {t('tokenRouter.addProvider', { defaultValue: 'Add provider' })}
        </PixelButton>
        {running && data.targets.length > 0 && (
          <PixelButton variant={adding === 'combo' ? 'secondary' : 'ghost'} size="sm" onClick={() => setAdding(adding === 'combo' ? null : 'combo')}>
            {t('tokenRouter.addCombo', { defaultValue: 'Add combo' })}
          </PixelButton>
        )}
      </div>
      <div style={hint}>
        {t('tokenRouter.routingHint', { defaultValue: 'Optional. Adds model names a routed agent can pick: your providers’ models, combo/<name>, auto/thrifty (cheapest first), auto/lkgp (last one that worked first), auto/subscription and auto/offline. A caller can also pin one target with the header X-StudioOS-Route.' })}
      </div>
      {adding === 'provider' && <ProviderForm onDone={changed} />}
      {adding === 'combo' && <ComboForm targets={data.targets} strategies={data.strategies} onDone={changed} />}
      {data.providers.map((p) => (
        <div key={p.id} style={{ ...mono, display: 'flex', gap: 8, alignItems: 'center', color: 'var(--cth-ink-900)' }}>
          <span>{p.id}</span>
          <span style={{ color: 'var(--cth-ink-500)' }}>{p.baseUrl} · {p.tier}{p.subscription ? ' · subscription' : ''} · {p.models.length} models{p.apiKeyEnv ? ` · ${p.apiKeyEnv}` : ''}</span>
          <PixelButton variant="ghost" size="sm" onClick={() => void window.cth?.tokenGatewayRemoveProvider?.(p.id).then(changed)}>
            {t('tokenRouter.remove', { defaultValue: 'Remove' })}
          </PixelButton>
        </div>
      ))}
      {combos.map(([name, c]) => (
        <div key={name} style={{ ...mono, display: 'flex', gap: 8, alignItems: 'center', color: 'var(--cth-ink-900)' }}>
          <span>combo/{name}</span>
          <span style={{ color: 'var(--cth-ink-500)' }}>{c.strategy} · {c.targets.join(' → ')}</span>
          <PixelButton variant="ghost" size="sm" onClick={() => void window.cth?.tokenGatewayRemoveCombo?.(name).then(changed)}>
            {t('tokenRouter.remove', { defaultValue: 'Remove' })}
          </PixelButton>
        </div>
      ))}
    </div>
  );
}
