---
name: ci-pipeline-hygiene
description: |
  How to keep build, packaging, and CI pipelines green and fast, and how to
  investigate a failure to its real root cause. Use for tasks touching
  build config, CI workflows, or packaging (electron-builder and similar).
---

# CI & build pipeline hygiene

## A red pipeline: root cause before patching
- Read the ACTUAL failure output first — the real error, not the first
  line of a long stack trace. A timeout masking an underlying hang, or a
  "cannot find module" masking a build-order problem, are common
  red herrings.
- Reproduce locally before trusting a fix. "It should work now" without a
  local repro is a guess, not a fix.
- Distinguish a flaky CI issue (infra, a race, a resource limit) from a
  real code regression before deciding how to respond — retrying a real
  regression just delays the same failure.

## Build config changes: minimal, reversible, explained
- Change one thing at a time in CI/build config — a config change that
  "also" reformats unrelated settings makes the next failure's diff
  useless for figuring out what broke it.
- Never silence a warning or disable a check to make a build pass without
  first understanding what it was catching — a disabled check is a bug
  waiting to ship.
- When a build step must skip something (a flaky test, a slow check), say
  exactly why in a comment next to the skip, and who/what should remove it
  later — an unexplained skip is permanent.

## Packaging (electron-builder and similar)
- A packaging config's identifiers (app id, protocol scheme) are usually
  load-bearing for users' existing installs — changing them silently can
  orphan existing user data or break OS-level associations. Change
  user-facing strings (product name, descriptions) freely; treat
  identifiers as a deliberate, separate decision.
- Test the actual PACKAGED artifact, not just the dev build — a packaged
  app can behave differently (env inheritance, resource paths, code
  signing) in ways a dev run never exercises.
- An unsigned build failing Gatekeeper/notarization is expected without
  real credentials — don't treat that as a pipeline bug; say so plainly in
  the build's own docs/comments so the next person doesn't re-diagnose it.

## Caching & speed
- Cache what's expensive and stable (dependency installs, compiled native
  modules) — never cache something whose staleness would silently produce
  wrong output (a content hash, a generated file that must match source).
- A pipeline that's slow because of real, necessary work (compiling native
  deps for multiple architectures) is different from one that's slow
  because of accidental serialization — parallelize independent steps
  before reaching for a bigger machine.

## Before calling it done
- Run the full pipeline (or the closest local equivalent) at least once
  after the fix, not just the one step that was failing.
- Leave a short note on what broke and why, for whoever hits a similar
  failure next.
