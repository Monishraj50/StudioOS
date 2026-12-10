/**
 * Office theme install/list/load/delete (Phase 8) — the main-process half of
 * `shared/officeThemePackage.ts`. Every function takes `themesRoot` as a
 * plain argument (never reads `app.getPath` itself), so a test drives it
 * against a throwaway tmp dir with no Electron involved — same convention as
 * `repoMapGenerator.ts`.
 *
 * `loadTheme` is the one function the renderer actually calls at render time:
 * it reads the map + every tileset image and returns a plain-JSON object
 * shaped like `scene/office/themeRegistry.ts`'s `ThemeConfig` minus `cast`
 * (the renderer merges in the built-in cast — see that file's header for why).
 * Tileset images come back as `data:` URIs, not file paths: a package lives
 * in userData, outside anything Vite bundled or the renderer's CSP would let
 * it load as a bare file:// URL, and a data URI sidesteps that with no new
 * protocol registration.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, extname } from 'node:path';
import { validateManifest, VALID_THEME_ID, type ThemePackageManifest } from '../shared/officeThemePackage';

const MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp'
};

function mimeFor(file: string): string {
  return MIME_BY_EXT[extname(file).toLowerCase()] ?? 'application/octet-stream';
}

export interface ThemeSummary {
  id: string;
  name: string;
}

export interface InstallResult {
  ok: boolean;
  id?: string;
  error?: string;
}

/** Everything `scene/office/themeRegistry.ts`'s `ThemeConfig` needs except
 *  `cast` — the renderer merges that in from the built-in roster. Plain JSON,
 *  safe to send over IPC as-is. */
export type LoadedTheme = Omit<ThemePackageManifest, 'id' | 'name' | 'mapFile' | 'tilesets'> & {
  mapRaw: string;
  tilesets: Array<Omit<ThemePackageManifest['tilesets'][number], 'file'> & { url: string }>;
};

function readManifest(dir: string): { manifest: ThemePackageManifest; error?: string } | null {
  const path = join(dir, 'manifest.json');
  if (!existsSync(path)) return null;
  try {
    return { manifest: JSON.parse(readFileSync(path, 'utf8')) as ThemePackageManifest };
  } catch {
    return null;
  }
}

/** Install a package FOLDER (not a zip — see officeThemePackage.ts's header)
 *  into `themesRoot/<manifest.id>`, overwriting any prior install of that id
 *  (a reinstall, not an error). Copies only the manifest, the named map, and
 *  the named tileset files — never the whole source folder verbatim, so an
 *  unrelated file sitting beside the package never comes along. */
export function installTheme(sourceDir: string, themesRoot: string): InstallResult {
  const read = readManifest(sourceDir);
  if (!read) return { ok: false, error: 'no manifest.json in that folder' };
  const { manifest } = read;
  const fileExists = (rel: string): boolean => existsSync(join(sourceDir, rel));
  const v = validateManifest(manifest, fileExists);
  if (!v.ok) return { ok: false, error: v.error };

  const destDir = join(themesRoot, manifest.id);
  try {
    mkdirSync(destDir, { recursive: true });
    writeFileSync(join(destDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
    writeFileSync(join(destDir, manifest.mapFile), readFileSync(join(sourceDir, manifest.mapFile)));
    for (const t of manifest.tilesets) {
      writeFileSync(join(destDir, t.file), readFileSync(join(sourceDir, t.file)));
    }
    return { ok: true, id: manifest.id };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

/** Every installed theme (best-effort: a folder with no readable manifest is
 *  skipped silently, same posture as every other best-effort dir scan in this
 *  codebase — a corrupt one entry must never break the whole list). */
export function listThemes(themesRoot: string): ThemeSummary[] {
  if (!existsSync(themesRoot)) return [];
  const out: ThemeSummary[] = [];
  for (const entry of readdirSync(themesRoot, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const read = readManifest(join(themesRoot, entry.name));
    if (!read) continue;
    out.push({ id: read.manifest.id, name: read.manifest.name });
  }
  return out;
}

/** Read an installed theme into render-ready data. `null` when the id isn't
 *  installed (the caller falls back to the built-in office). */
export function loadTheme(themesRoot: string, id: string): LoadedTheme | null {
  if (!VALID_THEME_ID.test(id)) return null;
  const dir = join(themesRoot, id);
  const read = readManifest(dir);
  if (!read) return null;
  const { id: _id, name: _name, mapFile, tilesets, ...rest } = read.manifest;
  try {
    const mapRaw = readFileSync(join(dir, mapFile), 'utf8');
    const resolvedTilesets = tilesets.map((t) => {
      const { file, ...meta } = t;
      const bytes = readFileSync(join(dir, file));
      return { ...meta, url: `data:${mimeFor(file)};base64,${bytes.toString('base64')}` };
    });
    return { ...rest, mapRaw, tilesets: resolvedTilesets };
  } catch (e) {
    throw new Error(`theme "${id}" is installed but unreadable: ${(e as Error).message}`);
  }
}

/** Remove an installed theme. Deleting one that is not installed is not an
 *  error — the state the caller asked for is the state (same posture as
 *  `deleteAvatar`). `VALID_THEME_ID` is checked again here, defensively,
 *  even though an id that failed it could never have been installed — this
 *  is the function that actually calls `rmSync`, so it never trusts a caller
 *  upstream to have gotten the id right. */
export function deleteTheme(themesRoot: string, id: string): { ok: boolean } {
  if (!VALID_THEME_ID.test(id)) return { ok: true };
  const dir = join(themesRoot, id);
  if (existsSync(dir) && statSync(dir).isDirectory()) rmSync(dir, { recursive: true, force: true });
  return { ok: true };
}
