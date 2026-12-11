/**
 * Professionals — Settings, General, below Office Backgrounds. Just the
 * upload step: picking a FOLDER containing `manifest.json` plus the real
 * Claude Code skill folders it names (each a `<name>/SKILL.md` directory) —
 * see shared/professionals.ts's header. Browsing what's installed (built-ins,
 * the bundled 51-role catalog, and anything uploaded here), hiring, and
 * viewing/editing a skill's real SKILL.md prompt all happen in the Add Agent
 * modal's Roles row instead — this panel is upload-only.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PixelButton } from './PixelButton';
import { settingsKit } from './settings/classicChrome';

export function ProfessionalsPanel() {
  const { t } = useTranslation();
  const { sectionHead, errorText } = settingsKit;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);

  const installFromFolder = async () => {
    setError(undefined);
    const picked = await window.cth.chooseFolder();
    if (!picked.ok) { if (picked.error !== 'cancelled') setError(picked.error); return; }
    setBusy(true);
    try {
      const r = await window.cth.installProfessionalPack(picked.path);
      if (!r.ok) setError(r.error ?? t('professionals.installFailed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={sectionHead}>{t('professionals.title')}</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div>
          <PixelButton variant="secondary" size="sm" disabled={busy} onClick={() => void installFromFolder()}>
            {busy ? t('professionals.installing') : t('professionals.installFromFolder')}
          </PixelButton>
        </div>

        <div style={{ fontSize: 12, lineHeight: '17px', color: 'var(--cth-ink-500)' }}>
          {t('professionals.hint')}
        </div>

        {error && <div style={errorText}>{error}</div>}
      </div>
    </div>
  );
}
