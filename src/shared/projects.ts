/**
 * Projects (PROJECTS-VIEW-PLAN.md, phase 1): the board's cards grouped into the jobs they belong to, each with its
 * status, progress, team, result and cost. Pure: no clock, no disk; main reads the hive files and passes them in.
 *
 *   - A project is the cards that share a `work` id (the thread Michael runs the job in; a fix card filed after QA
 *     shares it too). A card without one stands alone. Archived cards count, the live copy of a card wins.
 *   - A group of one card is a small job: the view folds those into one "Small jobs" row.
 *   - Cost, per turn of the ledger (ledgerTurns: running totals to per-turn costs):
 *       1. a turn by an agent while it has a card of a project open (start to done, plus a minute) goes to that
 *          project, split evenly when the agent has cards open in several;
 *       2. any other turn (Michael, a reviewer, planning) made while a project runs (its first start less 15 minutes
 *          to its last done plus 10) goes to the projects running then, split evenly;
 *       3. everything else is "between projects".
 *     So projects + between = the ledger's total. Read every figure as an estimate.
 */
import { ledgerTurns, type CostRow } from './costReport';
import { waitsOnHuman } from './humanAsk';

export interface ProjectCardIn {
  id?: unknown; title?: unknown; status?: unknown; assignee?: unknown; work?: unknown;
  startedAt?: unknown; createdAt?: unknown; doneAt?: unknown; description?: unknown; result?: unknown; humanQA?: unknown;
}
export interface ProjectOutputIn { title?: unknown; summary?: unknown; url?: unknown; at?: unknown }
export interface ProjectServerIn { url?: unknown; cwd?: unknown }
export interface ProjectPlanIn { id: string; title: string; at: string }

export type ProjectStatus = 'waiting' | 'blocked' | 'active' | 'done';

export interface ProjectCard {
  id: string; title: string; status: string; assignee: string; usd: number;
  startedAt: number | null; doneAt: number | null;
}
export interface Project {
  key: string;
  name: string;
  status: ProjectStatus;
  total: number;
  done: number;
  usd: number;
  /** First card start (ms), or null when nothing has started. */
  startedAt: number | null;
  /** Last done (ms) once every card is done, else null. */
  endedAt: number | null;
  /** Assignees, busiest first. */
  team: string[];
  /** `projects/<folder>` its cards mention, or null. */
  folder: string | null;
  url: string | null;
  summary: string | null;
  cards: ProjectCard[];
  byAgent: Array<{ agentId: string; usd: number }>;
}
export interface ProjectsReport {
  projects: Project[];
  /** The one-card jobs, newest first. */
  small: Project[];
  smallUsd: number;
  betweenUsd: number;
  totalUsd: number;
  plans: ProjectPlanIn[];
}

export const CARD_TAIL_MS = 60_000;
export const PLAN_LEAD_MS = 15 * 60_000;
export const WRAP_UP_MS = 10 * 60_000;

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const time = (v: unknown): number | null => {
  if (typeof v !== 'string' || !v) return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : null;
};
const norm = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '');

/** The common start of the titles ("Recipe Box: design note" → "Recipe Box"), else the folder the cards work in
 *  ("pomodoro-timer" → "Pomodoro Timer"), else the first title. */
export function projectName(titles: readonly string[], folder?: string | null): string {
  const heads = titles.map((t) => t.split(/\s*[:：]\s+|\s+[—–-]\s+/)[0].trim()).filter(Boolean);
  const counts = new Map<string, number>();
  for (const h of heads) counts.set(h, (counts.get(h) ?? 0) + 1);
  let best = '';
  let n = 0;
  for (const [h, c] of counts) if (c > n) { best = h; n = c; }
  if (n >= 2 && best.length >= 2) return best;
  if (folder && titles.length > 1) return folder.split(/[-_.]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
  return titles[0] ?? '';
}

interface Group {
  key: string;
  cards: ProjectCardIn[];
  /** Per card: [start, end] while it is open, or null when it never started. */
  spans: Array<[number, number] | null>;
  window: [number, number] | null;
  usd: number;
  byAgent: Map<string, number>;
  cardUsd: number[];
}

export function buildProjects(input: {
  cards: readonly ProjectCardIn[];
  archive?: readonly ProjectCardIn[];
  rows: readonly CostRow[];
  outputs?: readonly ProjectOutputIn[];
  servers?: readonly ProjectServerIn[];
  plans?: readonly ProjectPlanIn[];
  now: number;
}): ProjectsReport {
  const { now } = input;
  // live wins over the archive's copy of the same card
  const seen = new Set<string>();
  const all: ProjectCardIn[] = [];
  for (const c of [...input.cards, ...(input.archive ?? [])]) {
    const id = str(c?.id);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    all.push(c);
  }

  const groups = new Map<string, Group>();
  for (const c of all) {
    const key = str(c.work) || `card:${str(c.id)}`;
    let g = groups.get(key);
    if (!g) { g = { key, cards: [], spans: [], window: null, usd: 0, byAgent: new Map(), cardUsd: [] }; groups.set(key, g); }
    g.cards.push(c);
  }
  for (const g of groups.values()) {
    let lo = Infinity;
    let hi = -Infinity;
    let allDone = true;
    for (const c of g.cards) {
      const start = time(c.startedAt) ?? time(c.createdAt);
      const done = str(c.status) === 'done' ? time(c.doneAt) : null;
      if (str(c.status) !== 'done') allDone = false;
      g.spans.push(start === null ? null : [start, (done ?? now) + CARD_TAIL_MS]);
      g.cardUsd.push(0);
      if (start !== null) lo = Math.min(lo, start);
      if (done !== null) hi = Math.max(hi, done);
    }
    if (Number.isFinite(lo)) g.window = [lo - PLAN_LEAD_MS, (allDone && Number.isFinite(hi) ? hi : now) + WRAP_UP_MS];
  }

  const list = [...groups.values()];
  let betweenUsd = 0;
  let totalUsd = 0;
  const credit = (g: Group, agentId: string, usd: number): void => {
    g.usd += usd;
    g.byAgent.set(agentId, (g.byAgent.get(agentId) ?? 0) + usd);
  };
  for (const turn of ledgerTurns(input.rows)) {
    totalUsd += turn.usd;
    // 1. the agent's own open cards
    const own: Array<{ g: Group; idx: number[] }> = [];
    for (const g of list) {
      const idx: number[] = [];
      g.cards.forEach((c, i) => {
        const s = g.spans[i];
        if (s && str(c.assignee) === turn.agentId && turn.ts >= s[0] && turn.ts <= s[1]) idx.push(i);
      });
      if (idx.length) own.push({ g, idx });
    }
    if (own.length) {
      const share = turn.usd / own.length;
      for (const { g, idx } of own) {
        credit(g, turn.agentId, share);
        for (const i of idx) g.cardUsd[i] += share / idx.length;
      }
      continue;
    }
    // 2. the projects running at the time
    const running = list.filter((g) => g.window && turn.ts >= g.window[0] && turn.ts <= g.window[1]);
    if (running.length) {
      for (const g of running) credit(g, turn.agentId, turn.usd / running.length);
      continue;
    }
    // 3. between projects
    betweenUsd += turn.usd;
  }

  const outputs = (input.outputs ?? []).filter((o) => o && typeof o === 'object');
  const servers = (input.servers ?? []).filter((s) => s && typeof s === 'object');
  const projects: Project[] = list.map((g) => {
    const titles = g.cards.map((c) => str(c.title) || str(c.id));
    const statuses = g.cards.map((c) => str(c.status));
    const done = statuses.filter((s) => s === 'done').length;
    const status: ProjectStatus = g.cards.some((c) => waitsOnHuman(c)) ? 'waiting'
      : statuses.includes('blocked') ? 'blocked'
        : done === g.cards.length ? 'done' : 'active';
    const starts = g.spans.filter((s): s is [number, number] => !!s).map((s) => s[0]);
    const dones = g.cards.map((c) => time(c.doneAt)).filter((t): t is number => t !== null);
    const startedAt = starts.length ? Math.min(...starts) : null;
    const endedAt = status === 'done' && dones.length ? Math.max(...dones) : null;
    // the team, busiest first
    const load = new Map<string, number>();
    for (const c of g.cards) { const a = str(c.assignee); if (a) load.set(a, (load.get(a) ?? 0) + 1); }
    const team = [...load.entries()].sort((a, b) => b[1] - a[1]).map(([a]) => a);
    // the folder its cards name most
    const folders = new Map<string, number>();
    for (const c of g.cards) {
      for (const m of `${str(c.description)}\n${str(c.result)}`.matchAll(/projects\/([A-Za-z0-9][\w.-]*)/g)) {
        folders.set(m[1], (folders.get(m[1]) ?? 0) + 1);
      }
    }
    const folder = [...folders.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    const name = projectName(titles, folder);
    // the result: Michael's finished output by name (in or near its time), else a server running from its folder
    const key = norm(name);
    const out = key.length >= 4 ? outputs
      .filter((o) => { const t = norm(str(o.title)); return t.length >= 4 && (t.includes(key) || key.includes(t) || (!!folder && t.includes(norm(folder)))); })
      .filter((o) => { const at = time(o.at); return at === null || !g.window || (at >= g.window[0] - 6 * 3600_000 && at <= g.window[1] + 6 * 3600_000); })
      .sort((a, b) => (time(b.at) ?? 0) - (time(a.at) ?? 0))[0] : undefined;
    const server = folder ? servers.find((s) => str(s.cwd).replace(/\\/g, '/').includes(`/projects/${folder}`)) : undefined;
    const url = str(out?.url) || str(server?.url) || null;
    return {
      key: g.key, name, status, total: g.cards.length, done, usd: g.usd, startedAt, endedAt, team, folder, url,
      summary: str(out?.summary) || null,
      cards: g.cards.map((c, i) => ({
        id: str(c.id), title: str(c.title) || str(c.id), status: str(c.status), assignee: str(c.assignee),
        usd: g.cardUsd[i], startedAt: g.spans[i]?.[0] ?? null, doneAt: time(c.doneAt),
      })),
      byAgent: [...g.byAgent.entries()].map(([agentId, usd]) => ({ agentId, usd })).sort((a, b) => b.usd - a.usd),
    };
  });
  const recent = (p: Project): number => (p.status === 'done' ? p.endedAt ?? p.startedAt ?? 0 : now);
  projects.sort((a, b) => recent(b) - recent(a) || (b.startedAt ?? 0) - (a.startedAt ?? 0));
  const big = projects.filter((p) => p.total > 1);
  const small = projects.filter((p) => p.total === 1);
  return {
    projects: big,
    small,
    smallUsd: small.reduce((s, p) => s + p.usd, 0),
    betweenUsd,
    totalUsd,
    plans: [...(input.plans ?? [])],
  };
}
