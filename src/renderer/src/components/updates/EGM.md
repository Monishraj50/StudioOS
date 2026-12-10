# updates

## Overview
Single hook powering the app-update section of Settings: current update status, and the actions to check again or open the release page.

## Interface
- `UpdatesView { headline, detail, button, tone, busy }` [updates/useUpdatesSection.ts:UpdatesView]
- `UpdatesSectionState { view, run, checkAgain, checkAgainLabel, busy, notes, state, version }`, `useUpdatesSection(): UpdatesSectionState` [updates/useUpdatesSection.ts]

## Invariants
- `'idle'` ("nothing has been asked yet") is explicitly distinguished from `'not-available'` ("we asked, you are current") [updates/useUpdatesSection.ts:UpdatesSectionState.state]
- `run()` is a no-op when `shared.action === 'none'` or a request is already in flight (`busy`) [updates/useUpdatesSection.ts:run]
- `checkAgain()` is a no-op while `busy` [updates/useUpdatesSection.ts:checkAgain]
- `checkAgain` is only exposed when `secondaryUpdateAction(status) === 'check'` [updates/useUpdatesSection.ts:checkAgain returned]

## Side Effects
- `window.cth.onUpdateStatus` subscription plus `window.cth.updateCurrent()` IPC call on mount, unsubscribed on cleanup [updates/useUpdatesSection.ts:useEffect]
- `window.cth.updateCheckNow()` / `window.cth.updateOpenRelease(...)` IPC calls [updates/useUpdatesSection.ts:run]
- `window.cth.updateCheckNow()` IPC call [updates/useUpdatesSection.ts:checkAgain]

## Verification
- Run: `npm run test:focused`
