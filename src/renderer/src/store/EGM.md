# store

## Overview
The renderer's single zustand store (`store.ts`) and its satellite modules: slice-memoized agent lookups, the boot-settle gate, app/harness config and model-catalog helpers, focus-mode (fullscreen) targeting rules, a demo mock-event loop, open-question tracking, and roster-source resolution (file vs. localStorage).

## Interface
- `ToolKind`, `StationKind`, `BlockReason`, `Agent`, `FeedEntry`, `QueuedMessage`, `QueuedStuck`, `SidebarTab`, `GodStatus`, `useStore` (zustand store with actions: `bumpToolCount`, `setGodStatus`, `select`, `updateAgent`, `syncDescriptionsFromRoles`, `renameAgent`, `setAgentNote`, `pushFeed`, `addAgent`, `removeAgent`, `archiveAgent`, `removeArchivedAgent`, `retireRestorable`, `removeRestorableAgent`, `reorderAgents`, `requestCommandCenterTab`, `openTaskDetail`, `closeTaskDetail`, `requestDispatchSeed`, `setAnswerDraft`, `setAnswerPicks`, `setDraft`, `setHasOpenAiKey`, `setAvatars`, `setWebhookTriggers`, `enqueueMessage`, `noteHumanSend`, `settleHumanSend`, `removeQueuedMessage`, `withdrawQueuedMessage`, `updateQueuedMessage`, `setQueuedMessageEditing/Stuck/Behind/Typing`, `setQueueDraft`, `releaseQueuedMessage`, `clearQueue`, `setAddAgentOpen`, `enqueuePendingHires`, `finishPendingHire`, `clearPendingHires`, `setFullscreen`, `refocusFullscreen`, `restoreFocusMode`, `openFileInIde`, `setIdeOpen`, `openProjectInIde`, `setIdeInitialFile`, `setSidebarWidth`, `setSidebarTab`, `reconcileWithLivePtys`), `selectedAgent(s)`, `triggerHistoryVisible(s)` [store.ts]
- `refreshTaskLedger()`, `readTaskLedger()`, `useTaskLedger(pollMs?)`, `tasksOf(tasks, assignee)`, `ticketOf(tasks, assignee)`, `resetTaskLedgerForTests()` [taskLedger.ts]
- `agentIn(agents, id)`, `useAgent(id)` [useAgent.ts]
- `agentSliceHook<K>(fields)`, `AgentSlice<K>` [agentSlices.ts]
- `markReconciled()`, `markBootShellMounted()`, `skipBootWait()`, `BootGateView`, `useBootGate(report)`, `useBootSettled()`, `_resetBootGateForTests()` [bootGate.ts]
- `AGENT_PROVIDER_PRESETS`, `providerPreset`, `inferAgentProvider`, `isClaudeProvider`, `AgentProvider`, `ScheduledMission`, `CircuitBreakerConfig`, `KnowledgeGraphConfig`, `HarnessConfig`, `ASSISTANT_MODEL`, `ModelOption`, `CatalogModel`, `ModelCatalog`, `mergeCatalogModels`, `applyRemoteModelCatalog`, `MODEL_CATALOG_EVENT`, `refreshModelCatalog(force)`, `runningAppVersion()`, `modelsForProviderAtVersion`, `tokenizeCommand`, `catalogProviders()`, `modelWord`, `modelsForProvider`, `agentModels()`, `modelProvidersForAgent(isGod)`, `onboardingEngineChoices()`, `encodeProviderModel`, `decodeProviderModel`, `buildSpawnCommand` [config.ts]
- `FocusCandidate`, `refocusAfterRemoval`, `focusOnLoad`, `restoreFocus` [focusMode.ts]
- `startMockLoop()`, `stopMockLoop()` [mockEvents.ts]
- `openQuestions` (singleton `OpenQuestionTracker`), `useQuestionOpen(agentId)` [openQuestions.ts]
- `RosterCounts`, `RosterSourceInput`, `RosterSource`, `chooseRosterSource({ fileRoster, currentHome, storedHome })` [rosterSource.ts]

## Invariants
- `enqueueMessage` allows only one pending compact command and one pending inbox nudge per agent at a time [store.ts:enqueueMessage]
- `addAgent` is idempotent by id ("never render a duplicate card") and always inserts the god agent at the head of the roster [store.ts:addAgent]
- An agent id is active xor archived: archiving removes it from the restorable list [store.ts:archiveAgent, retireRestorable]
- `updateAgent` only persists durable fields (outside `VOLATILE_AGENT_FIELDS`) to localStorage/roster file [store.ts:updateAgent]
- `ticketOf` orders doing before blocked before todo, and never returns a done task [taskLedger.ts:ticketOf]
- `refreshTaskLedger` is single-flight — concurrent callers share one in-flight read [taskLedger.ts:refreshTaskLedger]
- `agentIn`'s lookup index is memoized per roster array reference (`WeakMap`) to avoid an O(N) `find` per row per store write [useAgent.ts:agentIn]
- Once the boot-settle latch is true, it stays true forever (one-way latch); `latestOnboarding === undefined` is treated as "not decided yet" and must not latch settled [bootGate.ts]
- `buildSpawnCommand` keeps `config.defaultCommand` for Claude only when it still serves the preset, else falls back to the preset's default [config.ts:buildSpawnCommand]
- `decodeProviderModel` returns `null` for a malformed value or an unknown provider id [config.ts:decodeProviderModel]
- `restoreFocus` only resolves onto an agent that has a `ptyId` (a live terminal); never onto a ptyId-less agent [focusMode.ts:restoreFocus]
- `startMockLoop` only steps mock agents (no `ptyId`); a `'blocked'` mock agent never auto-transitions; the loop is idempotent while already running [mockEvents.ts]
- `chooseRosterSource`: an empty/absent file roster never wins over a populated localStorage roster from the same hive; the localStorage fallback is used only when the stored/current home match or either is unset [rosterSource.ts:chooseRosterSource]

## Side Effects
- `window.cth.rosterWrite`/roster-file writes, a `beforeunload` listener flushing the roster, and `localStorage` persistence of agents/archived/restorable/queues/sent-log [store.ts]
- `window.cth.withdrawPtySubmit`, `window.cth.historyAdd`, `window.cth.wakeAgent`, `window.cth.hiveRenameAgent` IPC calls [store.ts]
- Module-load IIFEs call `window.cth?.rosterReadSync?.()` / `harnessHomeSync?.()` synchronously [store.ts]
- `taskLedger.ts` calls `window.cth.hiveTasksSince`/`hiveTasks` IPC and runs a polling `setInterval` [taskLedger.ts]
- `config.ts`: module-load call to `refreshModelCatalog()`, which calls `globalThis.cth.modelCatalog(force)` and dispatches `window.dispatchEvent(new CustomEvent(MODEL_CATALOG_EVENT))` on change [config.ts]
- `bootGate.ts`: `noteSplashFact('roster')` on reconcile; a `setInterval(emit, 250)` while not yet settled [bootGate.ts]
- `mockEvents.ts`: `window.setInterval`/`clearInterval` driving the demo loop; dispatches `window.CustomEvent('cth:demo-handoff')` [mockEvents.ts]

## Verification
- Run: `npm run test:focused`
