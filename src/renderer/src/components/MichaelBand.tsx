import { useEffect, useState } from 'react';
import { parseTasks, openQuestion, waitsOnHuman, type HiveTask } from './TasksKanban';
import { PixelButton } from './PixelButton';
import { usePendingHires } from '@/store/hireQueue';
import { usePendingTasks } from '@/store/taskQueue';
import { planQueue, usePendingPlans } from '@/store/planQueue';
import { useNeedsYou } from '@/store/needsYou';

interface GodOutput { url?: string; title?: string; summary: string; at?: string }

/** What Michael needs you to see without opening a tab: the questions waiting on
 *  you, and his latest finished output (with its link, opened in your browser). */
export function MichaelBand({ onOpenQuestions }: { onOpenQuestions: () => void }) {
  const [asks, setAsks] = useState<HiveTask[]>([]);
  const [out, setOut] = useState<GodOutput | null>(null);
  const hires = usePendingHires();
  const taskAsks = usePendingTasks();
  const plans = usePendingPlans();
  const agentWaits = useNeedsYou();

  useEffect(() => {
    let alive = true;
    const read = async (): Promise<void> => {
      try {
        const tasks = parseTasks(await window.cth.hiveTasks());
        if (alive) setAsks(tasks.filter(waitsOnHuman));
      } catch { /* keep last */ }
      try {
        const o = await window.cth.godOutputGet();
        if (alive) setOut((cur) => (JSON.stringify(cur) === JSON.stringify(o) ? cur : o));
      } catch { /* keep last */ }
    };
    void read();
    const t = setInterval(read, 2000);
    return () => { alive = false; clearInterval(t); };
  }, []);

  const waiting = asks.length + hires.length + taskAsks.length + plans.length + agentWaits.length;
  if (waiting === 0 && !out) return null;
  const first = asks[0] ? openQuestion(asks[0]) : undefined;
  const box = { padding: '6px 8px', borderBottom: '1px solid var(--cth-ink-300)', fontSize: 12, lineHeight: '16px', color: 'var(--cth-ink-900)' } as const;

  return (
    <div data-michael-band style={{ flexShrink: 0 }}>
      {waiting > 0 && (
        <div role="status" style={{ ...box, background: 'var(--cth-lemon-light, #fdf3cf)', display: 'flex', gap: 8, alignItems: 'center' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <strong>{waiting === 1 ? 'Michael needs you' : `${waiting} things need you`}</strong>
            {!plans[0] && agentWaits[0] && <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--cth-ink-700)' }}>{agentWaits[0].kind === 'permission' ? `${agentWaits[0].name} needs your permission` : `${agentWaits[0].name} is asking you a question`}</div>}
            {plans[0] && <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--cth-ink-700)' }}>Plan to review: {plans[0].title}</div>}
            {!plans[0] && !agentWaits[0] && !first && !hires[0] && taskAsks[0] && <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--cth-ink-700)' }}>Task for {taskAsks[0].toName}: {taskAsks[0].subject}</div>}
            {!plans[0] && !agentWaits[0] && !first && hires[0] && <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--cth-ink-700)' }}>Hire request: {hires[0].roleName}</div>}
            {!plans[0] && !agentWaits[0] && first && <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--cth-ink-700)' }}>{first.q.replace(/[*`#]/g, '')}</div>}
          </div>
          <PixelButton variant="primary" size="sm" onClick={() => (plans[0] ? planQueue.show(plans[0].id) : onOpenQuestions())}>{plans[0] ? 'Review plan' : 'Answer'}</PixelButton>
        </div>
      )}
      {out && (
        <div style={{ ...box, background: 'var(--cth-mint-light, #e3f6ea)' }}>
          <strong>Latest output{out.title ? `: ${out.title}` : ''}</strong>
          {out.summary && <div style={{ color: 'var(--cth-ink-700)' }}>{out.summary.length > 240 ? `${out.summary.slice(0, 240)}…` : out.summary}</div>}
          {out.url && (
            <a
              href={out.url}
              onClick={(e) => { e.preventDefault(); void window.cth.openExternal(out.url!); }}
              style={{ color: 'var(--cth-ink-900)', textDecoration: 'underline', cursor: 'pointer', overflowWrap: 'anywhere' }}
            >{out.url}</a>
          )}
        </div>
      )}
    </div>
  );
}
