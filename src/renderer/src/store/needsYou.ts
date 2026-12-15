/** Agents waiting on the person in their own terminal: a question menu is open, or the CLI asked for a
 *  permission. Fed by the hook stream (useHive), shown in Ask Me and counted in Michael's band. An entry
 *  goes as soon as the agent moves on (the menu closed, a tool ran, the turn ended). */
import { useSyncExternalStore } from 'react';

export interface NeedsYou { agentId: string; name: string; kind: 'question' | 'permission'; text: string; at: number }

let items: readonly NeedsYou[] = [];
const subs = new Set<() => void>();
const emit = (): void => { subs.forEach((f) => f()); };

export const needsYou = {
  set(n: NeedsYou): void {
    const cur = items.find((i) => i.agentId === n.agentId);
    if (cur && cur.kind === n.kind && cur.text === n.text) return;
    items = [...items.filter((i) => i.agentId !== n.agentId), n];
    emit();
  },
  clear(agentId: string): void {
    if (!items.some((i) => i.agentId === agentId)) return;
    items = items.filter((i) => i.agentId !== agentId);
    emit();
  },
  subscribe(fn: () => void): () => void { subs.add(fn); return () => { subs.delete(fn); }; },
  list: (): readonly NeedsYou[] => items
};

export function useNeedsYou(): readonly NeedsYou[] {
  return useSyncExternalStore(needsYou.subscribe, needsYou.list, needsYou.list);
}
