/** Michael's plans waiting for your review. Shared by the popup, the Ask Me tab and his profile band.
 *  "Later" hides the popup; Ask Me's Review brings it back. */
import { useSyncExternalStore } from 'react';

export interface PlanTask { title: string; role?: string; agent?: string; deps?: string[] }
export interface PlanQuestion { q: string; options?: string[] }
export interface PlanRequest { id: string; title: string; report: string; tasks: PlanTask[]; hires: string[]; questions: PlanQuestion[]; at: string }

let pending: readonly PlanRequest[] = [];
let shown: string | null = null;
const subs = new Set<() => void>();
const emit = (): void => { subs.forEach((f) => f()); };

export const planQueue = {
  add(p: PlanRequest): void {
    if (pending.some((r) => r.id === p.id)) return;
    pending = [...pending, p];
    if (shown === null) shown = p.id;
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
  pending: (): readonly PlanRequest[] => pending,
  shown: (): string | null => shown
};

export function usePendingPlans(): readonly PlanRequest[] {
  return useSyncExternalStore(planQueue.subscribe, planQueue.pending, planQueue.pending);
}
export function useShownPlan(): PlanRequest | undefined {
  const id = useSyncExternalStore(planQueue.subscribe, planQueue.shown, planQueue.shown);
  return planQueue.pending().find((r) => r.id === id);
}
