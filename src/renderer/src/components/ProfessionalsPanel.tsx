/**
 * Professionals — Settings, General, below Office Backgrounds. Installing
 * picks a FOLDER containing `manifest.json` plus the real Claude Code skill
 * folders it names (each a `<name>/SKILL.md` directory) — see
 * shared/professionals.ts's header. Unlike office themes there is no single
 * "active" one: every installed professional is just available to pick in
 * the Add Agent modal's Professional row.
 *
 * Each professional's skills expand into a chip list; clicking one opens
 * its real SKILL.md text for viewing and editing ("use the skill prompt as
 * it is, but let the user modify it") — editing always creates/updates an
 * installed, user-writable copy, even for a built-in professional (see
 * professionalPacks.ts's writeSkillContent header for why).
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
  const [expanded, setExpanded] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ professionalId: string; skillName: string } | null>(null);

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
    <div key={p.id} style={card(false)}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <button
          onClick={() => setExpanded((cur) => (cur === p.id ? null : p.id))}
          style={{ flex: 1, minWidth: 0, textAlign: 'left', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}
        >
          <div style={{ fontFamily: 'var(--cth-font-ui)', fontSize: 13 }}>{expanded === p.id ? '▾' : '▸'} {p.name}</div>
          <div style={{ fontSize: 11, color: 'var(--cth-ink-500)' }}>
            {t('professionals.skillCount', { count: p.skills.length })}
          </div>
        </button>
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
      {expanded === p.id && (
        <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginTop: 8, paddingTop: 8, borderTop: '1px dashed var(--cth-ink-300)' }}>
          {p.skills.map((skillName) => (
            <button
              key={skillName}
              onClick={() => setEditing({ professionalId: p.id, skillName })}
              title={t('professionals.viewPrompt')}
              style={{
                padding: '2px 7px 1px', background: 'var(--cth-cream-100)', boxShadow: 'inset 0 0 0 1px var(--cth-ink-100)',
                fontFamily: 'var(--cth-font-mono)', fontSize: 11, color: 'var(--cth-ink-900)', cursor: 'pointer', border: 'none'
              }}
            >
              {skillName}
            </button>
          ))}
        </div>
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

      {editing && (
        <SkillPromptEditor
          professionalId={editing.professionalId}
          skillName={editing.skillName}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

/** The actual "show the prompt, let the user modify it" surface: loads a
 *  skill's real SKILL.md text, edits it in place, saves through
 *  writeProfessionalSkillContent (always an installed, writable copy —
 *  never the app's own bundled resources, even for a built-in professional). */
function SkillPromptEditor({ professionalId, skillName, onClose }: { professionalId: string; skillName: string; onClose: () => void }) {
  const { t } = useTranslation();
  const [content, setContent] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);

  useEffect(() => {
    setContent(null);
    setError(undefined);
    window.cth.readProfessionalSkillContent(professionalId, skillName).then((r) => {
      if (r.ok) setContent(r.content ?? '');
      else setError(r.error ?? t('professionals.readFailed'));
    }).catch(() => setError(t('professionals.readFailed')));
  }, [professionalId, skillName, t]);

  const save = async () => {
    if (content === null) return;
    setSaving(true);
    setError(undefined);
    try {
      const r = await window.cth.writeProfessionalSkillContent(professionalId, skillName, content);
      if (!r.ok) setError(r.error ?? t('professionals.saveFailed'));
      else { setSaved(true); setTimeout(() => setSaved(false), 1300); }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      onClick={onClose}
      style={{ position: 'fixed', inset: 0, background: 'rgba(26,19,32,.55)', zIndex: 300, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}
    >
      <div onClick={(e) => e.stopPropagation()} style={{
        width: 720, maxWidth: '92vw', maxHeight: '86vh', display: 'flex', flexDirection: 'column',
        background: 'var(--cth-paper-100)', boxShadow: 'inset 0 0 0 2px var(--cth-ink-900)', padding: 14, gap: 8
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div style={{ flex: 1, fontFamily: 'var(--cth-font-display)', fontSize: 12 }}>{professionalId} / {skillName} / SKILL.md</div>
          <PixelButton variant="ghost" size="sm" onClick={onClose}>{t('common.close')}</PixelButton>
        </div>
        {content === null && !error ? (
          <div style={{ padding: 20, textAlign: 'center', color: 'var(--cth-ink-500)' }}>{t('professionals.loading')}</div>
        ) : (
          <>
            <textarea
              value={content ?? ''}
              onChange={(e) => setContent(e.target.value)}
              disabled={content === null}
              style={{
                flex: 1, minHeight: 360, resize: 'vertical', fontFamily: 'var(--cth-font-mono)', fontSize: 12, lineHeight: '17px',
                padding: 10, background: 'var(--cth-cream-50, #fff)', boxShadow: 'inset 0 0 0 1px var(--cth-ink-300)', border: 'none', color: 'var(--cth-ink-900)'
              }}
            />
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              {error && <div style={{ flex: 1, fontSize: 12, color: 'var(--cth-coral)' }}>{error}</div>}
              <PixelButton variant="primary" size="sm" disabled={saving || content === null} onClick={() => void save()}>
                {saved ? t('professionals.saved') : saving ? t('professionals.saving') : t('professionals.save')}
              </PixelButton>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
