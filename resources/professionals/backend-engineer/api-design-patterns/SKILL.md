---
name: api-design-patterns
description: |
  How to design and harden backend/main-process logic: IPC handlers, data
  validation, error paths, and process lifecycle. Use for any task touching
  main-process code, an IPC surface, or a data-writing function.
---

# API & IPC design patterns

## Validate at the boundary, trust internally
- Every IPC handler receiving renderer input treats it as untrusted: check
  types explicitly (`typeof x !== 'string'`, array shape, numeric range)
  before acting on it. Throw a clear error rather than silently coercing bad
  input into something plausible-looking.
- Once validated and inside your own module, trust your own invariants — do
  not re-validate the same value three call-deep. Validate once, at the
  entry point.
- Never trust an id that becomes a filesystem path (`agentId`, a package
  "id") without checking it against an allowlist pattern first — a string
  containing `../` or a path separator must never reach `fs.*`.

## Error paths are part of the design, not an afterthought
- Decide up front: does this function throw, or return a `{ ok, error }`
  shape? Match whatever the surrounding module already does — mixing both
  styles in one file makes every call site guess.
- An error message names what's actually wrong ("professionals[2].skills
  needs at least one skill folder name"), not a generic "invalid input" —
  the caller (often a human reading a Settings error banner) needs to know
  what to fix.
- "Best effort" is a real, deliberate choice (log and continue) — reserve it
  for genuinely optional side effects (a cache refresh, a non-critical copy)
  and say so in a comment; never swallow an error silently in a path the
  caller depends on.

## Data mutation: read-modify-write, never blind overwrite
- When multiple writers can touch the same persisted state (a config file,
  a shared map), read the LATEST value immediately before merging your
  change, never operate on a snapshot taken earlier in the request.
- An "upsert" takes the whole record and replaces any existing entry with
  the same id — never a partial patch that silently drops fields the caller
  didn't send.
- A "remove by id that was never there" is not an error — the state the
  caller asked for (that id absent) is already true.

## Process/lifecycle
- Anything spawned (a child process, a watcher, an interval) has a matching
  teardown, called from the same place that created it — an orphaned
  process or leaked interval is a silent, compounding bug.
- A side effect that runs on every tick/poll must be cheap; move anything
  expensive behind a cache, a debounce, or an explicit user action.

## Before calling it done
- Typecheck clean on both the main and renderer configs if the change
  crosses the IPC boundary — a type added on one side and not mirrored on
  the other fails silently until the exact field is touched.
- Write or extend a test against the real validation logic (a throwaway tmp
  dir for anything touching the filesystem), not just a manual click-through
  — manual checks don't survive the next refactor.
