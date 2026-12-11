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
