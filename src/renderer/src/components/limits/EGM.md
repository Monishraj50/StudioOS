# limits

## Overview
The usage-limits chip shown in the app chrome: per-engine quota meters, freshness/staleness rules for the figures, and the small logo components it uses. Pure view-model math lives in `limitsView.ts`; `LimitsChip.tsx` is the polling, stateful UI.

## Interface
- `LimitsChip()` [LimitsChip.tsx:LimitsChip]
- `LimitsMark()`, `ClaudeCodeLogo()` [LimitsLogo.tsx]
- `LIMIT_HOT`, `Meter`, `WindowMeter`, `MeterGroup`, `live()`, `groupsOf()`, `fullestWindow()`, `closestEngine()`, `statusOf()`, `minutesBetween()`, `wholePct()`, `pctText()`, `leftPercent()`, `CODEX_BLOCKS`, `blocksUsed()`, `TIME_AT_END_FROM`, `timeAtEnd()`, `isHot()`, `planName()`, `keepOrder()`, `readWhileRunning()`, `AGE_TAG_MINUTES`, `freshness()`, `fillWidth()`, `LimitsLook`, `LimitsPrefs`, `DEFAULT_LIMITS_PREFS`, `readLimitsPrefs()`, `writeLimitsPrefs()` [limitsView.ts]

## Invariants
- Amber threshold is 80; never red — "a full window is waiting for its reset, not broken" [limitsView.ts:LIMIT_HOT]
- `wholePct`: values in (0,1) round up to 1, values in (99,100) round down to 99 [limitsView.ts:wholePct]
- `pctText` renders values in (0,1) as the literal string `'<1'` [limitsView.ts:pctText]
- `blocksUsed`: `used<=0`→0, `used>=100`→`CODEX_BLOCKS`(20), otherwise clamped to `[1, 19]` [limitsView.ts:blocksUsed]
- `fillWidth`: any use above 0 shows at least 2px [limitsView.ts:fillWidth]
- `fullestWindow` only considers `state === 'ok'` live windows, ties broken by soonest `resetsAt` [limitsView.ts:fullestWindow]
- `closestEngine` excludes engines with `failed === true` [limitsView.ts:closestEngine]
- `statusOf`: `'reached'` if any live window's `wholePct>=100`, `'near'` if `isHot`, else `null` [limitsView.ts:statusOf]
- `minutesBetween` is always `>= 1` [limitsView.ts:minutesBetween]
- `readWhileRunning` is true only when `source === 'grok-log'` [limitsView.ts:readWhileRunning]
- `keepOrder`: already-placed engines retain position; new `ok` engines are appended sorted by `usedPercent` desc [limitsView.ts:keepOrder]
- `freshness` only considers `ok`, non-`failed`, non-`readWhileRunning` engines within `AGE_TAG_MINUTES` (15) [limitsView.ts:freshness]
- `LimitsChip`'s `LOADING_ENGINES` excludes `'opencode'` ("OpenCode never has any") [LimitsChip.tsx:LOADING_ENGINES]
- The Check Now button stays in the "turning" state at least `MIN_TURN_MS` (500ms) even if the cached answer returns instantly [LimitsChip.tsx:MIN_TURN_MS]
- A window whose `resetsAt` has passed drops its number and bar entirely [LimitsChip.tsx:VendorMeter]
- Explicit data-flow note in code: "no credential reaches this side: only the plan's name does" [LimitsChip.tsx]

## Side Effects
- `window.cth.usageLimits({ fresh })` IPC call [LimitsChip.tsx:useLimits.read]
- `window.cth.hiveRegistry()` IPC call [LimitsChip.tsx:useAgentName]
- `setInterval(..., 60000)` poll with cleanup [LimitsChip.tsx:useLimits useEffect]
- `window.addEventListener('storage', ...)` for cross-window prefs sync [LimitsChip.tsx]
- `setInterval(..., 30000)` clock; `keydown`/`mousedown`/`resize` listeners with cleanup [LimitsChip.tsx]
- `document.createElement('style')` injected once into `document.head` (`#cth-limits-style`) [LimitsChip.tsx]
- `localStorage` get/set of `'cth.limits.prefs'`, wrapped in try/catch [limitsView.ts:readLimitsPrefs, writeLimitsPrefs]

## Verification
- Run: `npm run test:focused`
