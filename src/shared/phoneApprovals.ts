/**
 * Approve from your phone (Slack): what the office sends you about a plan waiting for review or an Ask Me
 * question, and what your reply in that thread means. Pure; main/phoneApprovals.ts sends and receives.
 *
 *   - A plan: "approve" (or yes, ok, go, lgtm, 👍) approves it, exactly as the review popup's Approve does. Any
 *     other reply goes back to Michael as changes, or as the answers to his questions, and he writes a revised
 *     plan. A plan that asks questions cannot be approved outright, as in the popup.
 *   - An Ask Me question: the reply is the answer. A bare option number ("2") picks that option.
 */
import { normalizeOptionsIndexed } from './askOptions';
import { openQuestion, type HumanAskLike } from './humanAsk';

export interface PhonePlan { id: string; title: string; report: string; tasks: Array<{ title: string; role?: string; agent?: string }>; hires: string[]; questions: Array<{ q: string; options?: string[] }> }

/** One open Ask Me question, with what main needs to answer exactly that entry. */
export interface PhoneAsk {
  key: string;
  taskId: string;
  title: string;
  q: string;
  ref: { q: string; askedAt?: string; nth?: number; labels: string[] };
  /** Raw option positions, in the order the labels are shown. */
  rawIndex: number[];
}

interface AskEntry extends HumanAskLike { options?: unknown; askedAt?: unknown }
interface AskCard { id?: unknown; title?: unknown; status?: unknown; humanQA?: unknown }

const MAX_REPORT = 1500;
const clip = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export const planKey = (id: string): string => `plan:${id}`;

/** Every card's open Ask Me question. */
export function openAsks(cards: readonly unknown[]): PhoneAsk[] {
  const out: PhoneAsk[] = [];
  for (const raw of cards) {
    const card = raw as AskCard | null;
    if (!card || typeof card.id !== 'string') continue;
    const open = openQuestion<AskEntry>(card);
    if (!open || typeof open.q !== 'string') continue;
    const indexed = normalizeOptionsIndexed(open.options);
    const labels = (indexed?.options ?? []).map((o) => o.label);
    let ref: PhoneAsk['ref'];
    if (typeof open.askedAt === 'string') ref = { q: open.q, askedAt: open.askedAt, labels };
    else {
      const qa = (Array.isArray(card.humanQA) ? card.humanQA : []) as AskEntry[];
      const at = qa.indexOf(open);
      ref = { q: open.q, nth: qa.slice(0, Math.max(0, at)).filter((e) => e?.q === open.q).length, labels };
    }
    out.push({
      key: `ask:${card.id}:${ref.askedAt ?? `${ref.nth ?? 0}:${open.q.slice(0, 80)}`}`,
      taskId: card.id,
      title: typeof card.title === 'string' ? card.title : card.id,
      q: open.q,
      ref,
      rawIndex: indexed?.rawIndex ?? [],
    });
  }
  return out;
}

/** The message about a plan waiting for review. */
export function planMessage(plan: PhonePlan, godName = 'Michael'): string {
  const lines = [`:clipboard: *${godName}'s plan is waiting for you: ${plan.title}*`, '', clip(plan.report.trim(), MAX_REPORT)];
  if (plan.tasks.length) {
    lines.push('', `*Tasks (${plan.tasks.length})*`);
    for (const t of plan.tasks.slice(0, 15)) lines.push(`• ${t.title}${t.agent || t.role ? ` _(${t.agent || t.role})_` : ''}`);
    if (plan.tasks.length > 15) lines.push(`• …and ${plan.tasks.length - 15} more`);
  }
  if (plan.hires.length) lines.push('', `*Hires:* ${plan.hires.join(', ')}`);
  if (plan.questions.length) {
    lines.push('', '*Questions*');
    plan.questions.forEach((q, i) => lines.push(`${i + 1}. ${q.q}${q.options?.length ? ` _(${q.options.join(' / ')})_` : ''}`));
    lines.push('', `Reply in this thread with your answers (and any changes). ${godName} will send a revised plan.`);
  } else {
    lines.push('', `Reply in this thread: *approve* to start it, or write the changes you want and ${godName} will revise it.`);
  }
  return lines.join('\n');
}

/** The message about an open Ask Me question. */
export function askMessage(ask: PhoneAsk): string {
  const lines = [`:question: *A question on "${ask.title}"* (${ask.taskId})`, '', ask.q];
  if (ask.ref.labels.length) {
    lines.push('');
    ask.ref.labels.forEach((l, i) => lines.push(`${i + 1}. ${l}`));
    lines.push('', 'Reply in this thread with an option number, or write your answer.');
  } else {
    lines.push('', 'Reply in this thread with your answer.');
  }
  return lines.join('\n');
}

const APPROVE = /^(approve|approved|yes|y|ok|okay|go|go ahead|lgtm|ship it|:\+1:|:thumbsup:|:white_check_mark:|👍|✅)$/i;

/** A plain-text reply: Slack's link and mention markup out, whitespace trimmed. */
export function replyText(text: string): string {
  return text
    .replace(/<@[A-Z0-9]+>/g, '')
    .replace(/<(https?:[^|>]+)\|([^>]+)>/g, '$2')
    .replace(/<(https?:[^>]+)>/g, '$1')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .trim();
}

export type PlanReply = { kind: 'approve' } | { kind: 'changes'; text: string } | { kind: 'empty' };
export function parsePlanReply(text: string): PlanReply {
  const t = replyText(text);
  if (!t) return { kind: 'empty' };
  if (APPROVE.test(t.replace(/[.!]+$/, '').trim())) return { kind: 'approve' };
  return { kind: 'changes', text: t };
}

export type AskReply = { kind: 'answer'; text: string; chosen?: number[] } | { kind: 'empty' };
/** The answer: a bare option number picks that option (its label is the answer, its RAW position is `chosen`). */
export function parseAskReply(text: string, ask: Pick<PhoneAsk, 'ref' | 'rawIndex'>): AskReply {
  const t = replyText(text);
  if (!t) return { kind: 'empty' };
  const m = /^#?(\d{1,2})[.)]?$/.exec(t);
  if (m) {
    const n = Number(m[1]) - 1;
    if (n >= 0 && n < ask.ref.labels.length && ask.rawIndex[n] !== undefined) return { kind: 'answer', text: ask.ref.labels[n], chosen: [ask.rawIndex[n]] };
  }
  return { kind: 'answer', text: t };
}
