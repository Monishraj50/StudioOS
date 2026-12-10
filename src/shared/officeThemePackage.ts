/**
 * Office theme packages (Phase 8): the on-disk/installable shape a theme
 * ships as, kept separate from `scene/office/themeRegistry.ts`'s runtime
 * `ThemeConfig` because a package is serializable (JSON + file references)
 * while `ThemeConfig` holds a `cast` with live functions and `Texture`s.
 *
 * v1 scope, stated plainly: a package changes the ENVIRONMENT only (map,
 * tilesets, seats, errands, palette) — it reuses the built-in character
 * roster. Re-skinning the cast itself is a real follow-up, not this pass.
 *
 * A package is a FOLDER (no zip support yet — no unzip dependency exists in
 * this repo and adding one is a decision of its own) containing:
 *   - `manifest.json` matching `ThemePackageManifest` below
 *   - the Tiled map named by `mapFile`
 *   - every tileset image named by `tilesets[].file`
 * All paths in the manifest are relative to the package folder.
 */

export interface PackageTilesetEntry {
  file: string;
  embedded?: boolean;
  firstgid?: number;
  image?: string;
  imagewidth?: number;
  imageheight?: number;
  tilewidth?: number;
  tileheight?: number;
  columns?: number;
  tilecount?: number;
}

export interface ThemePackageManifest {
  /** Filesystem-safe id — becomes the installed folder's name. */
  id: string;
  name: string;
  mapFile: string;
  tilesets: PackageTilesetEntry[];
  primarySeatNames: string[];
  cafeSeatNames: string[];
  cafeStands: Array<[string, 'coffee' | 'vending']>;
  coffee: {
    trayTile: { x: number; y: number }; trayStand: { x: number; y: number };
    machineStand: { x: number; y: number };
    sinkTile: { x: number; y: number }; sinkStand: { x: number; y: number };
    maxCups: number;
  };
  anchors: {
    calendar: { x: number; y: number }; boards: { x: number; y: number }; clock: { x: number; y: number };
  };
  errandSpots: Array<{
    kind: 'water' | 'window' | 'dispenser' | 'fridge' | 'shelf' | 'bin' | 'smoke';
    stand: { x: number; y: number };
    facing: 'up' | 'down' | 'left' | 'right';
    fx: { x: number; y: number };
    duration: number;
    godOnly?: boolean;
  }>;
  monitor: {
    offTopLeftGid: number;
    onGids: Array<[number, number, number]>;
  };
  palette: {
    background: number;
    noteColors: Record<string, number>;
  };
  art: { x: number; y: number; w: number; h: number };
}

/** Filesystem-safe id: lowercase letters, digits, hyphens — never traverses a
 *  path (no `.`, `/`, or empty segments). Enforced BEFORE the id ever touches
 *  a path (`themesRoot/<id>`), since it ultimately comes from a file a human
 *  downloaded. */
export const VALID_THEME_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export interface ValidationResult {
  ok: boolean;
  error?: string;
}

/** Structural + referential validation: every required field is the right
 *  shape, and `fileExists` (injected — real fs in main, a fake set in tests)
 *  confirms the map and every tileset image the manifest names are actually
 *  in the package. Does not touch the filesystem itself. */
export function validateManifest(manifest: unknown, fileExists: (relPath: string) => boolean): ValidationResult {
  if (!manifest || typeof manifest !== 'object') return { ok: false, error: 'manifest.json is not an object' };
  const m = manifest as Partial<ThemePackageManifest>;
  if (typeof m.id !== 'string' || !VALID_THEME_ID.test(m.id)) {
    return { ok: false, error: 'id must be lowercase letters, digits, and hyphens only' };
  }
  if (typeof m.name !== 'string' || !m.name.trim()) return { ok: false, error: 'name is required' };
  if (typeof m.mapFile !== 'string' || !m.mapFile.trim()) return { ok: false, error: 'mapFile is required' };
  if (!fileExists(m.mapFile)) return { ok: false, error: `map file "${m.mapFile}" not found in the package` };
  if (!Array.isArray(m.tilesets) || m.tilesets.length === 0) return { ok: false, error: 'at least one tileset is required' };
  for (const t of m.tilesets) {
    if (!t || typeof t.file !== 'string' || !t.file.trim()) return { ok: false, error: 'every tileset needs a file name' };
    if (!fileExists(t.file)) return { ok: false, error: `tileset file "${t.file}" not found in the package` };
  }
  if (!Array.isArray(m.primarySeatNames) || m.primarySeatNames.length === 0) {
    return { ok: false, error: 'primarySeatNames needs at least one seat (seat 0 is the orchestrator\'s desk)' };
  }
  if (!m.palette || typeof m.palette.background !== 'number') return { ok: false, error: 'palette.background is required' };
  if (!m.art || typeof m.art.w !== 'number' || typeof m.art.h !== 'number') return { ok: false, error: 'art (the visible map rect) is required' };
  return { ok: true };
}
