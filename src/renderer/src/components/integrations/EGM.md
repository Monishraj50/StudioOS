# integrations (components)

## Overview
The in-app Integrations hub UI: the full-screen integrations screen, its per-item routing/filtering model, the recent-activity viewer, brand/service logo rendering, and a small in-memory test-result store. (Distinct from the top-level `renderer/src/integrations` registry client it consumes.)

## Interface
- `IntegrationActivity({ activityKey })` [IntegrationActivity.tsx]
- `IntegrationsScreen({ config })` [IntegrationsScreen.tsx]
- `ServiceLogoId`, `SERVICE_LOGO_IDS`, `serviceLogoLabel(id)`, `logoIdFor(x)`, `SERVICE_LOGO_CSS`, `ServiceLogo({ id, size, title })` [ServiceLogo.tsx]
- `HubTab`, `ServiceKind`, `KindFilter`, `serviceKind(id)`, `kindShown(kind, filter)`, `workingFirst(rows)`, `connectNeeds(d)`, `keepsTokenWord(templateId)`, `githubRecords(records)`, `GITHUB_EVENT_WORD`, `githubEventsOn`, `githubEventsAfter(events, event, on)` [integrationsHub.ts]
- `IntegrationGroup`, item-key constants/builders, `ItemRef`, `itemRef(key)`, `LookTone`, Slack/webhook/connection/key status mappers (`slackCode`, `SLACK_TONE`, `slackNeedsLook`, `HookCode`, `HOOK_TONE`, `hookNeedsLook`, `ConnCode`, `connCode`, `CONN_TONE`, `connNeedsLook`, `KeyCode`, `KEY_TONE`), `matchesQuery(query, words)`, `pickItem(asked, current, keys, needsLook)` [integrationsModel.ts]
- `INTEGRATIONS_EVENT`, `openIntegrations(item?)`, `peekWantedIntegration()`, `takeWantedIntegration()` [integrationsNav.ts]
- `recordConnTest(id, r)`, `useConnTests()` [integrationsStore.ts]
- `SIMPLE_ICONS_VERSION`, `BrandMarkId`, `BrandMark`, `BRAND_MARKS` [serviceLogoMarks.ts]

## Invariants
- `IntegrationActivity` shows "Nothing yet" on any read failure and never renders a field that could carry a key, token, or message body [IntegrationActivity.tsx]
- Activity items are always sorted newest-first [IntegrationActivity.tsx]
- `ServiceLogo`'s `BRAND_MARKS` record type is exhaustive over non-generic `ServiceLogoId`, so a brand id added without a mark fails the typecheck rather than drawing an empty tile [ServiceLogo.tsx]
- `logoIdFor` checks Confluence's pattern before Jira's, since both live on `atlassian.net` and only Confluence's path has `/wiki` [ServiceLogo.tsx]
- `githubRecords` returns at most one API record and one Git record — "One GitHub: one row, one credential" [integrationsHub.ts:githubRecords]
- `pickItem`'s precedence is fixed: the one asked for, else the one already shown (if it still exists), else the first needing a look, else the first row; an item being added (`new:...`) always exists while open [integrationsModel.ts:pickItem]
- `recordConnTest` stores only `{ ok, status, error }` — never a key/secret value [integrationsStore.ts:recordConnTest]
- `IntegrationsScreen`: nothing saves as you type/click — edits stage into a draft and only the footer's Save commits it; Discard resets the draft [IntegrationsScreen.tsx]
- `IntegrationsScreen`'s Slack row is "connected" based on committed config (`slackEnabled === true || !!slackBotToken`), never the in-progress draft, so typing a token doesn't move the row under the user [IntegrationsScreen.tsx]
- Webhooks only ever bring work in (`hookPart = kindFilter !== 'use'`) [IntegrationsScreen.tsx]

## Side Effects
- `window.cth.integrationsActivity(activityKey)` IPC read [IntegrationActivity.tsx]
- Module-level: injects a `<style id="service-logo-style">` into `document.head` once [ServiceLogo.tsx]
- `openIntegrations` mutates a module-level `wanted` variable and dispatches `window.dispatchEvent(new CustomEvent(INTEGRATIONS_EVENT, ...))` [integrationsNav.ts]
- `recordConnTest` mutates a module-level `tests` record and notifies subscribers [integrationsStore.ts]
- `IntegrationsScreen`: `window.cth.slackStatus()` polled every 5s; `integrationsClient.list()/listTemplates()`, `window.cth.providerKeyHas(...)` per backend, `window.cth.customSecretList()` on mount; `draft.commit(...)` calling `window.cth.updateConfig` on Save; `integrationsClient.remove(...)` on GitHub disconnect; a global leave-guard registered via `setLeaveGuard` [IntegrationsScreen.tsx]

## Verification
- Run: `npm run test:focused`
