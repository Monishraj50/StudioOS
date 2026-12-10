# realtime

## Overview
"Michael" voice (realtime) assistant: the WebRTC session lifecycle, the tool definitions it can call (read-only query tools plus action tools), cost tracking/guardrails, device picking, and voice-formatting helpers for memory search results and terminal text.

## Interface
- `RealtimeStatus`, `RealtimeMichaelState`, `connect()`, `disconnect(reason?)`, `setDeviceId(deviceId)`, `setOutputDeviceId(deviceId)`, `useRealtimeMichael()` [session.ts]
- `realtimeReadTools()` — 14 read-only tools: get_fleet_status, get_tasks, get_cost, get_triggers, get_config, get_memory, get_activity, get_messages, get_agent_detail, get_agent_terminal, list_agents, get_board, get_floor_state, get_app_info [tools.ts]
- `realtimeSessionSummary()` [tools.ts]
- `realtimeActionTools()` — mutating tools: ping_agent, dispatch_agent, steer_agent, create_task, assign_task, update_task, wait_for, spawn_agent, kill_agent, pause_agent, halt_agent, edit_schedule, resume_agent, set_auto_delivery, gate_tool, delete_task, unarchive_agent, clear_agent_context, archive_agent, create_schedule, update_setting, confirm_action, cancel_action [actions.ts]
- `CompletionToast()` [CompletionToast.tsx]
- `CostHud({ compact? })` [CostHud.tsx]
- `RealtimeDevicePicker()` [DevicePicker.tsx]
- `RealtimeCostState`, `resetRealtimeCost`, `endRealtimeCost`, `recordRealtimeUsage`, `setRealtimeCap`, `isRealtimeIdle`, `getRealtimeCostSnapshot`, `useRealtimeCost()` [costStore.ts]
- `MemoryHit`, `MEMORY_RESULT_CHARS`, `MEMORY_HITS_MAX`, `MEMORY_HIT_CHARS`, `MEMORY_MIN_COSINE`, `parseMempalaceSearch`, `looksLikeMempalaceSearch`, `isNoteSource`, `rankMemoryHits`, `speakerOf`, `spokenMemoryHits`, `keywordsOf`, `scoreLine`, `keywordThreshold`, `excerptAround` [voiceMemory.ts]
- `VOICE_TERMINAL_LINES`, `VOICE_TERMINAL_MAX_LINES`, `VOICE_TERMINAL_LINE_MAX`, `VOICE_TERMINAL_MAX_CHARS`, `stripTerminalControl`, `neutralizeHostile`, `TerminalForVoiceOptions`, `terminalForVoice` [voiceText.ts]

## Invariants
- Only one voice loop runs at a time — `connect()` is a no-op if already connecting or live [session.ts:connect]
- `MICHAEL_PERSONA` is byte-stable on purpose: nothing live is interpolated, and it must not disagree with the main-process action verbs/policy, pinned by a dedicated test [session.ts:MICHAEL_PERSONA]
- `get_config` never dumps `HarnessConfig` — only a hand-picked non-sensitive allowlist is surfaced, and the code comment states it must never iterate the object [tools.ts:get_config]
- `sanitizeForVoice` caps injected text at 300 characters [session.ts:sanitizeForVoice]
- Mic-gate permission must be awaited true before `getUserMedia` because the main-process permission check is synchronous [session.ts:connect]
- `DEFAULT_IDLE_DISCONNECT_MS` (180000) governs idle auto-disconnect; `0` disables it [session.ts]
- `rankMemoryHits` only drops hits below `MEMORY_MIN_COSINE` when the best hit clears it by a margin of 0.05, otherwise keeps all — "a palace that answers weakly everywhere still answers" [voiceMemory.ts:rankMemoryHits]
- `terminalForVoice` caps total output at `maxChars` by shifting from the oldest end so the newest lines survive [voiceText.ts:terminalForVoice]
- `realtimeReadTools` is read-only by construction — no mutating call exists in that file [tools.ts]
- Tool descriptions for `kill_agent`/`pause_agent` state the orchestrator and "all agents at once" are forbidden targets (policy stated in description text; enforcement attributed to the main process) [actions.ts]

## Side Effects
- `connect()`: `window.cth.realtimeMintToken()`, `updateConfig({ realtimeVoiceEnabled: true })`, `navigator.mediaDevices.getUserMedia`, creates an `Audio()` element, opens an OpenAI Realtime WebRTC transport, `resetRealtimeCost`, subscribes to `onRealtimeCompletion`/`onRealtimeFloorDelta`, starts a cost-guard `setInterval`, sends a greeting [session.ts:connect]
- `disconnect()`: closes the session/transport, clears the cost-guard interval, tears down media, `endRealtimeCost`, unsubscribes, `realtimeSetSessionLive(false)`, clears the mic gate [session.ts:disconnect]
- `actions.ts` tools call `window.cth.realtimeAction/realtimeWaitFor/realtimeActionConfirm/realtimeActionCancel` IPC bridges [actions.ts]
- `tools.ts` read tools call `window.cth.hiveRegistry/hiveTasks/telemetrySnapshot/listMissions/getConfig/searchMemory/textSearch/hiveMemory/memoryStatus/hiveLog/hiveMessages/hiveAgentDirectory/voiceTerminal/hiveBoard/appInfo` [tools.ts]
- `DevicePicker` calls `navigator.mediaDevices.enumerateDevices()` and registers a `devicechange` listener [DevicePicker.tsx]
- `CostHud`/`costStore.ts` mutate module-level cost state and notify subscribers via `useSyncExternalStore` [costStore.ts]

## Verification
- Run: `npm run test:focused`
