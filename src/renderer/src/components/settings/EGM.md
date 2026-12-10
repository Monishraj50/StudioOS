# settings

## Overview
The Settings modal's section components and their shared drafting infrastructure: a staged-draft store that batches every change behind one Save button, chrome/primitives shared by all sections, and the sections themselves (connections/Slack, inbound webhooks, provider keys/secrets, service connections, auth-form helpers, classic-theme chrome).

## Interface
- `SettingsFrameProvider`, `useSettingsDraft()`, `useConfigValue(config, key, fallback)`, `CollapsibleSection`, `CollapsibleSectionProps`, `InfoTip` [SettingsFrame.tsx]
- `ApiAuthMode`, `ApiAuth`, `API_AUTH_MODES`, `apiAuthPreview(auth)`, `validateApiAuth(auth)` [apiAuthForm.ts]
- `classicInput`, `classicMonoInput`, `classicTextarea`, `classicCodeBox`, `classicLabel`, `OnOff`, `Tag`, `ClassicTone`, `ToneDot`, `ClassicNotice`, `useEscapeToClose`, `ClassicSheet`, `CloseButton` [classicBits.tsx]
- `SettingsChrome`, `settingsKit` [classicChrome.ts]
- `DraftTask`, `DraftCommitResult`, `SettingsDraft`, `createSettingsDraft()`, `COLLAPSE_STORE_PREFIX` [draftStore.ts]
- `LeaveGuard`, `setLeaveGuard(next)`, `guardedLeave(proceed)` [leaveGuard.ts]
- `Disclosure`, `FieldRow`, `AgentPicker`, `monoInput` [primitives.tsx]
- `PROVIDER_KEY_BACKENDS`, `keyTaskId(backend)`, `KeyEdit`, `KeyBroker`, `editFor(text)`, `keyTask(backend, edit, broker, done)` [providerKeys.ts]
- `CodexMemorySwitches({ config })` [CodexMemorySwitches.tsx]
- `applySlack()`, `stageSlack(draft, p)`, `useSlackView(config, live)`, `SlackSwitch`, `SlackPostSwitch`, `SlackSetup`, `SlackWhoAnswers` [ConnectionsSection.tsx]
- `sourceOf(w)`, `WEBHOOKS_TASK`, `InboundHooks`, `useInboundHooks(config)`, `WebhookSetup`, `WebhookSwitch`, `WebhookWhoAnswers`, `AddInboundSheet`, `DeleteControl` [InboundIntegrations.tsx]
- `ProviderKeySetup`, `CustomSecretSetup`, `AddSecretSetup` [KeysSecretsSection.tsx]
- `connTaskId(id)`, `connRemoveTaskId(id)`, `connUsable(r)`, `isGitTemplate(x)`, `templateName(t, x)`, `useFmtTest()`, `ConnectionDraft`, `useConnectionDraft(...)`, `ConnectionSetup` [ServiceConnections.tsx]

## Invariants
- `useSettingsDraft` is `null` "when the section is drawn outside Settings (a sheet that reuses it)" [SettingsFrame.tsx]
- `useConfigValue`'s setter writes directly via `window.cth.updateConfig` only when there is no draft context; otherwise it stages the value and unstages it once it matches the on-disk value again [SettingsFrame.tsx:useConfigValue]
- Explicit comment: "Never call `window.cth.updateConfig` from a section" [SettingsFrame.tsx]
- `apiAuthPreview` takes no secret value by design, so it can never put a key on screen [apiAuthForm.ts]
- `validateApiAuth` checks the header name against `HEADER_NAME_RE` before validating prefix/query/basic [apiAuthForm.ts:validateApiAuth]
- There is deliberately only one save button that commits every staged change at once — "no turn on, no turn off, no save individually" [draftStore.ts]
- `commit` keeps fields/tasks changed again while a save is in flight, since the save did not carry the new value [draftStore.ts:commit]
- `stage`/`unstage` are no-ops on an empty patch / a miss, respectively, and skip notifying listeners [draftStore.ts]
- `draftStore.ts` is import-free on purpose so a non-React test harness can load and run it [draftStore.ts]
- `leaveGuard.ts`: only one guard registered at a time ("one section is on show"); an unregister only clears the guard if it is still the one registered; `guardedLeave` defers to the guard's own return value [leaveGuard.ts]
- `providerKeys.ts`'s broker is write-only: only "set or not" ever comes back, never the key itself; `keyTask` throws on a refused key so the draft keeps the task and the footer can report the failure [providerKeys.ts]
- `CodexMemorySwitches` renders nothing when there are no Codex-provider agents [CodexMemorySwitches.tsx]
- `applySlack` stops the bridge (`slackStop`) before writing config whenever it is running or being turned off, and reports (never silently drops) missing-required-field errors [ConnectionsSection.tsx:applySlack]
- `useInboundHooks`'s staged webhook copy is discarded if the `'webhooks:save'` draft task is lost, and a save never overwrites a copy marked stale by a concurrent `webhooks:changed` [InboundIntegrations.tsx:useInboundHooks]
- `useConnectionDraft`'s new-record id allocator always takes the first unused id (never a collision, since the id doubles as the secret handle); duplicate ids for new records and a second git connection on the same host are both rejected before save [ServiceConnections.tsx:useConnectionDraft]
- A secret reference (`secretRef`) is only ever recorded when the chosen auth type needs one [ServiceConnections.tsx:useConnectionDraft:recordOf]

## Side Effects
- `window.cth.updateConfig` IPC writes (direct or staged-then-committed) throughout the frame and sections [SettingsFrame.tsx, draftStore.ts:commit]
- `localStorage` get/set of `COLLAPSE_STORE_PREFIX + id` for section open/closed state [SettingsFrame.tsx]
- `window.cth.slackStop/slackSetConfig/slackStart/slackStatus/slackTest/copyToClipboard` IPC calls [ConnectionsSection.tsx]
- `window.setInterval(tick, 2000)` polling `webhooksStatus()`; `window.cth.telegramSetWebhook` retried up to 5 times; `generateWebhookSecret()`; `window.cth.copyToClipboard` [InboundIntegrations.tsx:useInboundHooks]
- `window.cth.providerKeySet/providerKeyClear`, `window.cth.customSecretSet/customSecretRemove` IPC calls, staged as draft tasks [KeysSecretsSection.tsx]
- `integrationsClient.save/remove/test/testDraft` calls, and `window.cth.openExternal` for template docs [ServiceConnections.tsx:useConnectionDraft, ConnectionSetup]
- `window.cth.setAgentCodexMemory(agentId, next)` applied immediately on click, not staged [CodexMemorySwitches.tsx:flip]

## Verification
- Run: `npm run test:focused`
