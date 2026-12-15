/** Michael's task assignments waiting for your approval (Settings → task approvals = ask). Shared by the
 *  popup, the Ask Me tab and his profile band. "Later" hides the popup; Ask Me's Review brings it back. */
import { useSyncExternalStore } from 'react';

export interface TaskApproval { id: string; to: string; toName: string; act: string; subject: string; body: string; from: string }

let pending: readonly TaskApproval[] = [];
let shown: string | null = null;
const subs = new Set<() => void>();
const emit = (): void => { subs.forEach((f) => f()); };

export const taskQueue = {
  add(t: TaskApproval): void {
    if (pending.some((r) => r.id === t.id)) return;
    pending = [...pending, t];
    if (shown === null) shown = t.id;
    emit();
  },
  remove(id: string): void {
    pending = pending.filter((r) => r.id !== id);
    if (shown === id) shown = pending[0]?.id ?? null;
    emit();
  },
  later(): void { shown = null; emit(); },
  show(id: string): void { if (pending.some((r) => r.id === id)) { shown = id; emit(); } },
  subscribe(fn: () => void): () => void { subs.add(fn); return () => { subs.delete(fn); }; },
  pending: (): readonly TaskApproval[] => pending,
  shown: (): string | null => shown
};

export function usePendingTasks(): readonly TaskApproval[] {
  return useSyncExternalStore(taskQueue.subscribe, taskQueue.pending, taskQueue.pending);
}
export function useShownTask(): TaskApproval | undefined {
  const id = useSyncExternalStore(taskQueue.subscribe, taskQueue.shown, taskQueue.shown);
  return taskQueue.pending().find((r) => r.id === id);
}
