---
name: release-notes-and-docs
description: |
  How to write changelogs, release notes, and docs that a newcomer can
  actually follow. Use whenever a task asks for documentation, a
  changelog entry, or release notes for a shipped change.
---

# Release notes & docs writing

## Write for the reader who wasn't in the room
- Never assume the reader watched the change happen. "Fixed the bug" says
  nothing; "Fixed an agent showing 'idle' while actually sleeping" says
  what changed and why anyone would care.
- Define a term the first time it's used if it's not already common
  vocabulary for this audience. Don't make the reader go find the PR to
  understand the changelog entry.
- One concrete example beats three sentences of abstract description —
  show the before/after, or the exact command, where it fits.

## Changelog entries
- Lead with the user-visible effect, not the implementation detail: "Agents
  now show a department badge" not "Added `Department` type to
  shared/departments.ts".
- Group by kind if the list is long (Added / Fixed / Changed), but don't
  force the structure on a short release — three unforced bullets beat three
  empty headers.
- Breaking changes go first and are unmistakable — a reader skimming top to
  bottom must see them before anything else.

## Release notes
- State what shipped, why it matters to the person reading (not to the
  team that built it), and anything they need to do differently.
- If something is still rough or partial, say so plainly — an honest "known
  limitation" line is more useful than a glowing note that oversells.
- Date and version the note. A note nobody can place in time is a note
  nobody can trust later.

## Docs that stay in sync with the code
- When you change behavior, find every doc that describes the OLD
  behavior and update it in the same pass — a doc that drifts from the code
  is worse than no doc, because it actively misleads.
- Prefer linking to the real source of truth (a file, a config option's
  actual default) over restating a number that will drift — if you must
  restate it, note where it came from so it's checkable later.
- Keep examples runnable. A code sample that doesn't actually work if
  pasted is worse than a sentence describing the same thing.

## Before calling it done
- Read it once as if you've never seen this feature — does it actually
  answer "what is this, why would I use it, how do I use it"?
- Check every link and file path you wrote actually resolves.
