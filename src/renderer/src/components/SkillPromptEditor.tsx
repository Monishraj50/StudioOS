/**
 * The "show the prompt, let the user modify it" surface, shared by two
 * callers: a hired professional's skill (AddAgentModal, backed by
 * professionalPacks read/writeSkillContent) and an Engineering Core skill
 * (also AddAgentModal, backed by skills.ts read/writeBundledSkillContent).
 * Which backend to call is the only thing that differs, so it is passed in
 * as a pair of functions rather than forking the component in two.
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PixelButton } from './PixelButton';

export function SkillPromptEditor({
  title,
  onClose,
  read,
  write
}: {
  title: string;
  onClose: () => void;
  read: () => Promise<{ ok: boolean; content?: string; error?: string }>;
  write: (content: string) => Promise<{ ok: boolean; error?: string }>;
}) {
  const { t } = useTranslation();
  const [content, setContent] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);

  useEffect(() => {
    setContent(null);
    setError(undefined);
    read().then((r) => {
      if (r.ok) setContent(r.content ?? '');
      else setError(r.error ?? t('professionals.readFailed'));
    }).catch(() => setError(t('professionals.readFailed')));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title]);

  const save = async () => {
    if (content === null) return;
    setSaving(true);
    setError(undefined);
    try {
      const r = await write(content);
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
          <div style={{ flex: 1, fontFamily: 'var(--cth-font-display)', fontSize: 12 }}>{title}</div>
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

/** A chip row that reveals more names a page at a time ("+N more") instead of
 *  a single long wrap or a true paged control — the design asked for. */
export function ExpandableChipList({
  items,
  pageSize = 12,
  onPick,
  renderLabel,
  title,
  selected,
  onEdit
}: {
  items: string[];
  pageSize?: number;
  /** Plain-browse mode (Engineering Core): click opens the prompt viewer. */
  onPick: (item: string) => void;
  renderLabel?: (item: string) => string;
  title?: (item: string) => string;
  /** Multi-select mode (Add Agent's Profession/Skill rows): when given, a chip
   *  toggles membership (onPick is called with the item to toggle) instead of
   *  opening the viewer, and shows a pressed state for members of this set. */
  selected?: Set<string>;
  /** Multi-select mode only: a small "view/edit prompt" affordance per chip,
   *  kept separate from the toggle so selecting a skill and inspecting its
   *  real prompt are two different clicks, not one overloaded one. */
  onEdit?: (item: string) => void;
}) {
  const { t } = useTranslation();
  const [shown, setShown] = useState(pageSize);
  const visible = items.slice(0, shown);
  const remaining = items.length - visible.length;
  return (
    <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
      {visible.map((item) => {
        const isSel = selected?.has(item);
        return (
          <div key={item} style={{ display: 'inline-flex', alignItems: 'center', gap: 1 }}>
            <button
              onClick={() => onPick(item)}
              title={title?.(item)}
              style={{
                padding: '2px 7px 1px', background: isSel ? 'var(--cth-coral-light)' : 'var(--cth-cream-100)',
                boxShadow: isSel ? 'inset 0 0 0 1.5px var(--cth-coral)' : 'inset 0 0 0 1px var(--cth-ink-100)',
                fontFamily: 'var(--cth-font-mono)', fontSize: 11, color: 'var(--cth-ink-900)', cursor: 'pointer', border: 'none'
              }}
            >
              {renderLabel ? renderLabel(item) : item}
            </button>
            {onEdit && (
              <button
                onClick={() => onEdit(item)}
                title={t('professionals.viewPrompt')}
                style={{
                  padding: '2px 5px 1px', background: 'var(--cth-cream-100)', boxShadow: 'inset 0 0 0 1px var(--cth-ink-100)',
                  fontSize: 10, color: 'var(--cth-ink-500)', cursor: 'pointer', border: 'none'
                }}
              >
                ✎
              </button>
            )}
          </div>
        );
      })}
      {remaining > 0 && (
        <button
          onClick={() => setShown((n) => n + pageSize)}
          style={{
            padding: '2px 7px 1px', background: 'none', boxShadow: 'inset 0 0 0 1px dashed var(--cth-ink-300)',
            fontFamily: 'var(--cth-font-ui)', fontSize: 11, color: 'var(--cth-ink-500)', cursor: 'pointer', border: 'none'
          }}
        >
          + {t('professionals.showMore', { count: remaining })}
        </button>
      )}
    </div>
  );
}
