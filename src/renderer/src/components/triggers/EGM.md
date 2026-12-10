# triggers

## Overview
Trigger configuration UI (context-based auto-compact, scheduled missions, inbound webhooks) plus the trigger-history tab and the shared form widgets (pickers, schedule editors, JSON editor) they're built from.

## Interface
- `ContextSection({ onSummary? })` [ContextSection.tsx]
- `JsonEditor({ value, onChange })` [JsonEditor.tsx]
- `SchedulesSection({ onSummary? })` [SchedulesSection.tsx]
- `TriggerHistoryTab()` [TriggerHistoryTab.tsx]
- `TriggersTab()` [TriggersTab.tsx]
- `WebhooksSection({ onSummary? })` [WebhooksSection.tsx]
- `getContextTrigger()`, `setContextTrigger(cfg)`, `listWebhooks()`, `saveWebhooks(list)`, `deleteWebhook(id)`, `webhooksStatus()`, `generateWebhookSecret()`, `newWebhook(secret, index)` [api.ts]
- `ReceiverAgent`, `ReceiverOption`, `ReceiverWords`, `receiverWords(t)`, `receiverAgents(agents)`, `receiverOptions(agents, orchestrator, words, choices?)`, `receiverShown(value, options, fallback)`, `tempReceiverLabel(value, agents, words)`, `receiverLabel(value, options)` [receiverOptions.ts]
- Shared widgets: `Muted`, `Hint`, `Chip`, `Callout`, `Toggle`, `MiniButton`, `Select`, `Field`, `Scroll`, `TriggerCard`, `SubCard`, `SubHeader`, `ModePicker`, `INTERVAL_OPTS`, `fmtInterval(ms)`, `IntervalPicker`, `PctField`, `SecretField`, `WeeklyDraft`, `DEFAULT_WEEKLY`, `weeklyIsUsable(w)`, `WeeklyPicker`, `SchedulePicker`, `weeklyDraft(w)` [ui.tsx]

## Invariants
- A weekly schedule with no days picked can never be saved — gated by `weeklyIsUsable` before both the add and per-row save buttons [SchedulesSection.tsx, ui.tsx:weeklyIsUsable]
- Switching a mission back to interval mode requires sending `weekly: undefined` explicitly, since the backend merges by id/spreads and an omitted key would leave the old schedule in place [SchedulesSection.tsx]
- A mission cannot be added/saved with an empty trimmed label or body [SchedulesSection.tsx:add, save]
- A webhook schema is never persisted if it fails to `JSON.parse` [WebhooksSection.tsx:saveSchema]
- Webhook save adopts whatever canonical list main returns (main sanitizes and will not enable a secretless endpoint) rather than assuming the local write was accepted as-is [WebhooksSection.tsx:apply]
- An unconditional adopt of the polled webhook list is skipped whenever a local edit may be in progress (`webhookTriggers.length === 0` guard) to avoid clobbering a concurrent edit [WebhooksSection.tsx]
- A closed webhook row always clears its revealed secret, schema panel, and delete confirmation [WebhooksSection.tsx]
- `TriggerHistoryTab` groups rows by `correlationId` when present, else by the row's own id (so an uncorrelated row is its own one-sided exchange); pending exchanges always sort to the top, otherwise newest-first [TriggerHistoryTab.tsx]
- `setContextTrigger` refuses to save after a prior read failure until a new read succeeds, and serializes concurrent saves so only the newest queued config is sent [api.ts:setContextTrigger]
- Every newly minted webhook (`newWebhook`) starts `enabled: false` and `guardrails: true` [api.ts:newWebhook]
- `receiverAgents` excludes the orchestrator, archived agents, and the send-only assistant from the receiver list [receiverOptions.ts:receiverAgents]
- `IntervalPicker`/`PctField` clamp their numeric input to `[minMs,maxMs]` / `[0,100]`; `fmtInterval` renders non-finite or non-positive ms as `'off'` [ui.tsx]

## Side Effects
- `window.cth.getContextTrigger/setContextTrigger/listWebhooks/saveWebhooks/deleteWebhook/webhooksStatus/generateWebhookSecret` IPC calls, plus `console.warn` on read/save failure [api.ts]
- `crypto.getRandomValues` for a local fallback webhook secret [api.ts:localSecret]
- Debounced config write via `setTimeout` (`WRITE_DEBOUNCE_MS = 400`) [ContextSection.tsx]
- `window.cth.saveMissions/listMissions/onMissionsUpdated` IPC calls [SchedulesSection.tsx]
- `window.setInterval(poll, 5000)` webhook status polling, cleared on unmount [WebhooksSection.tsx]
- `window.cth.copyToClipboard` for secrets/URLs [WebhooksSection.tsx]
- `window.cth.getConfig()` to read the webhook default responder agent [TriggerHistoryTab.tsx:useWebhookDefault]

## Verification
- Run: `npm run test:focused`
