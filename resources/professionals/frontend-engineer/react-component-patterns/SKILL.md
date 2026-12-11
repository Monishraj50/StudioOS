---
name: react-component-patterns
description: |
  How to build and change React/TypeScript UI components well: component
  shape, state placement, accessibility, and performance. Use whenever a
  task touches a renderer component — new or edited.
---

# React component patterns

## Component shape
- One component, one job. If a render function is doing layout AND fetching
  AND formatting, split it — a `use<Thing>` hook for the logic, the
  component for the JSX.
- Keep props minimal and typed precisely (no `any`, no overly-wide unions a
  caller could misuse). A prop that's always one of N values is a union
  literal, not a `string`.
- Prefer composition over a prop that toggles internal branches
  (`variant="a" | "b" | "c"` sprawling into unrelated JSX) — two small
  components usually read clearer than one with a switch inside.

## State placement
- State lives at the lowest common ancestor that actually needs it. Lifting
  state "just in case" causes unrelated re-renders down the tree.
- Derived values are computed at render, not mirrored into their own
  `useState` + a `useEffect` to keep them in sync — that's a bug waiting for
  the two to drift.
- A value that must survive re-renders but never triggers one (a timer id, a
  previous-value snapshot) is a `ref`, not state.

## Accessibility (non-negotiable, not a nice-to-have)
- Every interactive element is a real `<button>`/`<a href>`/`<input>` +
  `<label>`, never a `<div onClick>` — the latter is invisible to keyboard
  and screen-reader navigation.
- An icon-only control gets `aria-label`. A `<label>` wrapping MULTIPLE
  buttons breaks the accessible name of the first one (the browser's accname
  algorithm folds it into the label's own computed name) — wrap a button
  LIST in a plain `<div>` with a sibling `<span>` caption instead, reserving
  `<label>` for wrapping exactly one real form control.
- Color alone never carries meaning (status dots, selected state) — pair it
  with text, a shape change, or an icon for anyone who can't distinguish the
  colors.

## Performance
- Don't memoize by reflex. `useMemo`/`useCallback`/`React.memo` have a cost
  too; reach for them when a profiler (or a known expensive render, e.g. a
  big list or a canvas) actually shows a problem, not preemptively.
- A list render needs a stable `key` (a real id), never the array index,
  once items can reorder, insert, or delete.
- Heavy work on every store tick (string formatting, date math, regex) moves
  outside the render path — compute once, cache, or push to a worker if it's
  genuinely expensive.

## Before calling it done
- Typecheck clean. Click through the actual feature in the running app, not
  just the diff — type checking verifies types, not behavior.
- If you changed shared styling/layout primitives, check at least one other
  place that reuses them didn't silently break.
