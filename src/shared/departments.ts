/**
 * Departments: a clearer answer to "what does this agent actually do?" than
 * a 24-character description snippet. A fixed set to start — each one
 * derived from a desk seat name already baked into the office map
 * (`scene/office/themeRegistry.ts`'s `primarySeatNames`), so no new art is
 * needed — plus any the user adds (`customDepartments` in config) or
 * installs as a package (`main/departmentPacks.ts`).
 *
 * A department never auto-assigns a desk: the existing desk-claim order in
 * `themeRegistry.ts` is unchanged. It's a label and a color, shown on the
 * roster, the hire form, the Command Center header, and the office floor's
 * name tag — nothing here touches seating.
 */

export interface Department {
  id: string;
  name: string;
  /** A 24-bit hex color (e.g. 0x56A3CF), matching the office floor's own
   *  palette convention (see themeRegistry.ts's PaletteConfig). */
  color: number;
}

/** Filesystem-safe id, same shape as an office-theme id — enforced before a
 *  custom or packaged department's id ever becomes a config key or a
 *  package folder name. */
export const VALID_DEPARTMENT_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export const BUILTIN_DEPARTMENTS: readonly Department[] = [
  { id: 'orchestration',     name: 'Orchestration',     color: 0xE0C32C },
  { id: 'engineering',       name: 'Engineering',       color: 0x56A3CF },
  { id: 'qa',                name: 'QA',                color: 0x5FA55B },
  { id: 'docs-release',      name: 'Docs & Release',    color: 0x8A72C7 },
  { id: 'devops',            name: 'DevOps',            color: 0xE79A5A },
  { id: 'research',          name: 'Research',          color: 0xE2663F },
  // Added for the 51-role import from alirezarezvani/claude-skills (every
  // domain of that repo, not just engineering) — see packages/professionals/.
  { id: 'product',           name: 'Product',           color: 0x4FB3A9 },
  { id: 'marketing',         name: 'Marketing',         color: 0xD15A8E },
  { id: 'executive',         name: 'Executive',         color: 0x6B6FCE },
  { id: 'finance',           name: 'Finance',           color: 0x3C9D6B },
  { id: 'compliance',        name: 'Compliance',        color: 0xB5542C },
  { id: 'project-management', name: 'Project Management', color: 0x7C9CBF },
  { id: 'business-ops',      name: 'Business Ops',      color: 0xA98B5D },
  { id: 'media',             name: 'Media',              color: 0xC06FD1 },
  { id: 'general',           name: 'General',           color: 0x9A8F7A }
];

/** Every department this install knows about: built-in first, then custom/
 *  installed ones, in the order config stores them. A custom department
 *  reusing a built-in id OVERRIDES it (lets a pack re-color "engineering"),
 *  matching how `officeThemes.ts`'s installer treats a re-installed id. */
export function allDepartments(custom: readonly Department[] | undefined): Department[] {
  const extra = custom ?? [];
  const extraIds = new Set(extra.map((d) => d.id));
  return [...BUILTIN_DEPARTMENTS.filter((d) => !extraIds.has(d.id)), ...extra];
}

export function resolveDepartment(id: string | undefined, custom: readonly Department[] | undefined): Department | undefined {
  if (!id) return undefined;
  return allDepartments(custom).find((d) => d.id === id);
}
