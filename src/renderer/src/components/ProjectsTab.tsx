import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useStore } from '@/store/store';
import type { Project, ProjectStatus } from '@shared/projects';

type Report = NonNullable<Awaited<ReturnType<typeof window.cth.hiveProjects>>>;
type Filter = 'active' | 'done' | 'all';

const REFRESH_MS = 15_000;

const usd = (n: number): string => (n >= 0.995 || n === 0 ? `$${n.toFixed(2)}` : `${Math.round(n * 100)}¢`);
const span = (from: number | null, to: number | null, now: number): string => {
  if (from === null) return '';
  const m = Math.max(0, Math.round(((to ?? now) - from) / 60_000));
  return m < 60 ? `${m}m` : m < 48 * 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${Math.round(m / 1440)}d`;
};
const day = (ms: number | null): string => (ms === null ? '' : new Date(ms).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }));

const STATUS_COLOR: Record<ProjectStatus, string> = {
  waiting: 'var(--cth-warn, #c27a00)',
  blocked: 'var(--cth-danger, #b3261e)',
  active: 'var(--cth-accent, #2f6fb3)',
  done: 'var(--cth-ok, #2e7d32)',
};

const box = { padding: '8px 10px', border: '1px solid var(--cth-ink-300)', background: 'var(--cth-cream-100, #fffdf6)', marginBottom: 8, fontSize: 12, lineHeight: '16px', color: 'var(--cth-ink-900)' } as const;
const head = { margin: '10px 10px 6px', fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.5, color: 'var(--cth-ink-700)' } as const;
const muted = { color: 'var(--cth-ink-500)' } as const;
const btn = { cursor: 'pointer', padding: '2px 8px', borderRadius: 6, border: '1px solid var(--cth-ink-700)', background: 'transparent', color: 'inherit', font: 'inherit', fontSize: 11 } as const;

/** Projects (phase 1, read-only): the board's cards grouped into the jobs they belong to, with each one's
 *  status, progress, team, result and an estimated cost. */
export function ProjectsTab() {
  const { t } = useTranslation();
  const openTaskDetail = useStore((s) => s.openTaskDetail);
  const [report, setReport] = useState<Report | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [filter, setFilter] = useState<Filter | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let alive = true;
    const load = (): void => {
      void window.cth.hiveProjects().then((r) => {
        if (!alive) return;
        setLoaded(true);
        setNow(Date.now());
        if (r) setReport((cur) => (JSON.stringify(cur) === JSON.stringify(r) ? cur : r));
        // open on Active, or on All when nothing is running
        if (r) setFilter((f) => f ?? ([...r.projects, ...r.small].some((p) => p.status !== 'done') || r.plans.length ? 'active' : 'all'));
      }).catch(() => { if (alive) setLoaded(true); });
    };
    load();
    const id = setInterval(load, REFRESH_MS);
    return () => { alive = false; clearInterval(id); };
  }, []);

  if (!report || !filter) {
    return <div style={{ padding: 12, ...muted, fontSize: 12 }}>{loaded ? t('projects.none', { defaultValue: 'No hive yet: projects show here once Michael starts work.' }) : t('projects.loading', { defaultValue: 'Loading projects…' })}</div>;
  }
  const name = (id: string): string => report.names[id] ?? id;
  const shown = report.projects.filter((p) => filter === 'all' || (filter === 'done' ? p.status === 'done' : p.status !== 'done'));
  const statusLabel = (s: ProjectStatus): string => ({
    waiting: t('projects.status.waiting', { defaultValue: 'Waiting on you' }),
    blocked: t('projects.status.blocked', { defaultValue: 'Blocked' }),
    active: t('projects.status.active', { defaultValue: 'In progress' }),
    done: t('projects.status.done', { defaultValue: 'Done' }),
  })[s];

  const row = (p: Project) => {
    const expanded = open === p.key;
    const folderPath = p.folder ? `${report.root}/projects/${p.folder}` : null;
    return (
      <div key={p.key} style={box}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }} onClick={() => setOpen(expanded ? null : p.key)}>
          <span style={{ width: 8, height: 8, borderRadius: 4, background: STATUS_COLOR[p.status], flex: 'none' }} />
          <strong style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}</strong>
          <span style={{ ...muted, fontSize: 11 }}>{statusLabel(p.status)}</span>
          <span title={t('projects.costHint', { defaultValue: 'Estimated from the cost ledger' })}>{usd(p.usd)}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6 }}>
          <div style={{ flex: 1, height: 4, background: 'var(--cth-ink-300)', borderRadius: 2, overflow: 'hidden' }}>
            <div style={{ width: `${p.total ? (100 * p.done) / p.total : 0}%`, height: '100%', background: STATUS_COLOR[p.status] }} />
          </div>
          <span style={{ ...muted, fontSize: 11 }}>{p.done}/{p.total}</span>
          {p.startedAt !== null && <span style={{ ...muted, fontSize: 11 }}>{span(p.startedAt, p.endedAt, now)}</span>}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
          <span style={{ ...muted, fontSize: 11, flex: 1 }}>{p.team.map(name).join(', ')}</span>
          {folderPath && <button type="button" style={btn} onClick={() => void window.cth.revealPath(folderPath)}>{t('projects.openFolder', { defaultValue: 'Open folder' })}</button>}
          {p.url && <button type="button" style={btn} onClick={() => void window.cth.openExternal(p.url as string)}>{t('projects.openLink', { defaultValue: 'Open link' })}</button>}
        </div>
        {expanded && (
          <div style={{ marginTop: 8, borderTop: '1px solid var(--cth-ink-300)', paddingTop: 8 }}>
            {p.summary && <div style={{ marginBottom: 8, whiteSpace: 'pre-wrap' }}>{p.summary}</div>}
            <div style={{ ...head, margin: '0 0 4px' }}>{t('projects.cards', { defaultValue: 'Cards' })}</div>
            {p.cards.map((c) => (
              <div key={c.id} style={{ display: 'flex', gap: 8, padding: '2px 0', cursor: 'pointer' }} onClick={() => openTaskDetail(c.id)} title={c.id}>
                <span style={{ ...muted, width: 64, flex: 'none' }}>{c.status}</span>
                <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.title}</span>
                <span style={muted}>{c.assignee ? name(c.assignee) : ''}</span>
                <span style={{ width: 48, textAlign: 'right' }}>{usd(c.usd)}</span>
              </div>
            ))}
            {p.byAgent.length > 0 && (
              <>
                <div style={{ ...head, margin: '8px 0 4px' }}>{t('projects.byAgent', { defaultValue: 'Cost by agent' })}</div>
                {p.byAgent.map((a) => (
                  <div key={a.agentId} style={{ display: 'flex', gap: 8, padding: '1px 0' }}>
                    <span style={{ flex: 1 }}>{name(a.agentId)}</span>
                    <span>{usd(a.usd)}</span>
                  </div>
                ))}
              </>
            )}
            <div style={{ ...muted, fontSize: 11, marginTop: 8 }}>
              {p.startedAt !== null && <>{t('projects.started', { defaultValue: 'Started' })} {day(p.startedAt)}</>}
              {p.endedAt !== null && <> · {t('projects.finished', { defaultValue: 'finished' })} {day(p.endedAt)}</>}
            </div>
          </div>
        )}
      </div>
    );
  };

  const smallOpen = open === '__small';
  return (
    <div style={{ height: '100%', overflow: 'auto', padding: '0 10px 10px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, margin: '10px 0 8px' }}>
        {(['active', 'done', 'all'] as Filter[]).map((f) => (
          <button key={f} type="button" onClick={() => setFilter(f)}
            style={{ ...btn, background: filter === f ? 'var(--cth-ink-900)' : 'transparent', color: filter === f ? 'var(--cth-cream-100, #fffdf6)' : 'inherit' }}>
            {f === 'active' ? t('projects.filter.active', { defaultValue: 'Active' }) : f === 'done' ? t('projects.filter.done', { defaultValue: 'Done' }) : t('projects.filter.all', { defaultValue: 'All' })}
          </button>
        ))}
        <span style={{ flex: 1 }} />
        <span style={{ ...muted, fontSize: 11 }}>{t('projects.total', { defaultValue: 'Total spend' })} {usd(report.totalUsd)}</span>
      </div>

      {report.plans.length > 0 && (filter !== 'done') && report.plans.map((pl) => (
        <div key={pl.id} style={{ ...box, borderStyle: 'dashed', display: 'flex', gap: 8, alignItems: 'center' }}>
          <span style={{ width: 8, height: 8, borderRadius: 4, background: STATUS_COLOR.waiting }} />
          <strong style={{ flex: 1 }}>{pl.title}</strong>
          <span style={{ ...muted, fontSize: 11 }}>{t('projects.planToReview', { defaultValue: 'Plan to review' })}</span>
        </div>
      ))}

      {shown.length === 0 && report.plans.length === 0 && (
        <div style={{ ...muted, fontSize: 12, margin: '8px 0' }}>{filter === 'active' ? t('projects.noneActive', { defaultValue: 'Nothing running right now.' }) : t('projects.noneHere', { defaultValue: 'No projects here yet.' })}</div>
      )}
      {shown.map(row)}

      {(filter !== 'active' || report.small.some((p) => p.status !== 'done')) && report.small.length > 0 && (
        <div style={box}>
          <div style={{ display: 'flex', gap: 8, cursor: 'pointer' }} onClick={() => setOpen(smallOpen ? null : '__small')}>
            <strong style={{ flex: 1 }}>{t('projects.small', { defaultValue: 'Small jobs' })}</strong>
            <span style={{ ...muted, fontSize: 11 }}>{report.small.length}</span>
            <span>{usd(report.smallUsd)}</span>
          </div>
          {smallOpen && (
            <div style={{ marginTop: 8, borderTop: '1px solid var(--cth-ink-300)', paddingTop: 6 }}>
              {report.small.filter((p) => filter === 'all' || (filter === 'done' ? p.status === 'done' : p.status !== 'done')).map((p) => {
                const c = p.cards[0];
                return (
                  <div key={p.key} style={{ display: 'flex', gap: 8, padding: '2px 0', cursor: 'pointer' }} onClick={() => c && openTaskDetail(c.id)} title={c?.id}>
                    <span style={{ width: 8, height: 8, marginTop: 4, borderRadius: 4, background: STATUS_COLOR[p.status], flex: 'none' }} />
                    <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}</span>
                    <span style={muted}>{c?.assignee ? name(c.assignee) : ''}</span>
                    <span style={{ width: 48, textAlign: 'right' }}>{usd(p.usd)}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {filter !== 'active' && (
        <div style={{ ...box, display: 'flex', gap: 8 }} title={t('projects.betweenHint', { defaultValue: 'Turns made while no project was running: chat, planning, upkeep' })}>
          <span style={{ flex: 1 }}>{t('projects.between', { defaultValue: 'Between projects' })}</span>
          <span>{usd(report.betweenUsd)}</span>
        </div>
      )}
      <div style={{ ...muted, fontSize: 11, marginTop: 4 }}>{t('projects.estimate', { defaultValue: "Costs are estimates: an agent's turns go to the card it had open, other turns are shared by the projects running at the time." })}</div>
    </div>
  );
}
