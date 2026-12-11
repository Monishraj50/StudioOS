/**
 * Professional packs: install/apply for shared/professionals.ts's hireable
 * templates. Same "drop a manifest.json in a folder" posture as
 * officeThemes.ts and departmentPacks.ts, with one more moving part: each
 * professional names real skill folders (the package's own, a Claude Code
 * `<name>/SKILL.md` directory) that must physically ship beside the
 * manifest. Installing copies those folders into this install's own
 * storage; config.upsertCustomProfessional records the metadata (same split
 * as departments: data in config, files on disk).
 *
 * `applyProfessionalSkills` is the OTHER half, called once per hire, not
 * once per install: it copies a specific professional's already-installed
 * skill folders into the freshly hired agent's own `.claude/skills/`.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { VALID_PROFESSIONAL_ID, type Professional } from '../shared/professionals';
import { parseSkillFrontmatter } from './skills';

export interface ProfessionalPackResult {
  ok: boolean;
  professionals?: Professional[];
  error?: string;
}

function copyTree(from: string, to: string): void {
  const entries = readdirSync(from, { withFileTypes: true });
  mkdirSync(to, { recursive: true });
  for (const ent of entries) {
    const s = join(from, ent.name);
    const d = join(to, ent.name);
    if (ent.isDirectory()) copyTree(s, d);
    else if (ent.isFile()) writeFileSync(d, readFileSync(s));
  }
}

/** Read and validate `<sourceDir>/manifest.json` as `{ professionals: [...] }`.
 *  Every entry — and every skill folder it names — must be valid before any
 *  of it is accepted, same all-or-nothing posture as departmentPacks.ts: a
 *  half-bad pack installs nothing rather than a silently incomplete roster. */
export function readProfessionalPack(sourceDir: string): ProfessionalPackResult {
  const manifestPath = join(sourceDir, 'manifest.json');
  if (!existsSync(manifestPath)) return { ok: false, error: 'no manifest.json in that folder' };
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(manifestPath, 'utf8'));
  } catch (e) {
    return { ok: false, error: `manifest.json is not valid JSON: ${(e as Error).message}` };
  }
  const list = (parsed as { professionals?: unknown })?.professionals;
  if (!Array.isArray(list) || list.length === 0) return { ok: false, error: 'manifest.json needs a non-empty "professionals" array' };

  const out: Professional[] = [];
  for (const [i, entry] of list.entries()) {
    const p = entry as Partial<Professional> | null;
    if (!p || typeof p !== 'object') return { ok: false, error: `professionals[${i}] is not an object` };
    if (typeof p.id !== 'string' || !VALID_PROFESSIONAL_ID.test(p.id)) {
      return { ok: false, error: `professionals[${i}].id must be lowercase letters, digits, and hyphens only` };
    }
    if (typeof p.name !== 'string' || !p.name.trim()) return { ok: false, error: `professionals[${i}].name is required` };
    if (typeof p.description !== 'string' || !p.description.trim()) return { ok: false, error: `professionals[${i}].description is required` };
    if (typeof p.goal !== 'string' || !p.goal.trim()) return { ok: false, error: `professionals[${i}].goal is required` };
    if (!Array.isArray(p.skills) || p.skills.length === 0) return { ok: false, error: `professionals[${i}].skills needs at least one skill folder name` };
    for (const skillName of p.skills) {
      if (typeof skillName !== 'string' || !skillName.trim()) return { ok: false, error: `professionals[${i}] has an invalid skill name` };
      const skillDir = join(sourceDir, skillName);
      const skillMd = join(skillDir, 'SKILL.md');
      if (!existsSync(skillDir) || !statSync(skillDir).isDirectory()) {
        return { ok: false, error: `professionals[${i}] names skill "${skillName}", but ${skillName}/ is not in the package` };
      }
      if (!existsSync(skillMd)) return { ok: false, error: `skill "${skillName}" has no SKILL.md` };
      const { name: skillFrontmatterName } = parseSkillFrontmatter(readFileSync(skillMd, 'utf8'));
      if (!skillFrontmatterName) return { ok: false, error: `skill "${skillName}"'s SKILL.md has no frontmatter name` };
    }
    out.push({
      id: p.id, name: p.name.trim(), description: p.description.trim(), goal: p.goal.trim(),
      skills: p.skills as string[],
      department: typeof p.department === 'string' ? p.department : undefined,
      keywords: Array.isArray(p.keywords) ? p.keywords.filter((k): k is string => typeof k === 'string') : undefined
    });
  }
  return { ok: true, professionals: out };
}

/** Install a package folder: validate it, then copy each professional's
 *  skill folders into `<packsRoot>/<professionalId>/<skillName>/`. Metadata
 *  (name/description/goal/department/keywords) is NOT written here — the
 *  caller (the IPC handler) upserts each into config, the single source of
 *  truth for a professional's data, same split as installTheme/manifest. */
export function installProfessionalPack(sourceDir: string, packsRoot: string): ProfessionalPackResult {
  const read = readProfessionalPack(sourceDir);
  if (!read.ok || !read.professionals) return read;
  try {
    for (const prof of read.professionals) {
      for (const skillName of prof.skills) {
        copyTree(join(sourceDir, skillName), join(packsRoot, prof.id, skillName));
      }
    }
    return read;
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

/** Copy one professional's already-installed skill folders into a hired
 *  agent's own skills directory. Best-effort per folder (same tolerance as
 *  hive.ts's copyBundledSkills) — one missing skill folder (e.g. the pack
 *  was since uninstalled) must never block the rest from landing. */
export function applyProfessionalSkills(packsRoot: string, professionalId: string, skills: readonly string[], destSkillsDir: string): { applied: string[] } {
  const applied: string[] = [];
  for (const skillName of skills) {
    const src = join(packsRoot, professionalId, skillName);
    if (!existsSync(src)) continue;
    try {
      copyTree(src, join(destSkillsDir, skillName));
      applied.push(skillName);
    } catch { /* best effort — one bad skill folder must not block the rest */ }
  }
  return { applied };
}

/** Remove one professional pack's cached skill folders. Removing one that
 *  was never installed is not an error (same posture as deleteTheme). */
export function removeProfessionalPack(packsRoot: string, professionalId: string): { ok: boolean } {
  if (!VALID_PROFESSIONAL_ID.test(professionalId)) return { ok: true };
  const dir = join(packsRoot, professionalId);
  if (existsSync(dir) && statSync(dir).isDirectory()) rmSync(dir, { recursive: true, force: true });
  return { ok: true };
}
