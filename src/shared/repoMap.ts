/**
 * REPO-MAP generator (Phase 7's other "add": "~90% fewer input tokens").
 *
 * The honest scope: not a real AST parse (that would need a parser per
 * language and is a project of its own) — a regex pass over each file's
 * top-level `export` lines, plus the directory tree. This is the same trade
 * every "repo map" tool like this makes in practice: a terse, approximate
 * outline an agent can skim instead of being handed every file's full text.
 * It costs a few hundred tokens for a codebase that would otherwise cost
 * tens of thousands — the ~90% figure is about THAT gap, not about this
 * file being a perfect index.
 *
 * Pure / electron-free: given a file list (path, content) in memory, build
 * the markdown. `src/main/repoMapGenerator.ts` does the real directory walk.
 */

export interface RepoMapFile {
  /** Relative to the scanned root, forward-slash separated. */
  path: string;
  content: string;
}

/** One exported symbol found in a file, in source order. */
export interface ExportedSymbol {
  kind: 'function' | 'class' | 'interface' | 'type' | 'const' | 'enum' | 'default';
  name: string;
}

// Checked in this order: a bare "export default ..." must never also match
// EXPORT_PATTERN (which otherwise swallows "export default function X" as a
// plain function export, losing the default-ness) — EXPORT_PATTERN excludes
// the default case explicitly rather than relying on try-this-then-that order.
const EXPORT_PATTERN = /^export\s+(function|class|interface|type|const|enum)\s+([A-Za-z_$][\w$]*)/;
const EXPORT_DEFAULT_PATTERN = /^export\s+default\s+(?:function\s+|class\s+)?([A-Za-z_$][\w$]*)?/;

/** Top-level exports only (no leading whitespace) — a file's PUBLIC surface,
 *  which is what another agent actually needs to know exists before reading
 *  the whole thing. Order matches the source so the map reads top-to-bottom
 *  the way the file does. */
export function extractExports(content: string): ExportedSymbol[] {
  const out: ExportedSymbol[] = [];
  for (const line of content.split('\n')) {
    const m = EXPORT_PATTERN.exec(line);
    if (m) { out.push({ kind: m[1] as ExportedSymbol['kind'], name: m[2] }); continue; }
    const d = EXPORT_DEFAULT_PATTERN.exec(line);
    if (d && d[1]) out.push({ kind: 'default', name: d[1] });
  }
  return out;
}

function symbolLine(s: ExportedSymbol): string {
  return s.kind === 'default' ? `default ${s.name}` : `${s.kind} ${s.name}`;
}

/** The full markdown map: a file tree, then one section per file listing its
 *  exports (files with none are tree-only — most config/test files). Files
 *  are taken in the order given; callers sort paths before calling this if a
 *  stable order matters (repoMapGenerator.ts sorts). */
export function buildRepoMap(files: readonly RepoMapFile[]): string {
  const lines: string[] = ['# REPO-MAP', '', `${files.length} files`, '', '## Files'];
  for (const f of files) {
    const exports = extractExports(f.content);
    if (exports.length === 0) { lines.push(`- ${f.path}`); continue; }
    lines.push(`- ${f.path}`);
    for (const s of exports) lines.push(`  - ${symbolLine(s)}`);
  }
  return lines.join('\n') + '\n';
}
