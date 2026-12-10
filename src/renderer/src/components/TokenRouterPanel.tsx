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
import type { GatewayUsage } from '@shared/tokenGatewayCore';

const POLL_MS = 3000;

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
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const refresh = useCallback(() => {
    const api = window.cth;
    if (!api?.tokenGatewayStatus) return;
    api.tokenGatewayStatus().then((s) => {
      setRunning(s.running);
      setUrl(s.url);
      setUsage(s.usage);
    }).catch(() => { /* keep last good */ });
  }, []);

  useEffect(() => {
    refresh();
    timer.current = setInterval(refresh, POLL_MS);
    return () => { if (timer.current) clearInterval(timer.current); };
  }, [refresh]);

  const toggle = async () => {
    const api = window.cth;
    if (!api?.tokenGatewayStart || !api?.tokenGatewayStop) return;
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

        {error && <div style={errorText}>{error}</div>}

        {usage && (
          <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', paddingTop: 4 }}>
            <Stat label={t('tokenRouter.requests')} value={String(usage.requests)} />
            <Stat label={t('tokenRouter.cacheHits')} value={String(usage.cacheHits)} />
            <Stat label={t('tokenRouter.freeOrLocal')} value={String(usage.freeOrLocalServed)} />
            <Stat label={t('tokenRouter.paidEscalations')} value={String(usage.paidEscalations)} />
            <Stat label={t('tokenRouter.tokensSaved')} value={String(usage.tokensSavedByCompression)} />
            <Stat label={t('tokenRouter.usdSaved')} value={`~$${usage.estimatedUsdSaved.toFixed(2)}`} />
          </div>
        )}
      </div>
    </div>
  );
}
