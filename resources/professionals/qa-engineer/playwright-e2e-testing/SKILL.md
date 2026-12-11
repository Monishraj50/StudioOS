---
name: playwright-e2e-testing
description: |
  How to write and triage end-to-end tests that actually catch regressions
  without becoming flaky. Use whenever a task asks for E2E/UI tests, or when
  an existing suite is flaky and needs a root cause, not a retry loop.
---

# E2E testing (Playwright-style patterns)

## Selectors: resilient, not brittle
- Prefer a role/label/text selector (`getByRole('button', { name: 'Send' })`)
  over a CSS class or a generated id — classes change with a restyle, roles
  and visible text are what a real user actually keys off.
- Where the UI has no accessible role (a canvas, a custom pixel widget), add
  a stable `data-testid` rather than reaching for a brittle nth-child
  selector or pixel coordinates.
- Never assert on exact pixel positions when the real signal is "this
  element exists and says X" — a 1px layout shift shouldn't fail a
  content-correctness test.

## Waiting: for state, never for time
- `sleep(500)` and hoping is how flaky suites are born. Wait for the actual
  condition — an element to appear, a network request to settle, a specific
  text to render — not a fixed delay that's sometimes too short and always
  wastes time when it's too long.
- A UI that polls (a status badge, a live counter) needs the test to poll
  too, with a real timeout and a clear failure message, not a single
  immediate assertion racing the UI's own refresh interval.

## Flaky test triage — root cause, not a retry wrapper
- A test that fails ~1 in 20 runs almost always has a real race condition
  underneath, not "flakiness" as an inherent property. Reproduce it
  locally with a tight loop before touching the test.
- Common root causes, in rough order of likelihood: (1) a wait on the wrong
  condition (element present vs. element interactive), (2) shared state
  leaking between tests (a previous test's data still there), (3) a
  real timing bug in the app itself that the test is correctly catching.
- Fix the root cause. Adding `retries: 3` to a genuinely flaky test hides a
  real bug and slows the whole suite down for everyone after you.

## Test independence
- Each test sets up its own state and cleans up after itself — a suite
  where test order matters is a suite that will break the moment someone
  runs a single test in isolation (which they will, while debugging).
- Prefer a fresh fixture (a tmp dir, a fresh profile) over sharing one
  across tests, even though it's slower — correctness beats speed here.

## Before calling it done
- Run the new test at least twice in a row locally — a test that only
  passes once is not yet proven stable.
- A bug report needs a MINIMAL reproduction: the smallest input that still
  triggers it, with the exact steps, before anyone fixes it.
