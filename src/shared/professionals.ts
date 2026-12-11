/**
 * Professionals: hireable TEMPLATES, distinct from departments (which only
 * group/color the roster — see shared/departments.ts). A professional bundles
 * a role (description + standing goal), a suggested department, and a set of
 * real Claude Code skills (folders under `.claude/skills`, the same format
 * `main/skills.ts` already reads) that get copied into an agent's skills
 * directory the moment that professional is hired.
 *
 * Deliberately local/bundled only (no network, no external skills.sh/
 * `npx skills` dependency): a professional's skills ship INSIDE its package
 * folder, installed the same way as an office theme (Phase 8) or a
 * department pack — a folder with manifest.json, read and validated by
 * main/professionalPacks.ts, never run or executed during install.
 */

export interface Professional {
  id: string;
  name: string;
  /** A department id (built-in or custom) this professional is normally
   *  filed under — optional, since a pack may predate any given department. */
  department?: string;
  description: string;
  goal: string;
  /** Skill folder names this professional brings — each one is copied from
   *  the installed pack into the hired agent's `.claude/skills/<name>/`. */
  skills: string[];
  /** Free-text hints for matching a task to this professional (the
   *  orchestrator reads these, not a search index — see hive.ts's
   *  injectedPrompt). Optional; falls back to description + skills. */
  keywords?: string[];
}

/** Same shape as VALID_DEPARTMENT_ID / VALID_THEME_ID — a professional's id
 *  becomes a package folder name on disk, so it is checked before it ever
 *  touches a path. */
export const VALID_PROFESSIONAL_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** Ship with the app (resources/professionals/<id>/<skill>/SKILL.md, bundled
 *  the same way resources/skills/ already is — see main/index.ts's
 *  skillsResourceDir). Original content, written for this app: a starter
 *  roster covering the same roles as Phase 4's named team (Mara/Devin/Kai/
 *  Nina/Theo/Iris), now with real attached skills instead of just a role
 *  description. Not copied from any third-party skill repo — those are
 *  other people's licensed content; this only reuses their CATEGORY ideas
 *  (testing, API design, CI hygiene, docs, research), written fresh. */
export const BUILTIN_PROFESSIONALS: readonly Professional[] = [
  {
    id: 'frontend-engineer', name: 'Frontend Engineer', department: 'engineering',
    description: 'builds and maintains the renderer UI',
    goal: 'Build and refine renderer components: layout, state wiring, accessibility, and visual polish. Keep changes scoped and typecheck clean before handing off.',
    skills: ['react-component-patterns'],
    keywords: ['react', 'ui', 'frontend', 'component', 'renderer', 'accessibility', 'css']
  },
  {
    id: 'backend-engineer', name: 'Backend Engineer', department: 'engineering',
    description: 'owns the main process and its IPC surface',
    goal: 'Implement and harden main-process logic: IPC, file/git operations, process lifecycle. Favor correctness and clear error paths over speed.',
    skills: ['api-design-patterns'],
    keywords: ['backend', 'ipc', 'api', 'main process', 'node', 'validation', 'error handling']
  },
  {
    id: 'qa-engineer', name: 'QA Engineer', department: 'qa',
    description: 'writes and triages end-to-end tests',
    goal: 'Write and run tests for new and changed behavior, hunt edge cases, and report reproducible bugs with a root cause before anyone else fixes them.',
    skills: ['playwright-e2e-testing'],
    keywords: ['testing', 'qa', 'e2e', 'playwright', 'flaky', 'regression']
  },
  {
    id: 'docs-release-writer', name: 'Docs & Release Writer', department: 'docs-release',
    description: 'writes changelogs, release notes, and docs',
    goal: 'Keep README/CHANGELOG and in-app copy in sync with shipped behavior. Write for a newcomer, prefer concrete examples over prose.',
    skills: ['release-notes-and-docs'],
    keywords: ['docs', 'changelog', 'release notes', 'documentation', 'writing']
  },
  {
    id: 'devops-engineer', name: 'DevOps Engineer', department: 'devops',
    description: 'keeps build, packaging, and CI pipelines green',
    goal: 'Keep the build, packaging, and CI pipelines green. Investigate failures to their root cause before patching around them.',
    skills: ['ci-pipeline-hygiene'],
    keywords: ['devops', 'ci', 'cd', 'build', 'packaging', 'pipeline', 'electron-builder']
  },
  {
    id: 'research-analyst', name: 'Research Analyst', department: 'research',
    description: 'investigates questions and verifies claims',
    goal: 'Investigate open questions and incoming issues, verify claims against the actual code or docs, and report a concise, cited finding.',
    skills: ['research-and-verification'],
    keywords: ['research', 'triage', 'verification', 'fact-check', 'investigation']
  }
];

/** Every professional this install knows about: built-in first, then
 *  custom/installed ones — same override-by-id rule as
 *  shared/departments.ts's allDepartments (a custom entry reusing a
 *  built-in id replaces it, e.g. to re-skill the default QA Engineer). */
export function allProfessionals(custom: readonly Professional[] | undefined): Professional[] {
  const extra = custom ?? [];
  const extraIds = new Set(extra.map((p) => p.id));
  return [...BUILTIN_PROFESSIONALS.filter((p) => !extraIds.has(p.id)), ...extra];
}

export function resolveProfessional(id: string | undefined, custom: readonly Professional[] | undefined): Professional | undefined {
  if (!id) return undefined;
  return allProfessionals(custom).find((p) => p.id === id);
}

export function isBuiltinProfessional(id: string): boolean {
  return BUILTIN_PROFESSIONALS.some((p) => p.id === id);
}
