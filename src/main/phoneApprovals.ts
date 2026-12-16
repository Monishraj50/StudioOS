/**
 * Approve from your phone (Slack DM). Off until Settings names the person's Slack user id.
 *
 *   sync(items)  — each plan waiting for review and each open Ask Me question is sent to that person once, as a
 *                  direct message from the office's bot. One that was decided in the app gets "Decided in the app."
 *                  in its thread. What was sent is kept in a state file, so a restart sends nothing twice.
 *   handle(m)    — a reply in one of those threads, from that person, decides the item (shared/phoneApprovals.ts
 *                  says how a reply reads) and is answered in the thread. It returns true, and the message goes
 *                  no further: it is not a job for Michael. Any other message returns false and is routed as before.
 *
 * No `electron` import; every effect is a dependency, so tests drive it with fakes.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { parseAskReply, parsePlanReply, replyText, type PhoneAsk } from '../shared/phoneApprovals';

export type PhoneItem =
  | { kind: 'plan'; key: string; id: string; title: string; questions: number; text: string }
  | { kind: 'ask'; key: string; ask: PhoneAsk; text: string };

interface Sent {
  channel: string;
  ts: string;
  item: PhoneItem;
  /** Set once decided (here or in the app): a later reply only hears that. */
  closed?: string;
}
interface State { sent: Record<string, Sent> }

export interface PhoneDeps {
  /** The person's Slack user id, or null while the feature is off. */
  user: () => string | null;
  dm: (user: string, text: string) => Promise<{ ok: boolean; channel?: string; ts?: string; error?: string }>;
  reply: (channel: string, threadTs: string, text: string) => Promise<unknown>;
  statePath: () => string | null;
  resolvePlan: (id: string, r: { approved: boolean; answers?: string[]; changes?: string }) => { ok: boolean };
  answerAsk: (ask: PhoneAsk, text: string, chosen?: number[]) => { ok: boolean; error?: string };
  log?: (event: string, detail?: Record<string, unknown>) => void;
  godName?: () => string;
}

/** Closed records kept to answer late replies, at most. */
const KEEP_CLOSED = 200;

export class PhoneApprovals {
  private state: State = { sent: {} };
  private loadedFrom: string | null = null;
  private sending = new Set<string>();

  constructor(private readonly deps: PhoneDeps) {}

  private load(): void {
    const p = this.deps.statePath();
    if (!p || p === this.loadedFrom) return;
    this.loadedFrom = p;
    this.state = { sent: {} };
    try {
      if (existsSync(p)) {
        const s = JSON.parse(readFileSync(p, 'utf8')) as State;
        if (s && typeof s.sent === 'object' && s.sent) this.state = s;
      }
    } catch { /* a damaged file: start over */ }
  }
  private save(): void {
    const p = this.deps.statePath();
    if (!p) return;
    // keep the open ones and the newest closed ones
    const entries = Object.entries(this.state.sent);
    const closed = entries.filter(([, s]) => s.closed).sort((a, b) => (b[1].closed ?? '').localeCompare(a[1].closed ?? ''));
    for (const [k] of closed.slice(KEEP_CLOSED)) delete this.state.sent[k];
    try { writeFileSync(p, JSON.stringify(this.state, null, 2)); } catch (e) { this.deps.log?.('phone-state-unsaved', { error: String(e) }); }
  }
  private close(key: string, why: string): void {
    const s = this.state.sent[key];
    if (s && !s.closed) s.closed = `${new Date().toISOString()} ${why}`;
  }

  /** Send what is new; close (with a note in its thread) what is no longer pending. */
  async sync(items: readonly PhoneItem[]): Promise<void> {
    const user = this.deps.user();
    if (!user) return;
    this.load();
    const live = new Set(items.map((i) => i.key));
    let changed = false;
    for (const [key, s] of Object.entries(this.state.sent)) {
      if (s.closed || live.has(key)) continue;
      this.close(key, 'app');
      changed = true;
      void Promise.resolve(this.deps.reply(s.channel, s.ts, ':white_check_mark: Decided in the app.')).catch(() => undefined);
    }
    for (const item of items) {
      if (this.state.sent[item.key] || this.sending.has(item.key)) continue;
      this.sending.add(item.key);
      try {
        const r = await this.deps.dm(user, item.text);
        if (r.ok && r.channel && r.ts) {
          this.state.sent[item.key] = { channel: r.channel, ts: r.ts, item };
          changed = true;
          this.deps.log?.('phone-sent', { kind: item.kind });
        } else {
          this.deps.log?.('phone-not-sent', { kind: item.kind, error: r.error ?? 'unknown' });
        }
      } catch (e) {
        this.deps.log?.('phone-not-sent', { kind: item.kind, error: String(e) });
      } finally { this.sending.delete(item.key); }
    }
    if (changed) this.save();
  }

  /** A reply in one of the threads, from the person: decide it. True when the message was this feature's. */
  async handle(m: { channel: string; ts: string; thread_ts?: string; text: string; user?: string; place?: string }): Promise<boolean> {
    const user = this.deps.user();
    if (!user || m.place !== 'dm') return false;
    this.load();
    if (!m.thread_ts || m.thread_ts === m.ts) return this.handleLoose(m, user);
    const hit = Object.entries(this.state.sent).find(([, s]) => s.ts === m.thread_ts && s.channel === m.channel);
    if (!hit) return false;
    const [key, s] = hit;
    // Someone else in the thread (it is a DM, so only the bot and the person, but be sure): not theirs to decide.
    if (m.user !== user) return true;
    return this.decide(key, s, m.text);
  }

  /** A short reply typed in the DM itself, not in a thread ("approve", "2"), as people do on a phone. With one
   *  open item it can mean, it decides that one; with several it asks which; anything longer is left to the
   *  usual route, since it may be a new job. */
  private async handleLoose(m: { channel: string; ts: string; text: string; user?: string }, user: string): Promise<boolean> {
    if (m.user !== user) return false;
    const approve = parsePlanReply(m.text).kind === 'approve';
    const pick = /^#?\d{1,2}[.)]?$/.test(replyText(m.text));
    if (!approve && !pick) return false;
    const open = Object.entries(this.state.sent).filter(([, s]) => !s.closed && s.channel === m.channel
      && (approve ? s.item.kind === 'plan' : s.item.kind === 'ask' && s.item.ask.ref.labels.length > 0));
    if (open.length === 0) return false;
    if (open.length > 1) {
      void Promise.resolve(this.deps.reply(m.channel, m.ts, `${open.length} ${approve ? 'plans are' : 'questions are'} waiting: reply in the thread of the one you mean.`)).catch(() => undefined);
      return true;
    }
    const [key, s] = open[0];
    return this.decide(key, s, m.text);
  }

  private async decide(key: string, s: Sent, text: string): Promise<boolean> {
    const say = (text: string): void => { void Promise.resolve(this.deps.reply(s.channel, s.ts, text)).catch(() => undefined); };
    if (s.closed) { say('This one is already decided.'); return true; }
    const god = this.deps.godName?.() ?? 'Michael';
    if (s.item.kind === 'plan') {
      const p = s.item;
      const r = parsePlanReply(text);
      if (r.kind === 'empty') return true;
      if (r.kind === 'approve') {
        if (p.questions > 0) { say(`This plan asks ${p.questions === 1 ? 'a question' : `${p.questions} questions`}: reply with your answers first, and ${god} will send a revised plan to approve.`); return true; }
        const res = this.deps.resolvePlan(p.id, { approved: true });
        if (!res.ok) { this.close(key, 'gone'); this.save(); say('This plan is no longer waiting: it was decided or withdrawn.'); return true; }
        this.close(key, 'approved'); this.save();
        say(`:rocket: Approved. ${god} is filing the cards and starting the work.`);
        this.deps.log?.('phone-plan-approved');
        return true;
      }
      // No questions: the reply is the changes. Questions: it answers them (one reply for all of them).
      const res = this.deps.resolvePlan(p.id, p.questions === 0
        ? { approved: false, changes: r.text }
        : { approved: false, answers: Array.from({ length: p.questions }, (_, i) => (i === 0 ? r.text : '(answered together with Q1)')) });
      if (!res.ok) { this.close(key, 'gone'); this.save(); say('This plan is no longer waiting: it was decided or withdrawn.'); return true; }
      this.close(key, 'changes'); this.save();
      say(`:memo: Sent to ${god}. He will write a revised plan, and it will come here for you to approve.`);
      this.deps.log?.('phone-plan-changes');
      return true;
    }
    const ask = s.item.ask;
    const r = parseAskReply(text, ask);
    if (r.kind === 'empty') return true;
    const res = this.deps.answerAsk(ask, r.text, r.chosen);
    if (!res.ok) {
      if (res.error === 'gone') { this.close(key, 'gone'); this.save(); say('That question has changed or was already answered, so your reply was not recorded.'); }
      else say('Your answer could not be recorded. Try again, or answer it in the app.');
      return true;
    }
    this.close(key, 'answered'); this.save();
    say(':white_check_mark: Answered. The team has it.');
    this.deps.log?.('phone-ask-answered');
    return true;
  }
}

