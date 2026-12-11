/**
 * Department packs: install a set of departments from a folder, same
 * "drop in a manifest" posture as `officeThemes.ts`, lighter because a
 * department carries no files of its own yet (no icon — see
 * shared/departments.ts's header) — so there's nothing to copy, only a
 * manifest to read and validate. The actual write goes through
 * `config.upsertCustomDepartment`, same as a hand-added department; this
 * module only answers "what does this folder contain, and is it valid?".
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { VALID_DEPARTMENT_ID, type Department } from '../shared/departments';

export interface DepartmentPackResult {
  ok: boolean;
  departments?: Department[];
  error?: string;
}

/** Read and validate `<sourceDir>/manifest.json` as `{ departments: [...] }`.
 *  Every entry must be valid before ANY of them is accepted — a half-bad
 *  pack installs nothing rather than silently dropping the broken entries,
 *  so the error names exactly what to fix in the file, not a partial result
 *  that looks like success. */
export function readDepartmentPack(sourceDir: string): DepartmentPackResult {
  const path = join(sourceDir, 'manifest.json');
  if (!existsSync(path)) return { ok: false, error: 'no manifest.json in that folder' };
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8'));
  } catch (e) {
    return { ok: false, error: `manifest.json is not valid JSON: ${(e as Error).message}` };
  }
  const list = (parsed as { departments?: unknown })?.departments;
  if (!Array.isArray(list) || list.length === 0) return { ok: false, error: 'manifest.json needs a non-empty "departments" array' };

  const out: Department[] = [];
  for (const [i, entry] of list.entries()) {
    const d = entry as Partial<Department> | null;
    if (!d || typeof d !== 'object') return { ok: false, error: `departments[${i}] is not an object` };
    if (typeof d.id !== 'string' || !VALID_DEPARTMENT_ID.test(d.id)) {
      return { ok: false, error: `departments[${i}].id must be lowercase letters, digits, and hyphens only` };
    }
    if (typeof d.name !== 'string' || !d.name.trim()) return { ok: false, error: `departments[${i}].name is required` };
    if (typeof d.color !== 'number' || !Number.isInteger(d.color) || d.color < 0 || d.color > 0xFFFFFF) {
      return { ok: false, error: `departments[${i}].color must be a 24-bit integer (e.g. 0x56A3CF)` };
    }
    out.push({ id: d.id, name: d.name.trim(), color: d.color });
  }
  return { ok: true, departments: out };
}
