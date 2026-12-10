# src (renderer)

## Overview
Entry-point layer of the Electron renderer process. `main.tsx` bootstraps the DOM root, boot splash, crash recovery, and auxiliary React roots (recovery/integrity notices, seasonal layer); `App.tsx` is the top-level component owning boot/onboarding/hive-selection gating, global config load, theme, focus mode, and the live-agent reconciliation loop. All feature code lives in the 11 child directories below.

## Interface
- `App()` — top-level component; renders `BootHold` while config is null, `OnboardingWizard` while `!config.onboardingComplete`, `HivePicker` while hive not opened, otherwise the main agent/command-center UI [App.tsx:App]
- `BootOverlay({ onboardingComplete })`, `BootClock()`, `BootHold()` — boot-sequence gating components, `BootOverlay` unmounts once `gate.settled` is true [App.tsx:BootOverlay]
- `toggleFocusMode()` — exits focus mode if `fullscreenAgentId` is set, else focuses `selectedId`, else a god agent with a ptyId, else any agent with a ptyId [App.tsx:toggleFocusMode]
- `ExpandGlyph()`, `CollapseGlyph()`, `GearGlyph()`, `TOP_BUTTON`, `RECONNECTING`, `OfficeFloor` (lazy-loaded) — chrome glyphs and the lazily-imported Pixi/WebGL office-floor component [App.tsx:OfficeFloor]
- `RootBoundary({ children })` — error-boundary wrapper used only in `main.tsx`'s render tree [main.tsx:RootBoundary]
- `main.tsx` has no other exported symbols; it is an entry script run for its side effects

## Subdirectories & Boundaries
- `components`: [./components/EGM.md](./components/EGM.md) — main UI layer (agent cards/strip/detail, command-center tabs, terminal pool, settings/onboarding, file/git/editor tooling) plus 9 sub-packages
- `design`: [./design/EGM.md](./design/EGM.md)
- `hooks`: [./hooks/EGM.md](./hooks/EGM.md)
- `i18n`: [./i18n/EGM.md](./i18n/EGM.md)
- `ide`: [./ide/EGM.md](./ide/EGM.md)
- `integrations`: [./integrations/EGM.md](./integrations/EGM.md)
- `markdown`: [./markdown/EGM.md](./markdown/EGM.md)
- `realtime`: [./realtime/EGM.md](./realtime/EGM.md)
- `scene` (and `scene/office`): [./scene/EGM.md](./scene/EGM.md)
- `store`: [./store/EGM.md](./store/EGM.md)
- `terminal`: [./terminal/EGM.md](./terminal/EGM.md)

## Invariants
- `App()` gates its three top-level screens strictly in order: config null -> onboarding incomplete -> hive not opened -> main UI [App.tsx:App]
- The mock/demo agent loop only runs when `config?.onboardingComplete` is true, and only starts when `DEMO || !hasLive`, else it is stopped [App.tsx:338-349]
- `main.tsx` throws `new Error('No root element')` if the `#root` DOM node is missing before mounting [main.tsx:40]
- `OfficeFloor`'s Pixi/WebGL import is lazy specifically so Pixi stays out of first paint [App.tsx:51-56]

## Side Effects
- `main.tsx` performs direct DOM mutation before React mounts: injects a favicon `<link>`, replaces the splash mark image, queries `#cth-splash`/`#root`, calls `holdBootSplash()` and `crashReloadAtBoot()`, and creates two extra `createRoot` React trees appended to `document.body` for `RecoveryNotice`/`IntegrityBanner` and `HalloweenLayer` [main.tsx:holdBootSplash, main.tsx:createRoot]
- `App.tsx` registers numerous `window.cth.*` IPC listeners on mount (`onConfigChanged`, `onCloseRequested`, `onFloorPickerOpen`, `onHireImport`, `onHireError`, `onTerminalProbe`) and calls `window.cth.getConfig()`, `window.cth.realtimeHasOpenAiKey()`, `window.cth.drainPendingHires()`, `window.cth.reportFloorState(...)`, `window.cth.hiveEndedAgents()`, `window.cth.listPtys()` [App.tsx:226-368]
- `App.tsx` mutates global store state via `useStore.getState().setAvatars/setWebhookTriggers/setHasOpenAiKey/reconcileWithLivePtys/restoreFocusMode` and subscribes/unsubscribes `useStore.subscribe(evaluate)` [App.tsx:238-383]
- `App.tsx` reads/writes `localStorage` key `cth.skipHivePickerOnce` and calls `markHiveOpen(hiveOpened)` [App.tsx:183-190]
- `App.tsx` registers `window.addEventListener('resize', onResize)` and two custom-event listeners (`cth:open-settings`, integrations event), all removed on cleanup [App.tsx:215-390]
- `App.tsx` calls `window.cth.updateConfig({ terminalTheme })` and `notifyThemeChangeAll(...)` on theme flip, and `window.cth.cancelClose()`/`confirmClose()` from the quit-warning modal [App.tsx:165-170, 617-620]

## Verification
- Run: `npm run test:focused` (from `/Users/monish/Documents/StudioOS/app`; repo has no `npm test` script)
