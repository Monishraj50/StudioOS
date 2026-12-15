/**
 * Michael's pending hire requests, shared by the approval popup, the Ask Me tab
 * and his profile band. Module level (like openQuestions) so each reads the same
 * list. `shown` is the request whose popup is up; "Later" hides it without
 * deciding, and Ask Me's Review brings it back.
 */
import { useSyncExternalStore } from 'react';
import type { HireRequest } from '@shared/hireRequest';

let pending: readonly HireRequest[] = [];
let shown: string | null = null;
const subs = new Set<() => void>();
const emit = (): void => { subs.forEach((f) => f()); };

export const hireQueue = {
  add(req: HireRequest): void {
    if (pending.some((r) => r.id === req.id)) return;
    pending = [...pending, req];
    if (shown === null) shown = req.id;
    emit();
  },
  remove(id: string): void {
    pending = pending.filter((r) => r.id !== id);
    if (shown === id) shown = pending[0]?.id ?? null;
    emit();
  },
  /** Hide the popup without deciding: the request stays in Ask Me. */
  later(): void { shown = null; emit(); },
  show(id: string): void { if (pending.some((r) => r.id === id)) { shown = id; emit(); } },
  subscribe(fn: () => void): () => void { subs.add(fn); return () => { subs.delete(fn); }; },
  pending: (): readonly HireRequest[] => pending,
  shown: (): string | null => shown
};

export function usePendingHires(): readonly HireRequest[] {
  return useSyncExternalStore(hireQueue.subscribe, hireQueue.pending, hireQueue.pending);
}
export function useShownHire(): HireRequest | undefined {
  const id = useSyncExternalStore(hireQueue.subscribe, hireQueue.shown, hireQueue.shown);
  return hireQueue.pending().find((r) => r.id === id);
}
