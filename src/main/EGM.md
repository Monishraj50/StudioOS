# main

## Overview
`src/main` is the Electron main process of the Munder Difflin desktop app (a forked codebase). It is a single flat directory (no subdirectories) of ~119 files / ~45k lines. It owns: the application entry point and full IPC surface (`index.ts`), the "hive" multi-agent coordination engine (`hive.ts`), PTY/terminal management for spawned CLI agents (`pty.ts`, `ptySubmit.ts`, `ptyEnv.ts`), git/worktree operations (`git.ts`, `worktreeAdmin.ts`, `worktreeDeps.ts`, `agentWorktree.ts`), Slack and webhook ingestion/trigger pipelines, a local secrets/integration broker, memory/knowledge-graph subsystems, telemetry/analytics, and config persistence. `src/main` has a real, pre-existing cross-dependency on `../core` (e.g. `fleet.ts`, `hookServer.ts`, `spawnAgent.ts`, `slackFiles.ts` import from `../main`), which is expected, not a defect.

## Interface

### Entry point / app lifecycle — [index.ts]
- Electron app bootstrap: single-instance lock, deep-link handling (`handleDeepLink` [index.ts:handleDeepLink]), window creation (`createWindow` [index.ts:createWindow]), app menu (`installAppMenu` [index.ts:installAppMenu]), floor (multi-window) support (`floorCascade`, `applyOfficeLabel` [index.ts:floorCascade,applyOfficeLabel]).
- `bootstrapHiveServices()` [index.ts:bootstrapHiveServices] — the orchestration entry point that starts all hive-dependent services (router, task hygiene, retention, codex session pruning, ephemeral worker watcher, integration broker, webhook/slack observers, telemetry, memory, handoff job, breaker/heartbeat timers) once a harness home is configured.
- Full IPC surface via `ipcMain.handle`/`ipcMain.on`, grouped by namespace (exact channel strings, each validated — see Invariants):
  - `appMenu:popup`, `window:controls`, `window:getVisibility`, `window:newFloor`, `app:confirmClose`, `app:cancelClose`, `app:resetAll`, `app:info`, `app:copyToClipboard`, `app:readClipboard`(+Sync), `app:setNotifications`, `app:openExternal`, `app:setLoginItem` [index.ts]
  - `pty:spawn`, `pty:write`, `pty:resize`, `pty:redraw`, `pty:kill`, `pty:list`, `pty:submit`, `pty:withdraw`, `pty:loginAct`, `pty:installCli`, `pty:cliMissingState`, `pty:cliSetupState/Start/Manual/Login`, `pty:sleepScreen` [index.ts]
  - `codex:allowFolder`, `codex:waitingFolders`, `codex:allowWaitingFolder`, `codex:heldFolders`, `codex:allowedFolders`, `codex:withdrawFolder` [index.ts]
  - `hive:registry`, `hive:renameAgent`, `hive:setAgentHold`, `hive:wake`, `hive:board`, `hive:tasks(Since|Archive)`, `hive:log`, `hive:memory`, `hive:inbox(Path)`, `hive:messages`, `hive:send`, `hive:addTask`, `hive:patchTask(s)`, `hive:answerQuestion(s)`, `hive:deleteTask`, `hive:setArchived`, `hive:patchAgentRole`, `hive:archivedAtBoot`, `hive:heldAtBoot`, `hive:history`, `hive:agentUsage/Context(Limit)/Directory`, `hive:memoryStatus/searchMemory/memoryWakeUp/mineNow`, `hive:wakeText/wakeUnconfirmed/wakeRetry`, `hive:switchClearGate`, `hive:codexSizeClearText`, `hive:endedAgents`, `hive:takeDegraded` [index.ts]
  - `integrations:list/templates/upsert/setSecret/save/remove/test/activity/keyCheck(Answer)`, `providerKey:set/has/clear`, `customSecret:list/set/remove` [index.ts]
  - `config:get/update/setAgentMcp/setAgentSkillOff/setAgentCodexMemory/skillsOffAtLaunch/saveAvatar/deleteAvatar/ensureHome/changeHome`, `folder:state`, `graphics:status/setMode/restart` [index.ts]
  - `fs:revealPath/trash/listDir/readFile/readBinary/writeFile/statAbs/search/mkdir/createFile/rename` [index.ts]
  - `git:isRepo/mainRepo/branch(es)/status/log(Graph)/aheadBehind/diff/commitFiles/showFile/compareRefs/worktrees/checkout` [index.ts]
  - `worktrees:list/work/size/remove` [index.ts]
  - `skills:local/catalog/install/uninstall/reveal` [index.ts]
  - `kg:status/list/search/get/remove/ingestFiles/addFiles` [index.ts]
  - `history:add/list/search`, `telemetry:usage/spans/snapshot/usageLimits` [index.ts]
  - `control:setBreakerState/pause/autoDelivery/resume/gateTool/steer/halt/unhalt/snapshot` [index.ts]
  - `missions:list/save`, `workers:list/stop/history` [index.ts]
  - `slack:start/stop/status/test/history/replyScriptPath/reply/setConfig`, `triggers:getContext/setContext`, `webhooks:list/save/delete/generateSecret/status/retry`, `telegram:setWebhook`, `triggerHistory:list/clear/decide`, `webhook:start/stop/status/generateSecret/setConfig` [index.ts]
  - `realtime:setSessionLive/drainCompletions/waitFor`, `realtime:hasKey/mintToken` [index.ts, realtime.ts], `realtime:action/action:confirm/action:cancel` [realtimeActionIpc.ts]
  - `github:issues/ciRuns`, `models:catalog`, `hero:payload`, `dialog:chooseFolder/attachFiles`, `clipboard:saveImage`, `drop:saveFile`, `roster:write`, `roster:readSync`, `config:homeSync`, `update:checkNow/current/simulate/openRelease` [index.ts, updater.ts]
  - `floor:probe`, `floor:open` [floorGate.ts]

### Hive core — [hive.ts]
- `export class HiveManager` — agent registry, mailbox routing (`send`, `routeOnce`, `routeMessage`), task ledger (`addTask`, `patchTask(s)`, `answerQuestions`, `writeTasks`), per-provider hook installation (`installCodexHooks`, `installGeminiHooks`, `installAgyHooks`, `installPiHooks`, `installOpenCodePlugin`, `installCrushConfig`, `installGrokHooks`), proxy-bridge lifecycle (`startProxyBridge`, `stopProxyBridge`), git-backed persistence via an internal `HiveCommitQueue`.
- Generated hook-shim script templates (written to disk, executed as separate processes): `HOOK_SHIM`, `AGY_HOOK_SHIM`, `PI_EXTENSION`, `OPENCODE_PLUGIN`, `PROXY_BRIDGE_SHIM`, `GEMINI_HOOK_SHIM`, `GROK_HOOK_SHIM` [hive.ts].
- `isSafeMessageId`, `gitWorkTreeWritableDirs`, `inGitWorkTree`, `shimBundleHash`, `runInSlices` [hive.ts] — exported helpers.

### PTY / terminal — [pty.ts, ptyEnv.ts, ptySubmit.ts, realtime.ts]
- `export class PtyManager` [pty.ts:PtyManager] — spawn/write/resize/kill/list PTY sessions, Windows npm-shim resolution, command-path caching.
- `buildPtyEnv` [ptyEnv.ts:buildPtyEnv] — constructs the child environment (strips `CLAUDE*` markers, npm_* vars).
- `export class PtySubmitter` [ptySubmit.ts:PtySubmitter] — gated text submission into a live terminal (hold logic for compacting/open-turn/questions).
- `mintRealtimeToken`, `registerRealtimeIpc` [realtime.ts] — ephemeral OpenAI Realtime API token minting (never exposes the real key over IPC).

### Git / worktree — [git.ts, worktreeAdmin.ts, worktreeDeps.ts, agentWorktree.ts]
- `getBranch`, `getStatus`, `getLog`, `addWorktree`, `removeWorktree`, `worktreeHasUnintegratedWork`, `commitAllInWorktree`, `checkoutRef`, `finalizeTempWorktree` [git.ts].
- `worktreeWork`, `listOwnedWorktrees`, `removeOwnedWorktree`, `worktreeSize` [worktreeAdmin.ts].
- `linkWorktreeDeps`, `unlinkWorktreeDeps` [worktreeDeps.ts] — node_modules symlink management across worktrees.
- `finalizeAgentWorktree` [agentWorktree.ts].

### Slack / webhook / triggers — [slack.ts, slackPoller.ts, slackSocket.ts, slackInbound.ts, webhook.ts, connectionRequests.ts, triggerHistory.ts]
- `export class SlackWebhookServer`, `export class SlackReplyServer`, `postSlackReply`, `postSlackDm` [slack.ts].
- `export class SlackPoller`, `export class SlackPollerSet` [slackPoller.ts]; `export class SlackSocketClient` [slackSocket.ts] (Socket Mode).
- `handleInboundSlack`, `onTempFinished` [slackInbound.ts] — spawns ephemeral "temp" agents from Slack messages.
- `export class WebhookServer`, `verifyCustomSignature`, `bearerToken` [webhook.ts].
- `applyRequest`, `processConnectionRequests`, `validateRequest` [connectionRequests.ts] — agent-initiated connection/mission/webhook change requests.
- `appendTriggerHistory`, `listTriggerHistory` [triggerHistory.ts].

### Secrets / integrations — [sealedStore.ts, integrationBroker.ts, integrations.ts, agentSecrets.ts, keyCheck.ts]
- `createSealedStore` [sealedStore.ts] — OS-keychain-backed encrypted secret storage with atomic writes and recovery bookkeeping.
- `export class IntegrationBroker` [integrationBroker.ts:IntegrationBroker] — loopback-only (127.0.0.1) HTTP proxy that injects decrypted integration secrets into outbound requests on behalf of sandboxed agents.
- `upsertRecord`, `setIntegrationSecret`, `moveOldSecrets` [integrations.ts].
- `agentSecretsRoute` [agentSecrets.ts] — logged, allowlisted secret-read route for agents.
- `keyCheckHandlers` [keyCheck.ts].

### Memory / knowledge — [memory.ts, reflect.ts, memoryGate.ts, knowledge.ts, kg-core.cjs, codexMemory.ts]
- `export class MemoryManager` [memory.ts] — wraps the `mempalace` CLI (mining, search, wake-up).
- `export class MemoryReflector`, `planRecentMove`, `planPinnedMove`, `verifyMove` [reflect.ts] — trims/archives `memory.md` while preserving a protected Rules region byte-for-byte.
- `writeMemoryGate`, `gatedCommand` [memoryGate.ts] — single-writer file-lock wrapper around the memory palace CLI.
- `export class KnowledgeManager` [knowledge.ts] delegating to `kg-core.cjs` (`ingest`, `search`, `chunkText`).
- `readCodexMemories`, `syncCodexMemory` [codexMemory.ts].

### Config / telemetry / analytics — [config.ts, telemetry.ts, analytics.ts, usage.ts, transcript.ts]
- `readConfig`, `writeConfig`, `HarnessConfig` [config.ts] — the app's single settings store, with versioned one-shot migrations.
- `export class TelemetryCollector` [telemetry.ts] — local OTel-shaped HTTP collector, PII-allowlisted.
- `export class Analytics` (singleton `analytics`) [analytics.ts] — PostHog-backed, DO_NOT_TRACK-respecting.
- `readAgentUsage`, `readContextTokens` [transcript.ts]; `CumulativeSampleGate` [usage.ts].

## Invariants
- `[hive.ts:SAFE_MESSAGE_ID]` message ids become inbox filenames and must match a plain-name regex; `[hive.ts:inboxPath]` rejects anything else.
- `[hive.ts:injectedPrompt]` the per-agent injected prompt must stay free of volatile content (dates/UUIDs/counters) to preserve provider prompt caching.
- `[hive.ts:buildDefaultMcpServers]` a non-`safe-readonly` MCP server is wired in only when `consented === true`; never a default.
- `[hive.ts:atomicWriteJson]` refuses to write `registry.json`/`tasks.json` when `DamagedFiles` flags that exact path as damaged — logs and skips rather than clobbering.
- `[index.ts:1440]` `teardownPty` requires an explicit `TeardownReason` with no default, to prevent accidental force-removal of uncommitted work.
- `[index.ts:2270]` `markStoppedAtBoot` never stops the orchestrator (`reg.godId`), an archived agent, a `temp` role, or any agent with a live PTY.
- `[index.ts:1776]` `removeWorkerScratch` refuses to delete a path for a still-live worker and requires the resolved path to stay exactly under the agents root.
- `[git.ts:worktreeHasUnintegratedWork]` fails safe: any git query that cannot be run is treated as "there might be work."
- `[git.ts:isSafeRev]` all revision strings passed to git must match an anchored allowlist regex before use.
- `[pty.ts:withHiveRuntimeFallback]` the bundled runtime bin dir is always appended to `PATH`, never prepended — a user's own binary always wins.
- `[ptySubmit.ts:371-372]` a prompt asking the person a question is never typed into and never auto-confirmed.
- `[config.ts:981-990]` `persistConfig` refuses to write over a config.json already flagged as damaged (shape mismatch), unless explicitly overridden.
- `[config.ts:1266-1320]` Claude global/project permission files are only touched when the expected flags are not already present.
- `[sealedStore.ts:425-427]` a secret is never written in the clear if the OS cipher is unavailable.
- `[sealedStore.ts:644,662]` `release`/`forgetHeld` only act if the caller's `shown` hash matches the currently stored value.
- `[integrationBroker.ts:258-259,323-333]` every broker request requires a valid capability token, an id inside that token's `allowedIds`, and an upstream path that resolves under the integration's own `baseUrl`.
- `[integrationBroker.ts:424-438]` worker-supplied `Authorization`/injected-credential headers are always overwritten, never merged.
- `[webhook.ts:565-575]` secret comparison is constant-time (`timingSafeEqual`), and an unknown endpoint id is answered identically to a wrong secret.
- `[slack.ts:376-395]` Slack request signatures are verified over the **raw** body before JSON parsing, with a 5-minute replay window.
- `[slackInbound.ts:193-199]` a spawn request already present (live/.done/.failed) is never re-spawned.
- `[retention.ts:verifyRoots]` the retention sweep refuses to run unless `hiveRoot`'s basename is `hive` and it resolves inside `harnessHome`.
- `[reflect.ts:526]` the protected Rules region of `memory.md` must round-trip byte-for-byte; any alteration aborts the move.
- `[codexSessionPrune.ts:ROLLOUT, depth<2]` only `rollout-*.jsonl` files are prune candidates, and an agent's own top-level folder (depth 1) is never removed.
- `[analytics.ts:Analytics.track]` `DO_NOT_TRACK` is rechecked on every send; nothing sends after `endSession()`.
- `[fs.ts:lexicalJoin/canonicalize]` every filesystem IPC op resolves and re-validates the target path stays within its declared root, rejecting symlink escapes.

## Side Effects
- Spawns and manages child PTY/CLI processes for every agent (`pty.ts`), plus `git`, `gh`, `ps`/`taskkill`, `du`, login-shell PATH probes, and the `mempalace` CLI as auxiliary child processes.
- Writes/reads the entire on-disk hive state tree: `registry.json`, `tasks.json`, `log.jsonl`, `cost-ledger.jsonl`, per-agent `memory.md`/`handoff.md`/inbox-outbox mailboxes, and drives a dedicated git repo (`HiveCommitQueue` in `hiveCommitQueue.ts`) that commits that tree.
- Persists `config.json`, `roster.json` (+ timestamped backups), `worker-history.jsonl`, `slack-history.json`, `trigger-history.json`, encrypted `integration-secrets.json`/`secret-store.key` (`sealedStore.ts`).
- Opens local HTTP servers: `IntegrationBroker` (127.0.0.1 only), `SlackWebhookServer`/`SlackReplyServer`, `WebhookServer`, `TelemetryCollector`, each optionally tunneled publicly via `tunnelmole` (`tunnel.ts`).
- Makes outbound network calls: Slack Web API (`slack.ts`, `slackPoller.ts`, `slackSocket.ts`), GitHub release checks (`updater.ts`), node.js distribution downloads (`nodeInstall.ts`), model/skill catalog fetches (`modelCatalog.ts`, `skills.ts`), PostHog analytics (`analytics.ts`), OpenAI Realtime token minting (`realtime.ts`), and arbitrary integration upstreams proxied through `integrationBroker.ts`.
- Mutates Electron app lifecycle: creates/destroys `BrowserWindow`s, sets `app.setPath('userData')`, registers the `munderdifflin://` deep-link protocol, relaunches/exits the app on home-folder changes and factory reset (`index.ts`).
- Shows native OS affordances: dialogs (`dialog.*`), clipboard read/write, desktop `Notification`s, `shell.openExternal`/`shell.showItemInFolder`/`shell.trashItem`.

## Verification
- Run: `npm run test:focused` (from `/Users/monish/Documents/StudioOS/app`; there is no `npm test` script in this repo — only `test:focused` exists).
