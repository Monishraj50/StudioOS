# hooks

## Overview
Core agent-lifecycle logic for the renderer: message-queue delivery rules (`queueDelivery.ts`), archived-agent reopen/respawn (`reopenAgent.ts`, `respawnAgent.ts`), the restore-on-boot gate (`restoreGate.ts`, `useRestoreTeam.ts`), the PTY output parser that drives agent status (`usePtyParser.ts`), and the single largest hook in the renderer, `useHive.ts`, which owns most of the agent/PTY/queue orchestration loop.

## Interface
- `deliverWithAcknowledgement`, `provedByAgent`, `STUCK_MAX_AUTO_PRESSES`, `stuckHeadAction`, `canDeliverToAgent`, `statusAfterDelivery`, `statusWhenBreakerClears`, `DeliveryGateMessage`, `checkPrecondition`, `MID_TURN_INPUT_PROVIDERS`, `takesInputMidTurn`, `canSendNowMidTurn`, `FORCE_COMPACT_AFTER_MS`, `FORCE_COMPACT_PROVIDERS`, `FORCE_COMPACT_CARRY_ON`, `forceCompactDue`, `promptSeenSince`, `stuckHeadsReleasedBy` [queueDelivery.ts]
- `ReopenOutcome`, `ReopenDeps`, `reopenInFlight()`, `reopenArchivedAgent(a, deps)` [reopenAgent.ts]
- `RespawnableAgent`, `RespawnRecipe`, `RespawnSpawnOptions`, `RespawnDeps`, `RespawnResult`, `respawnAgent(agent, recipe, deps, opts?)`, `rendererRespawnDeps` [respawnAgent.ts]
- `GateableAgent`, `RestoreSplit<T>`, `splitRestorable(restorable, endedInLastSession)`, `RetiredLists<T>`, `retireRestorableLists(restorable, archived, ids, normalize)` [restoreGate.ts]
- `StartedCard`, `rowIsDown(a)`, `startedRowPatch(a, rec)` [startedRow.ts]
- `FolderFinding`, `useFolderCheck(path)` [useFolderCheck.ts]
- `useHive(config): void` — the main orchestration effect hook [useHive.ts]
- `recipeFor(a)`, `useReopenAgent()` [useReopenAgent.ts]
- `useResolvedGodName()` [useResolvedGodName.ts]
- `AUTO_RESTORE_DELAY_MS`, `subscribeRestore`, `autoRestorePhase()`, `restoreLanded()`, `RestoreTeamState`, `useRestoreTeam(config?)` [useRestoreTeam.ts]
- `usePtyParser(agentId)` [usePtyParser.ts]
- `AgentUsageSample`, `ToolSpan`, `BreakerState`, `totalTokens(s)`, `cacheFraction(s)`, `FleetTelemetry`, `useFleetTelemetry()`, `useAgentSpans(agentId)` [useTelemetry.ts]
- `useTypewriter(text, seed, cps?)` [useTypewriter.ts]
- `WorkspaceImageState`, `useWorkspaceImage(root, rel)` [useWorkspaceImage.ts]

## Invariants
- Delivery rejections deliberately leave the queue item untouched for the next retry; a stuck queue head gets at most `STUCK_MAX_AUTO_PRESSES` (3) automatic presses before waiting [queueDelivery.ts]
- `provedByAgent` only counts `proof === 'hook' || proof === 'activity'` as proof the agent's own CLI reported delivery [queueDelivery.ts:provedByAgent]
- `checkPrecondition` fails open: an unreadable inbox always returns `'send'`, never defers [queueDelivery.ts:checkPrecondition]
- Only providers in `MID_TURN_INPUT_PROVIDERS` (currently `['claude']`) may receive mid-turn input, and never while a question is open [queueDelivery.ts:canSendNowMidTurn]
- `forceCompactDue` requires `force`, a non-editing/non-stuck/non-question-open agent, a qualifying provider, status `'working'`/`'thinking'`, and elapsed time `>= FORCE_COMPACT_AFTER_MS` [queueDelivery.ts:forceCompactDue]
- Reopen is single-flight for the whole window — "one reopen at a time" — via a module-level in-flight guard set before the first await and cleared in `finally` [reopenAgent.ts]
- `respawnAgent` never throws (wrapped in try/catch), reuses an existing worktree rather than creating one, always passes `resume: opts.resume !== false` (only an explicit `false` starts a fresh conversation), and treats an "already exists" spawn error as `'already-live'` [respawnAgent.ts]
- `splitRestorable` preserves input order in both halves; `retireRestorableLists` returns `null` when nothing matched and replaces (never duplicates) an id already on the archived list [restoreGate.ts]
- `startedRowPatch` leaves a row alone ("up is left alone") unless `rowIsDown` is true (`sleeping === true || !ptyId || !!exit`) [startedRow.ts]
- `useFolderCheck` debounces 200ms and never shows a finding about the previous folder under a new one [useFolderCheck.ts]
- `useHive`'s god-spawn guard checks-then-sets synchronously (no await between) so a re-render/StrictMode double-mount cannot spawn the orchestrator twice [useHive.ts]
- A `'constrained'`/`'stopped'` circuit-breaker level pins the avatar status to `'looping'`; hook events must not flip it back to `'working'` except a genuine Stop [useHive.ts]
- A queue head is only acknowledged after both PTY writes succeed, honoring an editing lock, auto-delivery-pause, boot grace, and a `FLUSH_COOLDOWN_MS` (4500ms) cooldown unless jumped/stuck [useHive.ts:dispatch]
- A message is retried on failed PTY writes up to `MAX_SEND_ATTEMPTS` (3) before being dropped with a `console.warn`, never silently destroyed [useHive.ts]
- A PTY listing that fails is never read as "orchestrator not running" — only main's own duplicate-spawn refusal proves aliveness [useHive.ts]
- `usePtyParser`'s `BLOCK_HINTS` deliberately excludes the bare word `'permission'` so the TUI's standing footer never flags a busy agent as blocked; `contextLimit` only ratchets upward; only the god agent is marked `'blocked'` on a prompt, a sub-agent is marked `'waiting'` [usePtyParser.ts]
- `useRestoreTeam.restoreTeam()` is a no-op while already restoring (module-level singleton guard); restored agents are added in original roster order, not completion order; `restoreNote` is always set, even to "nothing to restore" [useRestoreTeam.ts]
- `useWorkspaceImage`'s blob URL is revoked only in its own effect cleanup, and is never created after unmount [useWorkspaceImage.ts]

## Side Effects
- Module itself performs no I/O in `queueDelivery.ts`; all effects happen through injected callbacks (`send`, `acknowledge`, `readInbox`) [queueDelivery.ts]
- `window.cth.gitIsRepo`/`window.cth.spawnPty` IPC calls via `rendererRespawnDeps` [respawnAgent.ts]
- `window.cth.statAbs` IPC calls, debounced via `setTimeout` [useFolderCheck.ts]
- `useHive.ts` is the renderer's single largest source of IPC subscriptions and store mutations: `window.cth.onHiveHookEvent/onPtyBegan/onSteerLanded/onBreakerState/onHiveAgentExited/onHiveAgentStartedFresh/onHiveModelUpdate/onHiveContextUpdate/onHiveTerminalHandoff/onSlackMessage/onHiveEnqueue/onHiveAgentSpawned/onHiveAgentArchived/onRealtimeEnqueue/onContextTrigger/onCompactAsked/onCodexSizeClear/onPowerResume` subscriptions; `window.cth.listPtys/spawnPty/killPty/writePty/submitToPty/hiveInbox/hiveWakeText/hiveSwitchClearGate/hiveTasks/hiveAddTask/agentContext/agentContextLimit/hiveRegistry/hivePatchAgentRole/getConfig/gitIsRepo` IPC calls; multiple `setInterval`/`setTimeout` polling loops; many `useStore` mutations (`updateAgent`, `enqueueMessage`, `addAgent`, `archiveAgent`, etc.) [useHive.ts]
- `window.cth.toolsStatus`-style telemetry pulls: `window.cth.telemetrySnapshot/telemetrySpans`, `onTelemetryEvent`/`onBreakerState` subscriptions [useTelemetry.ts]
- `window.cth.readBinary`, `URL.createObjectURL`/`revokeObjectURL` for workspace image previews [useWorkspaceImage.ts]
- `window.setInterval`/`clearInterval` drives the typewriter character reveal [useTypewriter.ts]

## Verification
- Run: `npm run test:focused`
