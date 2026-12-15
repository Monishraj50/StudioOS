import { useEffect, useRef, useState } from 'react';
import { taskQueue, usePendingTasks, useShownTask, type TaskApproval } from '@/store/taskQueue';
import { PixelPanel } from './PixelPanel';
import { PixelButton } from './PixelButton';

/** "Michael wants to give <agent> a task": shown only while Settings has task approvals on "ask me first".
 *  In auto mode the app never holds a task, so nothing arrives here. */
export function TaskApprovalHost({ godName = 'Michael' }: { godName?: string }) {
  const queue = usePendingTasks();
  const t = useShownTask();
  const [busy, setBusy] = useState(false);
  const seen = useRef(new Set<string>());

  useEffect(() => {
    const intake = (r: TaskApproval): void => { if (!seen.current.has(r.id)) { seen.current.add(r.id); taskQueue.add(r); } };
    void window.cth.taskApprovalList().then((l) => (l as TaskApproval[]).forEach(intake));
    return window.cth.onTaskApprovalPending((r) => intake(r as TaskApproval));
  }, []);

  if (!t) return null;
  const decide = async (approved: boolean): Promise<void> => {
    setBusy(true);
    try { await window.cth.taskApprovalResolve(t.id, approved); } finally { taskQueue.remove(t.id); setBusy(false); }
  };

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(26,19,32,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 600 }}>
      <div style={{ width: 520, maxWidth: '92vw' }} role="dialog" aria-label={`${godName} wants to assign a task`}>
        <PixelPanel variant="dialog" title={`${godName} wants to give ${t.toName} a task`} style={{ padding: 16 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 13, color: 'var(--cth-ink-900)' }}>
            <div><strong>{t.subject}</strong></div>
            <div style={{ color: 'var(--cth-ink-700)', whiteSpace: 'pre-wrap', maxHeight: 220, overflowY: 'auto' }}>{t.body.length > 900 ? `${t.body.slice(0, 900)}…` : t.body}</div>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <PixelButton variant="secondary" size="sm" disabled={busy} onClick={() => taskQueue.later()}>Later</PixelButton>
              <PixelButton variant="secondary" size="sm" disabled={busy} onClick={() => void decide(false)}>Decline</PixelButton>
              <PixelButton variant="primary" size="sm" disabled={busy} onClick={() => void decide(true)}>Approve</PixelButton>
            </div>
            {queue.length > 1 && <div style={{ fontSize: 12, color: 'var(--cth-ink-500)' }}>{queue.length - 1} more waiting (also in Ask Me)</div>}
          </div>
        </PixelPanel>
      </div>
    </div>
  );
}
