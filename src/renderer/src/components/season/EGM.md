# season

## Overview
Halloween seasonal-theme UI: gated wrapper components that only render when the season is active, their timing/animation constants, event notifications for "a person sent a message", and a window-visibility watcher. The decorative sub-pieces (candle, ghost, cobweb, etc.) live in the child `pieces` package.

## Interface
- `halloween()`, `useKitOn()`, `Ignite()`, `BooCopied()`, `keycap(on, open)`, `settle(on)`, `WebTick({ on, children })` [Kit.tsx]
- `SeasonCorner({ agent, quiet?, crowded? })` [SeasonCorner.tsx]
- `FLAME_MS`, `PRESS_SCALE`, `BOO_MS`, `KEYCAP_MS`, `SETTLE_MS`, `STRAND_MS`, `spun(prev, next)`, `PEEK_MS` [kitPlan.ts]
- `Mood`, `MOODS`, `MoodInput`, `moodFor(i)`, `GLOW_FULL`, `GLOW_LOW`, `glowFor(contextTokens, contextLimit)`, `WEB_PX`, `WEB_GROWN_PX`, `SPIDER_LINGER_MS`, `SpiderState`, `SPIDER_UP`, `spiderOnEnter()`, `spiderOnLeave(now)`, `spiderOnTimer(state, now)`, `spiderWait(state, now)`, `overWeb(dx, dy, size?)`, `webFaded(draft)`, `WebLook`, `webLook(spider, crowded, draft)`, `hitSize(over)`, `GLOW_MIN_GAP_MS`, `glowWait(lastShownAt, now)` [seasonCornerPlan.ts]
- `notePersonSent(agentId)`, `onPersonSent(fn)` [seasonEvents.ts]
- `watchWindowHidden()` [windowHidden.ts]
- Subdirectory: [./pieces/EGM.md](./pieces/EGM.md) — decorative SVG pieces (candle, ghost, cobweb, spider, bat)

## Invariants
- Strands spin out only when the box goes from unticked to ticked: `spun(prev, next)` is true only for `prev === false && next === true` [kitPlan.ts:spun]
- `glowFor` is "never dark: a full context is not a dead agent" — returns `GLOW_FULL` when `contextTokens`/`contextLimit` are falsy, else clamps to `[GLOW_LOW, GLOW_FULL]` [seasonCornerPlan.ts:glowFor]
- `moodFor`: status in `NEEDS_YOU` ('waiting','blocked','looping') → `'surprised'`; `AT_WORK` ('working','thinking','compacting') → `'awake'`; `!hasSession` or status `'ghost'` → `'out'`; else `'dozing'` [seasonCornerPlan.ts:moodFor]
- `overWeb` uses a triangular hit region (`dx+dy <= size*1.05`), not a full square, and requires `dx,dy` in `[0,size)` [seasonCornerPlan.ts:overWeb]
- `webLook`: `crowded` → `'faded'`; else `spider.down` → `'grown'`; else `webFaded(draft)` → `'faded'`; else `'full'` [seasonCornerPlan.ts:webLook]
- `glowWait` throttles glow updates to at most once per `GLOW_MIN_GAP_MS` (1000ms) [seasonCornerPlan.ts:glowWait]
- `SeasonCorner` renders nothing outside halloween season or while `quiet` (`if (season !== 'halloween' || quiet) return null`) [SeasonCorner.tsx:SeasonCorner]
- Every `Kit.tsx` export "returns null, or its children untouched, unless the season is Halloween" [Kit.tsx]
- `notePersonSent` is a no-op fast path when `sentListeners.size === 0` [seasonEvents.ts:notePersonSent]

## Side Effects
- `SeasonCorner`'s effect subscribes to `useStore.subscribe`, adds `pointermove`/`pointerleave` listeners, schedules `setTimeout`/`clearTimeout` for spider timing, and writes `root.dataset.spider`/`root.dataset.web` directly to the DOM [SeasonCorner.tsx:Corner]
- `SeasonCorner` sets `levelRef.current.style.opacity` directly for the glow animation, and mutates `el.classList` / reads `el.offsetWidth` to restart CSS animations [SeasonCorner.tsx:Corner, play]
- `SeasonCorner` subscribes via `onPersonSent(...)`, gated by `window.matchMedia('(prefers-reduced-motion: reduce)')` [SeasonCorner.tsx:Corner]
- `windowHidden.ts` sets/deletes `document.documentElement.dataset.cthWindow`, adds/removes `pointermove`/`keydown` listeners, and subscribes via `window.cth?.onWindowVisibility`/`getWindowVisibility()` [windowHidden.ts:watchWindowHidden]

## Verification
- Run: `npm run test:focused`
