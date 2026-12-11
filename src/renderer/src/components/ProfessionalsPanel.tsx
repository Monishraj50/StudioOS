/**
 * Professionals — Settings, General, below Office Backgrounds. Installing
 * picks a FOLDER containing `manifest.json` plus the real Claude Code skill
 * folders it names (each a `<name>/SKILL.md` directory) — see
 * shared/professionals.ts's header. Unlike office themes there is no single
 * "active" one: every installed professional is just available to pick in
 * the Add Agent modal's Professional row.
 *
 * Deliberately just a name list — a professional can carry dozens of skills
 * (an imported domain pack, not just the 6 original ones), so this panel is a
 * manager (install / remove), not a browser. Browsing the bundled 51-role
 * catalog and viewing/editing a skill's real SKILL.md prompt both happen
 * where a professional is actually chosen: the Add Agent modal's Roles row.
 */
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PixelButton } from './PixelButton';
import { settingsKit } from './settings/classicChrome';
import { BUILTIN_PROFESSIONALS, type Professional } from '@shared/professionals';

export function ProfessionalsPanel() {
  const { t } = useTranslation();
  const { sectionHead, card, errorText } = settingsKit;
  const [professionals, setProfessionals] = useState<Professional[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);

  const refresh = useCallback(() => {
    window.cth.getConfig().then((c) => setProfessionals(c.customProfessionals ?? [])).catch(() => { /* keep last */ });
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  const installFromFolder = async () => {
    setError(undefined);
    const picked = await window.cth.chooseFolder();
    if (!picked.ok) { if (picked.error !== 'cancelled') setError(picked.error); return; }
    setBusy(true);
    try {
      const r = await window.cth.installProfessionalPack(picked.path);
      if (!r.ok) setError(r.error ?? t('professionals.installFailed'));
      else refresh();
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    setError(undefined);
    await window.cth.removeCustomProfessional(id);
    refresh();
  };

  const row = (p: Professional, builtin: boolean) => (
    <div key={p.id} style={{ ...card(false), display: 'flex', alignItems: 'center', gap: 8 }}>
      <div style={{ flex: 1, minWidth: 0, fontFamily: 'var(--cth-font-ui)', fontSize: 13 }}>{p.name}</div>
      {builtin ? (
        <span style={{
          padding: '2px 8px 1px', fontFamily: 'var(--cth-font-display)', fontSize: 8,
          background: 'var(--cth-cream-200)', boxShadow: 'inset 0 0 0 1px var(--cth-ink-300)', color: 'var(--cth-ink-700)'
        }}>
          {t('professionals.builtin')}
        </span>
      ) : (
        <PixelButton variant="ghost" size="sm" onClick={() => void remove(p.id)}>{t('professionals.delete')}</PixelButton>
      )}
    </div>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={sectionHead}>{t('professionals.title')}</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {BUILTIN_PROFESSIONALS.map((p) => row(p, true))}

        {professionals.length === 0 && (
          <div style={{ fontSize: 12, lineHeight: '17px', color: 'var(--cth-ink-500)' }}>
            {t('professionals.none')}
          </div>
        )}

        {professionals.map((p) => row(p, false))}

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
