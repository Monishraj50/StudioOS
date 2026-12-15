/** Michael's plan for the human to review (hive/plan-requests/<id>.json). Parsed leniently, written by an
 *  agent: every field is trimmed and capped, and a plan needs at least a title and a report. */
export interface PlanTask { title: string; role?: string; agent?: string; deps?: string[] }
export interface PlanQuestion { q: string; options?: string[] }
export interface PlanRequest { id: string; title: string; report: string; tasks: PlanTask[]; hires: string[]; questions: PlanQuestion[]; at: string }

const str = (v: unknown, max: number): string => (typeof v === 'string' ? v.slice(0, max) : '');
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {});

export function parsePlanRequest(raw: unknown, id: string, at: string): PlanRequest | null {
  const o = obj(raw);
  const title = str(o.title, 200).trim();
  const report = str(o.report ?? o.summary, 20000).trim();
  if (!id || !title || !report) return null;
  const tasks: PlanTask[] = (Array.isArray(o.tasks) ? o.tasks : []).slice(0, 60).flatMap((t) => {
    const r = typeof t === 'string' ? { title: t } : obj(t);
    const tt = str(r.title, 200).trim();
    if (!tt) return [];
    const deps = Array.isArray(r.deps) ? r.deps.map((d) => str(d, 200).trim()).filter(Boolean).slice(0, 10) : [];
    return [{ title: tt, role: str(r.role, 80).trim() || undefined, agent: str(r.agent ?? r.assignee, 80).trim() || undefined, deps: deps.length ? deps : undefined }];
  });
  const hires = (Array.isArray(o.hires) ? o.hires : [])
    .map((h) => str(typeof h === 'string' ? h : obj(h).role ?? obj(h).name, 80).trim()).filter(Boolean).slice(0, 20);
  const questions: PlanQuestion[] = (Array.isArray(o.questions) ? o.questions : []).slice(0, 12).flatMap((q) => {
    const r = typeof q === 'string' ? { q } : obj(q);
    const qq = str(r.q ?? r.question, 700).trim();
    if (!qq) return [];
    const options = Array.isArray(r.options)
      ? r.options.map((x) => str(typeof x === 'string' ? x : obj(x).label, 160).trim()).filter(Boolean).slice(0, 8)
      : [];
    return [{ q: qq, options: options.length ? options : undefined }];
  });
  return { id, title, report, tasks, hires, questions, at };
}
