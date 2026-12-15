/**
 * Cost report from cost-ledger.jsonl (token plan E1 and E2). Pure: no clock, no disk.
 *
 * A ledger row's usd and token counts are RUNNING TOTALS for its agent (see main/costLifetime.ts), not one turn's
 * cost. So rows are never summed: each row's cost is how much its agent's total rose since that agent's previous
 * row, and a drop is a counter reset (app restart), where the new total is all new spend. A repeated sample adds 0.
 * The deltas are taken over the whole ledger, so the first row inside a period still knows the one before it.
 */
export interface CostRow { agent_id?: unknown; ts?: unknown; usd?: unknown; input?: unknown; output?: unknown; cache_creation?: unknown }

export interface AgentCost { agentId: string; usd: number; turns: number; workTokens: number }
export interface CostPeriod { since: number; totalUsd: number; turns: number; agents: AgentCost[] }
export interface CostReport {
  today: CostPeriod;
  week: CostPeriod;
  /** The orchestrator's share of today's spend, 0..1, or null while the day's spend is too small to mean much. */
  godShareToday: number | null;
}

/** Below this much spend in a day a share is noise (one turn is 50 cents). */
export const MIN_SPEND_FOR_SHARE_USD = 3;
/** Plan target: the orchestrator at or under a quarter of the spend. */
export const GOD_SHARE_ALERT = 0.25;

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

export function localMidnight(now: number): number {
  const d = new Date(now);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}
/** Monday 00:00 local, as shared/tokenLimits does for its week. */
export function localMonday(now: number): number {
  const d = new Date(now);
  const back = (d.getDay() + 6) % 7;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - back).getTime();
}

interface Turn { agentId: string; ts: number; usd: number; workTokens: number }

/** Running totals to per-turn costs, oldest first. Rows that add nothing (a repeated sample) are dropped. */
export function ledgerTurns(rows: readonly CostRow[]): Turn[] {
  const sorted = rows.filter((r) => typeof r.agent_id === 'string').slice().sort((a, b) => num(a.ts) - num(b.ts));
  const prev = new Map<string, { usd: number; work: number }>();
  const out: Turn[] = [];
  for (const r of sorted) {
    const agentId = r.agent_id as string;
    const usd = num(r.usd);
    const work = num(r.input) + num(r.output) + num(r.cache_creation);
    const p = prev.get(agentId);
    prev.set(agentId, { usd, work });
    const reset = !p || usd < p.usd - 1e-9;
    const dUsd = reset ? usd : usd - p.usd;
    const dWork = reset || work < p.work ? work : work - p.work;
    if (dUsd <= 1e-9) continue;
    out.push({ agentId, ts: num(r.ts), usd: dUsd, workTokens: dWork });
  }
  return out;
}

function period(turnsIn: readonly Turn[], since: number): CostPeriod {
  const by = new Map<string, AgentCost>();
  let totalUsd = 0;
  let turns = 0;
  for (const t of turnsIn) {
    if (t.ts < since) continue;
    const a = by.get(t.agentId) ?? { agentId: t.agentId, usd: 0, turns: 0, workTokens: 0 };
    a.usd += t.usd;
    a.turns += 1;
    a.workTokens += t.workTokens;
    by.set(t.agentId, a);
    totalUsd += t.usd;
    turns += 1;
  }
  return { since, totalUsd, turns, agents: [...by.values()].sort((x, y) => y.usd - x.usd) };
}

export function parseLedger(text: string): CostRow[] {
  const rows: CostRow[] = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try { rows.push(JSON.parse(line) as CostRow); } catch { /* a torn last line */ }
  }
  return rows;
}

export function costReport(rows: readonly CostRow[], now: number, godId = 'god'): CostReport {
  const turns = ledgerTurns(rows);
  const today = period(turns, localMidnight(now));
  const week = period(turns, localMonday(now));
  const god = today.agents.find((a) => a.agentId === godId)?.usd ?? 0;
  const godShareToday = today.totalUsd >= MIN_SPEND_FOR_SHARE_USD ? god / today.totalUsd : null;
  return { today, week, godShareToday };
}

/** One card's cost: its assignee's ledger rows from the card's start to its done (plus a minute for the last
 *  sample). An agent working two cards at once is counted on both, so read it as an estimate. The orchestrator's
 *  share of a card is not included: it is not split by card. */
export interface CardCost { id: string; title: string; assignee: string; usd: number; workTokens: number; doneAt: number }
export interface CostCard { id?: unknown; title?: unknown; assignee?: unknown; status?: unknown; startedAt?: unknown; createdAt?: unknown; doneAt?: unknown }

const CARD_TAIL_MS = 60_000;

export function cardCosts(rows: readonly CostRow[], cards: readonly CostCard[], since: number, limit = 8): CardCost[] {
  const out: CardCost[] = [];
  const turns = ledgerTurns(rows);
  for (const c of cards) {
    if (c.status !== 'done' || typeof c.assignee !== 'string' || typeof c.id !== 'string') continue;
    const end = typeof c.doneAt === 'string' ? Date.parse(c.doneAt) : NaN;
    const startRaw = typeof c.startedAt === 'string' ? c.startedAt : typeof c.createdAt === 'string' ? c.createdAt : '';
    const start = Date.parse(startRaw);
    if (!Number.isFinite(end) || !Number.isFinite(start) || end < since || end < start) continue;
    let usd = 0;
    let workTokens = 0;
    for (const t of turns) {
      if (t.agentId !== c.assignee || t.ts < start || t.ts > end + CARD_TAIL_MS) continue;
      usd += t.usd;
      workTokens += t.workTokens;
    }
    out.push({ id: c.id, title: typeof c.title === 'string' ? c.title : c.id, assignee: c.assignee, usd, workTokens, doneAt: end });
  }
  return out.sort((a, b) => b.doneAt - a.doneAt).slice(0, limit);
}
