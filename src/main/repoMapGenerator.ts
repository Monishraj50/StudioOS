/**
 * Walks a real directory and writes `REPO-MAP.md` at its root, via
 * `shared/repoMap.ts`'s pure builder. Node-only (`node:fs`/`node:path`), no
 * `electron` import — the IPC handler in index.ts is the only Electron-aware
 * caller.
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { INDEX_SKIP_DIRS } from '../shared/ideFileIndex';
import { buildRepoMap, type RepoMapFile } from '../shared/repoMap';

/** A file past this size is a bundle/lockfile/fixture, not source worth
 *  summarizing — same convention as fs.ts's SEARCH_MAX_FILE_BYTES. */
const MAX_FILE_BYTES = 512 * 1024;
/** Stops a pathological tree (a million files) from hanging the generator.
 *  The walk visits directories in `readdirSync` order (not size- or
 *  relevance-sorted), so on a real repo with a huge non-source directory
 *  (a docs/blog site, a vendored asset tree) sitting earlier in that order
 *  than `src/`, a low cap can exhaust itself before reaching the code that
 *  actually matters — found exactly this scanning this very repo (its
 *  287-dir `blog/` ate the whole cap before `src/` was walked). Raised well
 *  past what a single real source tree needs; still bounded. */
const MAX_FILES = 20_000;

function isProbablyBinary(buf: Buffer): boolean {
  return buf.subarray(0, 8192).includes(0);
}

function walk(root: string, dir: string, out: RepoMapFile[]): void {
  if (out.length >= MAX_FILES) return;
  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    if (out.length >= MAX_FILES) return;
    if (e.isDirectory()) {
      if (INDEX_SKIP_DIRS.has(e.name)) continue;
      walk(root, join(dir, e.name), out);
      continue;
    }
    if (!e.isFile()) continue;
    const abs = join(dir, e.name);
    let size: number;
    try { size = statSync(abs).size; } catch { continue; }
    if (size > MAX_FILE_BYTES) { out.push({ path: toRel(root, abs), content: '' }); continue; }
    let buf: Buffer;
    try { buf = readFileSync(abs); } catch { continue; }
    if (isProbablyBinary(buf)) { out.push({ path: toRel(root, abs), content: '' }); continue; }
    out.push({ path: toRel(root, abs), content: buf.toString('utf8') });
  }
}

function toRel(root: string, abs: string): string {
  return relative(root, abs).split(sep).join('/');
}

export interface RepoMapResult {
  ok: boolean;
  path?: string;
  fileCount?: number;
  bytes?: number;
  error?: string;
}

/** Generate and write `<root>/REPO-MAP.md`. Overwrites any existing one —
 *  this is a regenerated artifact, never hand-edited. */
export function generateRepoMap(root: string): RepoMapResult {
  try {
    const files: RepoMapFile[] = [];
    walk(root, root, files);
    files.sort((a, b) => a.path.localeCompare(b.path));
    const markdown = buildRepoMap(files);
    const outPath = join(root, 'REPO-MAP.md');
    writeFileSync(outPath, markdown, 'utf8');
    return { ok: true, path: outPath, fileCount: files.length, bytes: Buffer.byteLength(markdown) };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}
