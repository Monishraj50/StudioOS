/**
 * Token Router (Phase 7) — the dashboard for the local gateway, in Settings,
 * General, beside WorktreesPanel. One toggle (start/stop the loopback server),
 * the endpoint URL to paste into any engine that takes a custom OpenAI-
 * compatible base URL, and the live counters: requests served, cache hits,
 * free/local vs. paid-escalation split, tokens saved by compression, and a
 * ballpark $ saved (see shared/tokenGatewayCore.ts for exactly how — it is an
 * estimate for this dashboard, never a real invoice).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PixelButton } from './PixelButton';
import { settingsKit } from './settings/classicChrome';
import { TokenRouterRouting } from './TokenRouterRouting';
import type { GatewayUsage, TargetHealthRow, SpendSummary, ModelPrice } from '@shared/tokenGatewayCore';

const POLL_MS = 3000;
const SPEND_POLL_MS = 15000;

const usd = (n: number): string => (n === 0 ? '$0' : n < 0.01 ? `$${n.toFixed(4)}` : `$${n.toFixed(2)}`);

const HEALTH_COLOR: Record<TargetHealthRow['state'], string> = {
  up: 'var(--cth-ok, #3a8f3a)',
  cooling: 'var(--cth-warn, #c98a1a)',
  open: 'var(--cth-danger, #c0392b)'
};

function SpendTable({ title, rows }: { title: string; rows: SpendSummary['byProvider'] }) {
  const { t } = useTranslation();
  if (rows.length === 0) return null;
  const cell = { fontFamily: 'var(--cth-font-mono)', fontSize: 11, color: 'var(--cth-ink-700)', padding: '2px 8px 2px 0' } as const;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 200 }}>
      <span style={settingsKit.label}>{title}</span>
      <table style={{ borderCollapse: 'collapse' }}>
        <tbody>
          {rows.slice(0, 8).map((r) => (
            <tr key={r.key}>
              <td style={{ ...cell, color: 'var(--cth-ink-900)' }}>{r.key}</td>
              <td style={cell}>{t('tokenRouter.callsN', { defaultValue: '{{n}} calls', n: r.calls })}</td>
              <td style={cell}>{usd(r.costUsd)}{r.unpriced > 0 ? ` +${r.unpriced}?` : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PriceRow({ id, price, onSave }: { id: string; price?: ModelPrice; onSave: (id: string, p?: ModelPrice) => void }) {
  const { t } = useTranslation();
  const [inp, setInp] = useState(price ? String(price.inPerM) : '');
  const [out, setOut] = useState(price ? String(price.outPerM) : '');
  const dirty = inp !== (price ? String(price.inPerM) : '') || out !== (price ? String(price.outPerM) : '');
  const box = { ...settingsKit.input, width: 70, padding: '2px 6px', fontSize: 11 };
  const save = () => {
    const a = Number(inp); const b = Number(out);
    if (inp.trim() === '' && out.trim() === '') onSave(id);
    else if (Number.isFinite(a) && Number.isFinite(b) && a >= 0 && b >= 0) onSave(id, { inPerM: a, outPerM: b });
  };
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontFamily: 'var(--cth-font-mono)', fontSize: 11 }}>
      <span style={{ flex: 1, color: 'var(--cth-ink-900)' }}>{id}</span>
      <input style={box} value={inp} placeholder={t('tokenRouter.priceIn', { defaultValue: 'in $/M' })} onChange={(e) => setInp(e.target.value)} />
      <input style={box} value={out} placeholder={t('tokenRouter.priceOut', { defaultValue: 'out $/M' })} onChange={(e) => setOut(e.target.value)} />
      <PixelButton variant="ghost" size="sm" onClick={save} disabled={!dirty}>{t('tokenRouter.priceSave', { defaultValue: 'Save' })}</PixelButton>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  const { label: labelStyle } = settingsKit;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 96 }}>
      <span style={labelStyle}>{label}</span>
      <span style={{ fontFamily: 'var(--cth-font-mono)', fontSize: 16, color: 'var(--cth-ink-900)' }}>{value}</span>
    </div>
  );
}

export function TokenRouterPanel() {
  const { t } = useTranslation();
  const { sectionHead, card, errorText } = settingsKit;
  const [running, setRunning] = useState(false);
  const [url, setUrl] = useState<string | undefined>(undefined);
  const [usage, setUsage] = useState<GatewayUsage | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  const [copied, setCopied] = useState(false);
  const [health, setHealth] = useState<TargetHealthRow[]>([]);
  const [models, setModels] = useState<string[]>([]);
  const [spend, setSpend] = useState<{ today: SpendSummary; week: SpendSummary; prices: Record<string, ModelPrice> } | null>(null);
  const [range, setRange] = useState<'today' | 'week'>('today');
  const [showPrices, setShowPrices] = useState(false);
  type RouterAgent = Awaited<ReturnType<NonNullable<typeof window.cth.tokenGatewayAgents>>>[number];
  const [agents, setAgents] = useState<RouterAgent[]>([]);
  const [confirmStop, setConfirmStop] = useState(false);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const refresh = useCallback(() => {
    const api = window.cth;
    if (!api?.tokenGatewayStatus) return;
    api.tokenGatewayStatus().then((s) => {
      setRunning(s.running);
      setUrl(s.url);
      setUsage(s.usage);
      setHealth(s.health ?? []);
      setModels(s.models ?? []);
    }).catch(() => { /* keep last good */ });
  }, []);

  const refreshSpend = useCallback(() => {
    window.cth?.tokenGatewaySpend?.().then(setSpend).catch(() => { /* keep last good */ });
    window.cth?.tokenGatewayAgents?.().then(setAgents).catch(() => { /* keep last good */ });
  }, []);
  const setRoute = (id: string, on: boolean, model?: string) => {
    void window.cth?.tokenGatewaySetRoute?.({ id, on, model }).then(refreshSpend);
  };
  const routedRunning = agents.filter((a) => a.routed && a.running);

  useEffect(() => {
    refresh();
    refreshSpend();
    timer.current = setInterval(refresh, POLL_MS);
    const spendTimer = setInterval(refreshSpend, SPEND_POLL_MS);
    return () => { if (timer.current) clearInterval(timer.current); clearInterval(spendTimer); };
  }, [refresh, refreshSpend]);

  const savePrice = (id: string, p?: ModelPrice) => {
    void window.cth?.tokenGatewaySetPrice?.({ id, inPerM: p?.inPerM, outPerM: p?.outPerM }).then(refreshSpend);
  };
  const shown = spend ? spend[range] : null;

  const toggle = async () => {
    const api = window.cth;
    if (!api?.tokenGatewayStart || !api?.tokenGatewayStop) return;
    // Stopping cuts off routed agents that are running: ask once first.
    if (running && routedRunning.length > 0 && !confirmStop) { setConfirmStop(true); return; }
    setConfirmStop(false);
    setBusy(true);
    setError(undefined);
    try {
      const r = running ? await api.tokenGatewayStop() : await api.tokenGatewayStart();
      if (!r.ok) setError((r as { error?: string }).error ?? t('tokenRouter.startFailed'));
      refresh();
    } finally {
      setBusy(false);
    }
  };

  const copyUrl = () => {
    if (!url) return;
    void navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={sectionHead}>{t('tokenRouter.title')}</div>
      <div style={card(running)}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span style={settingsKit.statusDot(running)} />
          <span style={{ fontFamily: 'var(--cth-font-ui)', fontSize: 13, color: 'var(--cth-ink-900)' }}>
            {running ? t('tokenRouter.running') : t('tokenRouter.stopped')}
          </span>
          <PixelButton variant={running ? 'secondary' : 'primary'} size="sm" onClick={() => void toggle()} disabled={busy}>
            {running ? t('tokenRouter.stop') : t('tokenRouter.start')}
          </PixelButton>
          {running && url && (
            <PixelButton variant="ghost" size="sm" onClick={copyUrl}>
              {copied ? t('tokenRouter.copied') : t('tokenRouter.copyEndpoint')}
            </PixelButton>
          )}
        </div>

        {running && url && (
          <div style={{ fontFamily: 'var(--cth-font-mono)', fontSize: 12, color: 'var(--cth-ink-700)' }}>
            {url}/v1/chat/completions
          </div>
        )}

        <div style={{ fontSize: 12, lineHeight: '17px', color: 'var(--cth-ink-500)' }}>
          {t('tokenRouter.hint')}
        </div>

        {confirmStop && (
          <div style={{ fontSize: 12, color: 'var(--cth-ink-900)', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            {t('tokenRouter.stopWarn', {
              defaultValue: '{{names}} {{verb}} running through the router and will lose their model calls until it starts again.',
              names: routedRunning.map((a) => a.name).join(', '), verb: routedRunning.length === 1 ? 'is' : 'are'
            })}
            <PixelButton variant="secondary" size="sm" onClick={() => void toggle()}>{t('tokenRouter.stopAnyway', { defaultValue: 'Stop anyway' })}</PixelButton>
            <PixelButton variant="ghost" size="sm" onClick={() => setConfirmStop(false)}>{t('tokenRouter.keepRunning', { defaultValue: 'Keep running' })}</PixelButton>
          </div>
        )}

        {error && <div style={errorText}>{error}</div>}

        {usage && (
          <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', paddingTop: 4 }}>
            <Stat label={t('tokenRouter.requests')} value={String(usage.requests)} />
            <Stat label={t('tokenRouter.cacheHits')} value={String(usage.cacheHits)} />
            <Stat label={t('tokenRouter.freeOrLocal')} value={String(usage.freeOrLocalServed)} />
            <Stat label={t('tokenRouter.paidEscalations')} value={String(usage.paidEscalations)} />
            <Stat label={t('tokenRouter.tokensSaved')} value={String(usage.tokensSavedByCompression)} />
            <Stat label={t('tokenRouter.usdSaved')} value={`~$${usage.estimatedUsdSaved.toFixed(2)}`} />
            <Stat label={t('tokenRouter.spent', { defaultValue: 'Spent' })} value={usd(usage.spendUsd ?? 0)} />
            <Stat label={t('tokenRouter.tokensInOut', { defaultValue: 'Tokens in / out' })} value={`${usage.tokensIn ?? 0} / ${usage.tokensOut ?? 0}`} />
          </div>
        )}

        {running && health.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3, paddingTop: 4 }}>
            <span style={settingsKit.label}>{t('tokenRouter.health', { defaultValue: 'Targets' })}</span>
            {health.map((h) => (
              <div key={h.id} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--cth-ink-700)' }}
                title={h.lastError ?? ''}>
                <span style={{ width: 8, height: 8, borderRadius: 4, background: HEALTH_COLOR[h.state], flexShrink: 0 }} />
                <span style={{ color: 'var(--cth-ink-900)' }}>{h.label}</span>
                <span style={{ fontFamily: 'var(--cth-font-mono)', fontSize: 11 }}>
                  {h.state === 'up'
                    ? t('tokenRouter.stateUp', { defaultValue: 'up' })
                    : h.state === 'cooling'
                      ? t('tokenRouter.stateCooling', { defaultValue: 'rate limited' })
                      : t('tokenRouter.stateOpen', { defaultValue: 'paused after repeated failures' })}
                  {h.until ? ` · ${Math.max(0, Math.ceil((h.until - Date.now()) / 1000))}s` : ''}
                  {h.lastError && h.state !== 'up' ? ` · ${h.lastError}` : ''}
                </span>
              </div>
            ))}
          </div>
        )}

        {agents.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, paddingTop: 6 }}>
            <span style={settingsKit.label}>{t('tokenRouter.agentsTitle', { defaultValue: 'Route agents through the router' })}</span>
            <div style={{ fontSize: 11, color: 'var(--cth-ink-500)' }}>
              {t('tokenRouter.agentsHint', { defaultValue: 'Takes effect the next time the agent starts. The router starts by itself when a routed agent does. Claude Code agents are passed through to Anthropic unchanged, with their own login; the router only counts their tokens. OpenCode and Qwen agents are routed to the router\u2019s models, using your own keys, so add a Groq or OpenRouter key in Settings (or set an Ollama model) first.' })}
            </div>
            {agents.filter((a) => a.canRoute || a.routed).map((a) => (
              <div key={a.id} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: a.canRoute ? 'var(--cth-ink-900)' : 'var(--cth-ink-500)' }}
                title={a.reason ?? ''}>
                <input type="checkbox" checked={a.routed} disabled={!a.canRoute && !a.routed}
                  onChange={(e) => setRoute(a.id, e.target.checked, a.model)} />
                <span>{a.name}</span>
                <span style={{ fontFamily: 'var(--cth-font-mono)', fontSize: 11, color: 'var(--cth-ink-500)' }}>{a.provider}</span>
                {a.routed && a.provider === 'claude' && (
                  <span style={{ fontSize: 11, color: 'var(--cth-ink-500)' }}>
                    {t('tokenRouter.claudePassthrough', { defaultValue: 'passed through to Anthropic unchanged (own login, same model); Remote Control is off for it' })}
                  </span>
                )}
                {a.routed && a.provider !== 'claude' && (
                  <select value={a.model ?? ''} onChange={(e) => setRoute(a.id, true, e.target.value || undefined)}
                    style={{ ...settingsKit.input, width: 'auto', padding: '1px 4px', fontSize: 11 }}>
                    <option value="">{t('tokenRouter.modelDefault', { defaultValue: 'its own model, else auto/coding' })}</option>
                    {models.map((m) => <option key={m} value={m}>{m}</option>)}
                  </select>
                )}
                {!a.canRoute && <span style={{ fontSize: 11 }}>{a.reason}</span>}
              </div>
            ))}
            {agents.some((a) => !a.canRoute && !a.routed) && (
              <div style={{ fontSize: 11, color: 'var(--cth-ink-500)' }}
                title={[...new Set(agents.filter((a) => !a.canRoute && a.reason).map((a) => `${a.provider}: ${a.reason}`))].join('\n')}>
                {t('tokenRouter.otherAgents', {
                  defaultValue: '{{n}} other agents use engines the router can\'t serve yet ({{engines}}).',
                  n: agents.filter((a) => !a.canRoute && !a.routed).length,
                  engines: [...new Set(agents.filter((a) => !a.canRoute && !a.routed).map((a) => a.provider))].join(', ')
                })}
              </div>
            )}
          </div>
        )}

        <TokenRouterRouting running={running} onChange={refresh} />

        {spend && (spend.week.calls > 0 || models.length > 0) && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingTop: 6 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={settingsKit.label}>{t('tokenRouter.spendTitle', { defaultValue: 'Where the money goes' })}</span>
              <PixelButton variant={range === 'today' ? 'secondary' : 'ghost'} size="sm" onClick={() => setRange('today')}>
                {t('tokenRouter.today', { defaultValue: 'Today' })}
              </PixelButton>
              <PixelButton variant={range === 'week' ? 'secondary' : 'ghost'} size="sm" onClick={() => setRange('week')}>
                {t('tokenRouter.week', { defaultValue: '7 days' })}
              </PixelButton>
              {spend.week.calls > 0 && (
                <PixelButton variant="ghost" size="sm" onClick={() => void window.cth?.tokenGatewayExportCsv?.()}>
                  {t('tokenRouter.exportCsv', { defaultValue: 'Export CSV' })}
                </PixelButton>
              )}
              {models.length > 0 && (
                <PixelButton variant="ghost" size="sm" onClick={() => setShowPrices((v) => !v)}>
                  {t('tokenRouter.prices', { defaultValue: 'Prices' })}
                </PixelButton>
              )}
            </div>
            {shown && shown.calls > 0 ? (
              <>
                <div style={{ fontSize: 12, color: 'var(--cth-ink-700)' }}>
                  {t('tokenRouter.spendLine', { defaultValue: '{{calls}} calls · {{cost}}', calls: shown.calls, cost: usd(shown.costUsd) })}
                </div>
                <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap' }}>
                  <SpendTable title={t('tokenRouter.byProvider', { defaultValue: 'By provider' })} rows={shown.byProvider} />
                  <SpendTable title={t('tokenRouter.byModel', { defaultValue: 'By model' })} rows={shown.byModel} />
                  <SpendTable title={t('tokenRouter.byAgent', { defaultValue: 'By agent' })} rows={shown.byAgent} />
                </div>
              </>
            ) : (
              <div style={{ fontSize: 12, color: 'var(--cth-ink-500)' }}>
                {t('tokenRouter.noCalls', { defaultValue: 'No calls through the router in this period.' })}
              </div>
            )}
            {showPrices && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div style={{ fontSize: 11, color: 'var(--cth-ink-500)' }}>
                  {t('tokenRouter.pricesHint', { defaultValue: 'Your price per million tokens. A provider that reports its own cost (OpenRouter) is used instead. Without a price, a call shows as "?".' })}
                </div>
                {models.filter((m) => !m.startsWith('auto/') && !m.startsWith('ollama/') && !m.startsWith('combo/')).map((m) => (
                  <PriceRow key={m} id={m} price={spend.prices[m]} onSave={savePrice} />
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
