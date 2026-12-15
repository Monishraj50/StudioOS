/**
 * Quick fix (token plan B3, B4 and B5): a small task the person sends straight to an agent, or to a Haiku temp,
 * without waking the orchestrator. The orchestrator's turn is the costly one (it re-reads its whole context), and a
 * one-line fix does not need it.
 *
 *   - the card is made here, already `doing`, marked with QUICK_FIX_TAG so the rest of the app can tell it apart;
 *   - a message from the person names the card in `work`, and the agent reports done to "human": hive.ts closes
 *     only the card the message names (it never sweeps an agent's cards for a done sent to a person);
 *   - the orchestrator hears nothing unless something fails.
 *
 * Electron-free: main supplies the hive and the spawn queue, so this is unit-tested.
 */
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { TEMP_ID_PREFIX } from '../shared/tempAgent';

/** The first words of a quick fix card's description. */
export const QUICK_FIX_TAG = '[quick fix]';
/** A quick fix past this many work tokens has outgrown its lane: the orchestrator is told (B5). */
export const QUICK_FIX_TOKEN_LIMIT = 50_000;
/** The cheap model for the temp lane (B4). */
export const QUICK_FIX_TEMP_MODEL = 'claude-haiku-5-5';
/** The target value that means "a new Haiku temp" rather than an agent id. */
export const QUICK_FIX_TEMP = '@temp';

export interface QuickFixHive {
  enabled(): boolean;
  registry(): { agents: Record<string, { archived?: boolean; stopped?: boolean; isGod?: boolean; isAssistant?: boolean; name?: string }>; godId?: string | null };
  addTask(task: { id: string; title: string; description: string; assignee: string; status: 'doing'; dependsOn: string[]; priority: number; createdAt: string }): boolean;
  send(partial: Record<string, unknown>, from: string): unknown;
}
export interface QuickFixDeps {
  hive: QuickFixHive;
  /** hive/spawn-requests, or null without a hive. */
  spawnRequestsDir: () => string | null;
  /** The folder a temp works in when the person names none. */
  defaultCwd: () => string;
  now?: () => number;
}
export type QuickFixResult = { ok: true; cardId: string; via: 'agent' | 'temp'; agentId: string } | { ok: false; error: string };

export function isQuickFixCard(c: { description?: unknown }): boolean {
  return typeof c.description === 'string' && c.description.startsWith(QUICK_FIX_TAG);
}

const firstLine = (s: string): string => (s.split('\n')[0] ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);

/** What the agent is told. Short on purpose: it is read on every turn of a small job. */
export function quickFixBrief(text: string, cardId: string, reportTo: string): string {
  return [
    `QUICK FIX from the human (card ${cardId}). Do exactly this, nothing more:`,
    '',
    text.trim(),
    '',
    'Read only the files you need. Change only what the fix needs.',
    `When finished send ONE outbox message to "${reportTo}" with "act":"done", "work":"${cardId}" and a short summary.`,
    'If it turns out bigger than a small fix (several files, a design choice), stop and say so in that message instead.'
  ].join('\n');
}

export function quickFix(args: { text?: unknown; target?: unknown; cwd?: unknown }, deps: QuickFixDeps): QuickFixResult {
  const text = typeof args.text === 'string' ? args.text.trim() : '';
  if (!text) return { ok: false, error: 'Write the fix first.' };
  if (text.length > 4000) return { ok: false, error: 'A quick fix is short: under 4000 characters. Send bigger work to the orchestrator.' };
  if (!deps.hive.enabled()) return { ok: false, error: 'No office is open.' };
  const target = typeof args.target === 'string' ? args.target : '';
  if (!target) return { ok: false, error: 'Pick an agent, or a Haiku temp.' };
  const now = (deps.now ?? Date.now)();
  const stamp = now.toString(36);
  const cardId = `qf-${stamp}`;
  const title = firstLine(text) || 'Quick fix';
  const createdAt = new Date(now).toISOString();

  if (target === QUICK_FIX_TEMP) {
    const dir = deps.spawnRequestsDir();
    if (!dir) return { ok: false, error: 'No office is open.' };
    const workerId = `${TEMP_ID_PREFIX}${cardId}`;
    const cwd = typeof args.cwd === 'string' && args.cwd.trim() ? args.cwd.trim() : deps.defaultCwd();
    if (!cwd) return { ok: false, error: 'No project folder to work in. Add one first.' };
    // The card first, so a temp that starts quickly finds it; its done closes it (the temp is assigned the card).
    deps.hive.addTask({ id: cardId, title, description: `${QUICK_FIX_TAG} ${text}`, assignee: workerId, status: 'doing', dependsOn: [], priority: 1, createdAt });
    mkdirSync(dir, { recursive: true });
    const request = {
      id: cardId,
      origin: 'inbound', // the person's own message: runs even with temps switched off, and its done is a note
      objective: quickFixBrief(text, cardId, 'god'),
      cwd,
      name: `Quick fix ${stamp.slice(-4)}`,
      model: QUICK_FIX_TEMP_MODEL,
      isolate: false,
      taskId: cardId,
      queuedAt: createdAt
    };
    const file = join(dir, `${cardId}.json`);
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(request, null, 2), 'utf8');
    renameSync(tmp, file);
    return { ok: true, cardId, via: 'temp', agentId: workerId };
  }

  const reg = deps.hive.registry();
  const a = reg.agents[target];
  if (!a) return { ok: false, error: 'No agent has that id.' };
  if (a.archived || a.stopped) return { ok: false, error: `${a.name ?? target} is not on the floor.` };
  if (target === reg.godId || a.isGod || a.isAssistant) return { ok: false, error: 'A quick fix goes to a builder, not to the orchestrator.' };
  deps.hive.addTask({ id: cardId, title, description: `${QUICK_FIX_TAG} ${text}`, assignee: target, status: 'doing', dependsOn: [], priority: 1, createdAt });
  deps.hive.send({
    to: target, act: 'request', subject: `Quick fix: ${title}`, body: quickFixBrief(text, cardId, 'human'),
    work: cardId, requires_reply: false
  }, 'human');
  return { ok: true, cardId, via: 'agent', agentId: target };
}
