# components

## Overview
Direct contents of `src/renderer/src/components/` (the ~105 `.ts`/`.tsx` files living directly in this directory, not in its subdirectories). This is the main UI layer of the Electron renderer: agent cards/strip/detail panels, the command-center tabbed workspace (terminal, floor, tasks, human Q&A, triggers, memory, graph, activity, skills, workers), onboarding/setup/settings modals, the terminal pooling/xterm integration layer, file/git/code-editor tooling, and small pixel-art UI primitives. Nine child directories hold self-contained sub-packages with their own contracts (see Interface).

## Interface
### Agent lifecycle & roster
- `AddAgentModal({ onClose, config, onConfigChange })`, `AddAgentModalProps` — hire/spawn flow; builds spawn command via provider preset, never direct binary [AddAgentModal.tsx:AddAgentModal, AddAgentModal.tsx:applyManifest]
- `EditAgentModal({ agent, onClose })` — edit name/description/goal/provider/model [EditAgentModal.tsx:EditAgentModal]
- `AgentCard({ ... })`, `AgentCardProps`, `CARD_W=236`, `CARD_H=92` — fixed-size roster tile [AgentCard.tsx:AgentCard]
- `AgentStrip({ config })`, `StripEntry` — draggable roster list, reorder/select/restore [AgentStrip.tsx:AgentStrip]
- `AgentDetailPanel({ agent })` — full agent inspector (kill/rename/open terminal/IDE) [AgentDetailPanel.tsx:AgentDetailPanel]
- `AgentControlStrip({ agentId })` — pause/resume/halt/steer controls [AgentControlStrip.tsx:AgentControlStrip]
- `AgentHoldButton({ agentId })` — hold/release toggle, hidden for god agent [AgentHoldButton.tsx:AgentHoldButton]
- `AgentNameEditor({ name, onCommit, ... })` — inline rename with validation [AgentNameEditor.tsx:AgentNameEditor]
- `AgentMcpGrants({ config })` — per-agent MCP floor/on/off override [AgentMcpGrants.tsx:AgentMcpGrants]
- `AppSlots`: `AppChromeSlot`, `AppOverlaySlot` — chrome/modal/transient portal slots [AppSlots.tsx:AppOverlaySlot]
- `FullscreenTerminal({ config })`, `SidebarRow` — fullscreen single-agent view with repo-grouped roster sidebar [FullscreenTerminal.tsx:FullscreenTerminal]
- `RoleGlyph({ role, box, tile, status, haloColor })`, `GlyphSprite()`, `roleGlyphFor(description, isGod?, character?)`, `RoleGlyphName` — icon-sprite role badge [RoleGlyph.tsx:RoleGlyph, RoleGlyph.tsx:roleGlyphFor]
- `SleepOverlay({ ptyId })` — sleeping/waking overlay, hidden for god [SleepOverlay.tsx:SleepOverlay]
- `QuitWarningModal({ ptyCount, onCancel, onConfirm })` — top z-index app-quit confirmation [QuitWarningModal.tsx:QuitWarningModal]
- `RecoveryNotice()` — post-crash-reload banner [RecoveryNotice.tsx:RecoveryNotice]

### Command Center (tabbed workspace)
- `CommandCenterPanel({ agent, fullscreen })` — tabs: terminal/floor/tasks/human/triggers/trigger-history/memory/graph/activity/skills/workers; `FloorTab`, `ArchivedSection`, `MemoryTab`, `Sparkline`, `TokenLimitEditor`, `ActivityTab` [CommandCenterPanel.tsx:CommandCenterPanel]
- `CommandBar({ accent, busy, blocked, onSend })`, `CommandField({ value, resolved, onChange, ... })` — dumb controlled input components for dispatch text [CommandBar.tsx:CommandBar, CommandField.tsx:CommandField]
- `TasksKanban()`, `TaskDetail`, `HiveTask`, `HumanQA`, `openQuestion()`, `waitsOnHuman()`, `parseTasks()` — read-only kanban over the hive task ledger [TasksKanban.tsx:TasksKanban, TasksKanban.tsx:parseTasks]
- `TaskDetailOverlay()` — modal detail/move/assign for one task [TaskDetailOverlay.tsx:TaskDetailOverlay]
- `AskMeTab()`, `AskChoices.tsx` (`AskTags`, `AskText`, `AskOptions`, `AskAnswered`, `AskClosed`, `AskNotSentRow`, `useAskAnswer`, `askAnswerState`, `saveAnswer`/`saveDismissal` via `askMeActions.ts`) — human-in-the-loop Q&A UI [AskMeTab.tsx:AskMeTab, AskChoices.tsx:AskOptions]
- `askMeActions.ts`: `saveAnswer`, `saveDismissal`, `answerOpenQuestion`, `declineOpenQuestion`, `dismissOpenQuestion`, `dismissAllOpenQuestions` — writes into hive/tasks.json via main [askMeActions.ts:saveAnswer]
- `askMeBulk.ts`: `dismissAllAtOnce`, `BulkPatch`, `BulkReply`, `DismissAllResult` [askMeBulk.ts:dismissAllAtOnce]
- `askMeOrder.ts`: `compareByNewestAsk`, `askedAtMs` [askMeOrder.ts:compareByNewestAsk]
- `humanQuestion.ts`: `normalizeOptions`, `normalizeHumanQA`, `composeAnswer`, `recordAnswer`, `togglePick`, `splitHeadline` [humanQuestion.ts:normalizeHumanQA]
- `MemoryGraphPanel({ godId, onJumpToMemory })` — force-directed agent/memory graph canvas [MemoryGraphPanel.tsx:MemoryGraphPanel]
- `MemoryPanel()` — semantic-memory search/settings panel [MemoryPanel.tsx:MemoryPanel]
- `WorkersTab()` — lists/stops worker subprocesses [WorkersTab.tsx:WorkersTab]
- `WorktreesPanel()` — lists/removes owned git worktrees [WorktreesPanel.tsx:WorktreesPanel]
- `ThreadsPanel({ agentId })` — inbox/thread viewer with reply [ThreadsPanel.tsx:ThreadsPanel]
- `ToolWaterfall({ agentId })` — per-agent tool-call timeline [ToolWaterfall.tsx:ToolWaterfall]
- `StuckQueueNotice({ agentId, agentName, message })` — stuck-message recovery actions [StuckQueueNotice.tsx:StuckQueueNotice]
- `MessageQueueComposer({ agent })`, `FOCUS_COMPOSER_EVENT`, `requestComposerFocus()` — message compose/queue/attach UI [MessageQueueComposer.tsx:MessageQueueComposer]

### Terminal / pty infrastructure
- `terminalPool.ts`: `acquireTerminal`, `attachTerminal`, `detachTerminal`, `disposeTerminal`, `resetTerminal`, `reflowTerminal`, `terminalAlive`, `pasteIntoTerminal`, `terminalScreenLines`, `answerTerminalProbe`, `useCliLogin`, `actOnLogin`, `useCliSetup`, `startAgentAfterSetup`, `useCliMissing`, `installMissingCli`, `clearTerminalDraft`, `dismissTerminalPicker`, `notifyThemeChangeAll`, `notifyArabicTerminalChangeAll`, `terminalAutomationBlockFor` — module-level singleton pool (one xterm `Terminal` per ptyId for app lifetime) [terminalPool.ts:acquireTerminal, terminalPool.ts:pool]
- `PtyTerminalView({ ptyId, onStreamData, onUserPrompt, onToggleFullscreen, fullscreen, embedded, provider, shown })`, `noOutputYet()` — xterm host component wired to the pool [PtyTerminalView.tsx:PtyTerminalView]
- `TerminalView({ initialLines, feed })` — standalone/simple xterm renderer (creates its own `Terminal`, not pooled) [TerminalView.tsx:TerminalView]
- `terminalRecovery.ts`: `createTerminalRecoveryState`, `requestInitialPtyRedraw`, `scheduleWebglRecovery`, `terminalInstanceKey`, `normalizePtyChunk` [terminalRecovery.ts:requestInitialPtyRedraw]
- `terminalSelection.ts`: `stripLeadingRail`, `sanitizeTerminalSelection` [terminalSelection.ts:sanitizeTerminalSelection]
- `terminalAutomation.ts`: `opensInteractiveTerminalUi`, `shouldFollowTerminalOutput`, `settleDraft`, `isStaleTerminalPicker`, `terminalAutomationBlock`, `canAutomateTerminal`, `STALE_PICKER_MS=1_800_000` [terminalAutomation.ts:terminalAutomationBlock]
- `terminalFontSize.ts`: `getTerminalFontSize`, `setTerminalFontSize`, `useTerminalFontSize`, bounds `MIN=8`/`MAX=40`/`DEFAULT=12` [terminalFontSize.ts:setTerminalFontSize]
- `terminalKeys.ts`: `terminalKeySequence`, `NEWLINE_SEQUENCE='\x1b\r'` [terminalKeys.ts:terminalKeySequence]
- `ptyResizeCoalescer.ts`: `createPtyResizeCoalescer`, `PTY_RESIZE_SETTLE_MS=150` [ptyResizeCoalescer.ts:createPtyResizeCoalescer]
- `ansiText.ts`: `stripAnsi`, `createAnsiStripper`, `MAX_CARRY=256` [ansiText.ts:createAnsiStripper]
- `termColor.ts`: `parseHexColor`, `oscColorBody`, `isDarkBackground` [termColor.ts:isDarkBackground]
- `CliLoginModal({ ptyId, prompt })`, `CliMissingCard({ ptyId, state })`, `FullscreenTerminal` consumers of the pool's CLI-state hooks [CliLoginModal.tsx:CliLoginModal, CliMissingCard.tsx:CliMissingCard]

### Files / Git / Code editor
- `FileTree({ root, activeRel, onOpenFile, onCopyPath, ops, ... })`, `FileTreeOps`, `FileTreeProps` — file browser with new/rename/remove ops [FileTree.tsx:FileTree]
- `FilesTab({ cwd })` — files tab combining `FileTree` + `CodeEditor` with resizable splitter [FilesTab.tsx:FilesTab]
- `CodeEditor({ root, filePath, onOpenInIde, onCopyPath })` — CodeMirror-based editor with save-on-Cmd/Ctrl+S [CodeEditor.tsx:CodeEditor]
- `GitTab({ cwd })` — status/log/branches/ahead-behind via six IPC calls, polled every 4s [GitTab.tsx:GitTab]

### Settings / onboarding / setup
- `SettingsModal({ config, onClose, initialSection })`, `Section` — multi-section settings modal (General, Prerequisites, Agents & Models, Autonomy & Budgets, Integrations, MCP Servers, Voice, Memory & Knowledge) [SettingsModal.tsx:SettingsModal]
- `OnboardingWizard({ onComplete })` — first-run wizard (persona, home dir, repos, orchestrator engine, toggles) [OnboardingWizard.tsx:OnboardingWizard]
- `SetupPanel({ onDone })` — missing-CLI-tool checklist, hands only essentials to Michael/orchestrator [SetupPanel.tsx:SetupPanel, SetupPanel.tsx:missingEssential]
- `ToolVersionNotice({ tool })` — stale-CLI-version notice with copy-install-command [ToolVersionNotice.tsx:ToolVersionNotice]
- `AiEnginesSettings({ config })`, `McpDefaultsSettings({ config })`, `ResponseStyleSection({ config })`, `GraphicsSetting()`, `HivePicker({ config, onOpenCurrent })`, `NewFloorPicker({ config, onClose })` — settings sub-panels [AiEnginesSettings.tsx:AiEnginesSettings, GraphicsSetting.tsx:GraphicsSetting, HivePicker.tsx:HivePicker, NewFloorPicker.tsx:NewFloorPicker]
- `SkillsTab({ agentCwd })` — installed/browse skill catalog with install/uninstall [SkillsTab.tsx:SkillsTab]
- `CodexFolderCard`, `useCodexHeld`, `useCodexCard`, `CodexFoldersSection` — Codex folder-permission prompts [CodexFolderCard.tsx:CodexFolderCard, CodexFoldersSection.tsx:CodexFoldersSection]
- `RealtimeMichaelToggle({ compact })` — voice/realtime toggle, gated on OpenAI key presence [RealtimeMichaelToggle.tsx:RealtimeMichaelToggle]

### App chrome, toasts, updates
- `WindowDragStrip()`, `WindowMenuButton()`, `SidebarSplitter`, `SidebarTabs` — window chrome primitives [WindowDragStrip.tsx:WindowDragStrip, WindowMenuButton.tsx:WindowMenuButton]
- `ToastHost()`, `toast.ts` (`showToast`, `dismissToast`, `readToasts`, `subscribeToasts`, `Toast`) — module-level toast queue [toast.ts:showToast, ToastHost.tsx:ToastHost]
- `UpdateBadge()`, `UpdateToast()`, `UpdatesSection()`, `updateBadgeState.ts` (`useUpdateBadge`) — auto-update UI, one-time star-ask via localStorage [updateBadgeState.ts:useUpdateBadge, UpdateToast.tsx:UpdateToast]
- `ReleaseDrop({ version, html, onDismiss })`, `releaseDropSeen.ts` (`createDropSeen`, `dropSeen`, `offerUnlessSeen`) — sandboxed release-notes iframe, seen-state capped at 8 entries [ReleaseDrop.tsx:ReleaseDrop, releaseDropSeen.ts:createDropSeen]
- `DegradedToast()`, `degradedFeed.ts` (`followDegraded`), `degradedText.ts` (`degradedText`) — degraded-mode notices [DegradedToast.tsx:DegradedToast]
- `IntegrityBanner()`, `integrityIssues.ts` (`useIntegrityIssues`, polled every 5s) — config.json integrity warnings, non-dismissible while paused [IntegrityBanner.tsx:IntegrityBanner]
- `BlockedBanner({ reason, onAction })`, `BootSplashGate()`, `bootSplash.ts` (`holdBootSplash`, `releaseBootSplash`, `claimForShell`, `noteSplashFact`) — boot-splash lifecycle [bootSplash.ts:holdBootSplash, BootSplashGate.tsx:BootSplashGate]
- `BoundPortNote({ bound })`, `HalloweenLayer()`, `MichaelBooting()` — misc status widgets [HalloweenLayer.tsx:HalloweenLayer]
- `crashReload.ts`: `crashReloadAtBoot`, `markHiveOpen`, `reloadWindow` [crashReload.ts:reloadWindow]

### Pixel-art primitives & pickers
- `PixelBadge`, `PixelButton`, `PixelPanel`, `Icon` (`IconName`, 16x16 2-color constraint), `ProviderLogo`, `EngineMark`, `SpritePortrait`, `CharacterPicker`, `HivePicker` — shared visual primitives [Icon.tsx:Icon, SpritePortrait.tsx:SpritePortrait, CharacterPicker.tsx:CharacterPicker]
- `ErrorBoundary` (class component: `getDerivedStateFromError`, `componentDidCatch`) — top-level crash boundary with `recover: 'remount'|'reload'` [ErrorBoundary.tsx:ErrorBoundary]
- `actionButton.ts` (`ActionButton` type), `classicAction.tsx` (`pixelAction`), `fmtWhen.ts` (`fmtWhen`), `historyModel.ts` (`HistoryWindow`, `trimOldest`, `trimNewest`, `applyTail`, `visibleRange`), `HistoryView.tsx` (`HistoryView`, `HistoryList`, `HistoryRow`), `pasteAttachments.ts` (`attachmentsFromPaste`), `skillInstallError.ts` (`skillInstallError`) — small shared utilities [historyModel.ts:visibleRange, HistoryView.tsx:HistoryView]

### Subdirectories & contracts
- `agentRow`: [./agentRow/EGM.md](./agentRow/EGM.md)
- `git`: [./git/EGM.md](./git/EGM.md)
- `integrations`: [./integrations/EGM.md](./integrations/EGM.md)
- `limits`: [./limits/EGM.md](./limits/EGM.md)
- `memoryGraph`: [./memoryGraph/EGM.md](./memoryGraph/EGM.md)
- `season` (and `season/pieces`): [./season/EGM.md](./season/EGM.md)
- `settings`: [./settings/EGM.md](./settings/EGM.md)
- `triggers`: [./triggers/EGM.md](./triggers/EGM.md)
- `updates`: [./updates/EGM.md](./updates/EGM.md)

## Invariants
- Human dispatch always routes `to: 'god'`; comment states "ALL human dispatch flows through the god — never directly into a worker's inbox" [CommandCenterPanel.tsx:dispatch]
- Resume across a different provider without `resumeOptional` throws rather than silently resuming [CommandCenterPanel.tsx:restartWithModel]
- Only the fullscreen instance renders the live xterm for a pty; the docked instance shows a placeholder to avoid two xterms fighting over cols/rows [CommandCenterPanel.tsx:70-73, FullscreenTerminal.tsx]
- `AgentCard`/`AgentHoldButton`/`FullscreenTerminal` Header all exempt the god agent from kill/hold actions [AgentHoldButton.tsx:AgentHoldButton, FullscreenTerminal.tsx:Header]
- `terminalPool.ts` never resizes an already-opened terminal after draw ("the program would not redraw for it"); resize-coalescer only sends when the settled grid actually changed [terminalPool.ts:sizeToProcessGrid, ptyResizeCoalescer.ts:flush]
- `clearTerminalDraft` never clears the automation picker latch; only real Enter/Esc/Ctrl-C or expiry does [terminalPool.ts:clearTerminalDraft]
- `AddAgentModal` always rebuilds the spawn command from provider preset + validated flags; a manifest can never set the spawn binary directly [AddAgentModal.tsx:applyManifest]
- `roleGlyphFor` always returns `'orchestrator'` when `isGod`, checked before any description/character logic [RoleGlyph.tsx:roleGlyphFor]
- `TasksKanban`/`TaskDetailOverlay` treat the kanban as read-only from the UI side; mutations go through `window.cth.hivePatchTask`/`hiveDeleteTask` only, and `parseTasks` uses conditional spreads to avoid writing explicit `undefined` that would erase ledger fields on merge [TasksKanban.tsx:parseTasks, TaskDetailOverlay.tsx:move]
- `RealtimeMichaelToggle` guarantees `connect()`/`getUserMedia` are unreachable without an OpenAI key present [RealtimeMichaelToggle.tsx:onClick]
- `QuitWarningModal` is documented to render above every other modal (zIndex 1000) since it is the last question before process death [QuitWarningModal.tsx:zIndex]
- `UpdateToast`'s one-time "star" ask is gated by a localStorage flag so it is asked at most once ever, not once per release [UpdateToast.tsx:STAR_ASK_KEY]

## Side Effects
- Pervasive `window.cth.*` IPC calls to the Electron main process across nearly every file (spawn/kill/resize pty, config read/write, file/git ops, memory/search, update checks, external links) — see per-file citations above
- `terminalPool.ts` owns module-level mutable singletons: a `Map<string, TerminalEntry>` pool of one xterm `Terminal` per ptyId for the app's lifetime, plus an `existsCache` Map capped at 500 entries [terminalPool.ts:pool, terminalPool.ts:existsCache]
- `toast.ts` owns a module-level mutable toast list/subscriber set [toast.ts:toastList]
- `bootSplash.ts` directly mutates the DOM (`#cth-splash`, `#root` MutationObserver) outside React [bootSplash.ts:holdBootSplash, bootSplash.ts:releaseBootSplash]
- `localStorage`/`sessionStorage` used directly by `terminalFontSize.ts`, `releaseDropSeen.ts`, `crashReload.ts`, `HivePicker.tsx`, `FullscreenTerminal.tsx` (roster-collapsed flag), `SettingsModal.tsx` (`clearLocalState` wipes every `cth.*` key) [SettingsModal.tsx:clearLocalState]
- `window.cth.resetAll()` / `window.cth.changeHome(...)` are documented to relaunch or exit the app, with the awaited promise never resolving [SettingsModal.tsx:reset, SettingsModal.tsx:applyChangeHome]
- Numerous polling `setInterval`s (GitTab 4s, TasksKanban/AskMeTab/CodexFoldersSection/MemoryGraphPanel 5s, ActivityTab/ThreadsPanel/WorkersTab 2-3s, GraphicsSetting 10s) each cleared on unmount
- `navigator.clipboard.writeText` used by multiple components (AddAgentModal, FilesTab, GitTab, StatusGroup, ToolVersionNotice, terminalPool copySelection) for copy actions
- `createPortal(..., document.body)` used by `RealtimeMichaelToggle` and `AppSlots`/`FullscreenTerminal` note editors for floating UI

## Verification
- Run: `npm run test:focused` (from `/Users/monish/Documents/StudioOS/app`; repo has no `npm test` script)
