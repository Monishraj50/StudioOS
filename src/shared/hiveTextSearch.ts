/**
 * Plain-text search across the hive's notes (every agent's memory.md, the board, the tasks).
 *
 * The memory tab's "Text search" and Michael's voice memory lookup both call `window.cth.textSearch`.
 * It matches the WORDS of the query, not the whole phrase, so a spoken sentence still finds the line that
 * carries half of it: lines holding every word come first, then lines holding at least half of them.
 */

export interface SearchSource { source: string; text: string }
export interface SearchHit { source: string; excerpt: string }

const STOP = new Set(['the', 'a', 'an', 'and', 'or', 'of', 'to', 'in', 'on', 'is', 'it', 'for', 'did', 'does', 'what', 'was', 'were', 'who', 'how']);

/** The searchable words of a query: lower case, 2+ characters, no filler. */
export function queryWords(query: string): string[] {
  const words = (query.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}._-]*/gu) ?? []).filter((w) => w.length >= 2);
  const useful = words.filter((w) => !STOP.has(w));
  return [...new Set(useful.length ? useful : words)].slice(0, 12);
}

export function searchSources(sources: readonly SearchSource[], query: string, limit = 20): SearchHit[] {
  const words = queryWords(query);
  if (!words.length) return [];
  const need = Math.max(1, Math.ceil(words.length / 2));
  const scored: Array<{ hit: SearchHit; n: number; order: number }> = [];
  let order = 0;
  for (const s of sources) {
    for (const raw of s.text.split('\n')) {
      const line = raw.trim();
      if (!line) continue;
      const low = line.toLowerCase();
      const n = words.reduce((c, w) => c + (low.includes(w) ? 1 : 0), 0);
      if (n < need) continue;
      const excerpt = line.length > 240 ? `${line.slice(0, 237)}...` : line;
      scored.push({ hit: { source: s.source, excerpt }, n, order: order++ });
    }
  }
  scored.sort((a, b) => b.n - a.n || a.order - b.order);
  return scored.slice(0, limit).map((x) => x.hit);
}

/** One searchable line per card: "HAG-55 Word Counter: build the page frontend-engineer". The board file is
 *  { tasks: [...] } and a card's key is its `id`; a bare array is read too. */
export function taskLines(ledger: unknown): string {
  const list = Array.isArray(ledger) ? ledger : (ledger as { tasks?: unknown } | null)?.tasks;
  if (!Array.isArray(list)) return '';
  return list
    .map((t: { id?: unknown; key?: unknown; title?: unknown; assignee?: unknown; status?: unknown }) =>
      [t?.id ?? t?.key, t?.title, t?.assignee, t?.status].filter((x) => typeof x === 'string' && x).join(' '))
    .filter(Boolean)
    .join('\n');
}
