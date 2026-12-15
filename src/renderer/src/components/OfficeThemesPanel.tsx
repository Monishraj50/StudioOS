/**
 * Office backgrounds (Phase 8) — Settings, General, below Token Router.
 * "Office" is always the first, unremovable option (the built-in, bundled
 * theme). Installing a package picks a FOLDER (see
 * shared/officeThemePackage.ts's header for why not a zip yet) containing a
 * `manifest.json`, a Tiled map, and its tileset images. The sitting/roaming/
 * glowing-desk behavior is unaffected by which theme is active — that logic
 * reads live agent status, not anything theme-specific (see
 * scene/office/themeRegistry.ts's `resolveActiveTheme`).
 */
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PixelButton } from './PixelButton';
import { settingsKit } from './settings/classicChrome';

const BUILTIN_ID = 'office';
/** The built-in café (scene/office/themeRegistry.ts CAFE_THEME): bundled like the office, never installed. */
const CAFE_ID = 'cafe';

export function OfficeThemesPanel() {
  const { t } = useTranslation();
  const { sectionHead, card, errorText } = settingsKit;
  const [themes, setThemes] = useState<Array<{ id: string; name: string }>>([]);
  const [selected, setSelected] = useState<string>(BUILTIN_ID);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);

  const refresh = useCallback(() => {
    window.cth.officeThemesList().then(setThemes).catch(() => setThemes([]));
    window.cth.getConfig().then((c) => setSelected(c.officeThemeId ?? BUILTIN_ID)).catch(() => { /* keep last */ });
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  const select = async (id: string) => {
    setError(undefined);
    await window.cth.officeThemesSelect(id);
    setSelected(id);
  };

  const installFromFolder = async () => {
    setError(undefined);
    const picked = await window.cth.chooseFolder();
    if (!picked.ok) { if (picked.error !== 'cancelled') setError(picked.error); return; }
    setBusy(true);
    try {
      const r = await window.cth.officeThemesInstall(picked.path);
      if (!r.ok) setError(r.error ?? t('officeThemes.installFailed'));
      else refresh();
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    setError(undefined);
    await window.cth.officeThemesDelete(id);
    if (selected === id) await select(BUILTIN_ID);
    refresh();
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={sectionHead}>{t('officeThemes.title')}</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={card(selected === BUILTIN_ID)}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ flex: 1, fontFamily: 'var(--cth-font-ui)', fontSize: 13 }}>{t('officeThemes.builtinOffice')}</span>
            {selected === BUILTIN_ID
              ? <PixelBadgeDot />
              : <PixelButton variant="secondary" size="sm" onClick={() => void select(BUILTIN_ID)}>{t('officeThemes.select')}</PixelButton>}
          </div>
        </div>

        <div style={card(selected === CAFE_ID)}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
              <span style={{ fontFamily: 'var(--cth-font-ui)', fontSize: 13 }}>{t('officeThemes.builtinCafe', { defaultValue: 'Café (built-in)' })}</span>
              <span style={{ fontSize: 11, lineHeight: '15px', color: 'var(--cth-ink-500)' }}>
                {t('officeThemes.builtinCafeHint', { defaultValue: 'A beachfront café: laptops at the bar, on the deck and in deckchairs by the sea. The OPEN sign, the lights, the laptops and the order rail follow your agents live.' })}
              </span>
            </span>
            {selected === CAFE_ID
              ? <PixelBadgeDot />
              : <PixelButton variant="secondary" size="sm" onClick={() => void select(CAFE_ID)}>{t('officeThemes.select')}</PixelButton>}
          </div>
        </div>

        {themes.filter((th) => th.id !== BUILTIN_ID && th.id !== CAFE_ID).map((th) => (
          <div key={th.id} style={card(selected === th.id)}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ flex: 1, fontFamily: 'var(--cth-font-ui)', fontSize: 13 }}>{th.name}</span>
              {selected === th.id
                ? <PixelBadgeDot />
                : <PixelButton variant="secondary" size="sm" onClick={() => void select(th.id)}>{t('officeThemes.select')}</PixelButton>}
              <PixelButton variant="ghost" size="sm" onClick={() => void remove(th.id)}>{t('officeThemes.delete')}</PixelButton>
            </div>
          </div>
        ))}

        <div>
          <PixelButton variant="secondary" size="sm" disabled={busy} onClick={() => void installFromFolder()}>
            {busy ? t('officeThemes.installing') : t('officeThemes.installFromFolder')}
          </PixelButton>
        </div>

        <div style={{ fontSize: 12, lineHeight: '17px', color: 'var(--cth-ink-500)' }}>
          {t('officeThemes.hint')}
        </div>

        {error && <div style={errorText}>{error}</div>}
      </div>
    </div>
  );
}

function PixelBadgeDot() {
  return (
    <span style={{
      padding: '2px 8px 1px', fontFamily: 'var(--cth-font-display)', fontSize: 8,
      background: 'var(--cth-mint-light)', boxShadow: 'inset 0 0 0 1px var(--cth-ink-500)', color: 'var(--cth-ink-900)'
    }}>
      ACTIVE
    </span>
  );
}
