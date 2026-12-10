# design

## Overview
Design-system primitives: the seasonal-theme flag, light/dark app theme, surface/ANSI color derivation from CSS custom properties, static design tokens, and native window-chrome (traffic-light/bar) synchronization.

## Interface
- `Season`, `SEASONS`, `DEFAULT_SEASON`, `normalizeSeason`, `currentSeason`, `setSeason`, `subscribeSeason`, `useSeason` [season.ts]
- `Surface`, `readSurface`, `AnsiSet`, `ansiFor`, `ansiForProvider`, `xtermTheme`, `readTokens` [surfaceTheme.ts]
- `AppTheme`, `appTheme`, `setAppTheme`, `adoptAppTheme`, `toggleAppTheme`, `useAppTheme` [theme.ts]
- `colors`, `space`, `type`, `tileSize`, `AccentColorName`, `accentByName`, `accentLightByName`, `hex` [tokens.ts]
- `OWN_FRAME`, `pickBar`, `syncWindowControls`, `startWindowControls`, `windowBandRef`, `windowBarRef`, `windowBarsMounted`, `onWindowBars` [windowChrome.ts]

## Invariants
- `normalizeSeason` only accepts `'none'|'halloween'`, else falls back to `DEFAULT_SEASON` [season.ts:normalizeSeason]
- `setSeason` is a no-op if `next === current` [season.ts:setSeason]
- `AppTheme` is restricted to `'dark'|'light'`; any invalid/absent stored value falls back to `'light'` [theme.ts:load]
- `setAppTheme` is a no-op if `next === current` [theme.ts:setAppTheme]
- `adoptAppTheme` is a no-op if `next === current` and, per comment, must never write the adopted value back to `localStorage` [theme.ts:adoptAppTheme]
- `syncNow` (window chrome) applies the control style only if `color`/`symbolColor` are non-null and `24 <= height <= 64`, and only calls `setControls` when the computed key differs from the last-applied key [windowChrome.ts:syncNow]

## Side Effects
- `document.documentElement.dataset.cthSeason` write on load/`setSeason` plus `localStorage` get/set of `'cth.season.v2'` [season.ts]
- `document.documentElement.dataset.cthTheme` write on load/set/adopt; `localStorage` get/set of `'cth.theme'`, legacy key `'cth.ptyTheme'` read [theme.ts]
- `getComputedStyle(document.documentElement)` read [surfaceTheme.ts:readTokens]
- A hidden `<span>` probe is appended to and removed from `document.body` [windowChrome.ts:resolveColor]
- `window.cth.windowChrome.setControls(...)` IPC call [windowChrome.ts:syncNow]
- `document.documentElement` gets class `'cth-own-frame'`; a `MutationObserver` and a `resize` listener are registered [windowChrome.ts:startWindowControls]

## Verification
- Run: `npm run test:focused`
