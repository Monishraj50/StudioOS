# terminal

## Overview
Arabic/RTL terminal-rendering support: character-joining ranges for bidi shaping, the enable/override setting, a live DOM spacing fix, and the hook that notifies open terminals when the setting changes.

## Interface
- `isArabicCp(cp)`, `arabicJoinRanges(text)` [arabicJoiner.ts]
- `isArabicTerminalEnabled()`, `isArabicTerminalFollowingLanguage()`, `setArabicTerminalEnabled(next)`, `clearArabicTerminalOverride()` [arabicSetting.ts]
- `attachArabicSpacingFix(host)` [arabicSpacingFix.ts]
- `useArabicTerminalSync()` [useArabicTerminalSync.ts]

## Invariants
- `arabicJoinRanges`'s range extends only as far as the last Arabic character, so trailing punctuation stays outside it [arabicJoiner.ts:arabicJoinRanges]
- `isArabicTerminalEnabled` returns `override ?? languageDefault()` — an explicit stored override takes precedence over the app-language default, and "outlives a language switch in both directions" [arabicSetting.ts:isArabicTerminalEnabled]
- `useArabicTerminalSync` skips notifying on the first run (`if (last.current === null) { last.current = want; return; }`) [useArabicTerminalSync.ts:useArabicTerminalSync]

## Side Effects
- `window.localStorage` get/set/remove of the override key, wrapped in try/catch [arabicSetting.ts]
- `MutationObserver` on `host` (subtree/childList/characterData) mutating `style.letterSpacing = 'normal'` on matching spans [arabicSpacingFix.ts:attachArabicSpacingFix]
- `notifyArabicTerminalChangeAll()` call when the computed setting changes across renders [useArabicTerminalSync.ts:useArabicTerminalSync]

## Verification
- Run: `npm run test:focused`
