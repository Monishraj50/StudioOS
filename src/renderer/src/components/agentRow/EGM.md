# agentRow

## Overview
Small shared pieces used inside each agent roster row: the right-click context menu, a shared "time ago" clock, the context-usage gauge, and a notepad glyph icon.

## Interface
- `useAgentMenu(handlers): { open, element }` — context-menu state/controller [agentRow/AgentContextMenu.tsx:useAgentMenu]
- `useAgoClock(): number` — shared ticking clock [agentRow/Ago.tsx:useAgoClock]
- `Ago({ ts, style })` — relative-time label [agentRow/Ago.tsx:Ago]
- `GAUGE_SEGMENTS`, `segmentsOf(pct)`, `contextPercent(tokens, limit)`, `segmentColor`, `percentColor`, `ContextGauge({ segments, accent, height, title, style })` [agentRow/ContextGauge.tsx]
- `NotepadGlyph({ size, style })` [agentRow/NotepadGlyph.tsx:NotepadGlyph]

## Invariants
- Note-edit menu item only renders when `handlers.onEditNote` is present and the agent is not the orchestrator (`!agent.isGod`) [agentRow/AgentContextMenu.tsx:AgentMenu]
- Archive item/rule is hidden for the god agent [agentRow/AgentContextMenu.tsx:AgentMenu]
- Archiving a pty-bound agent requires `window.confirm` first [agentRow/AgentContextMenu.tsx:archive]
- Menu closes itself if the underlying agent record disappears (`if (!agent) onClose()`) [agentRow/AgentContextMenu.tsx:AgentMenu]
- Menu position is clamped to the viewport [agentRow/AgentContextMenu.tsx: left/top calc]
- The shared 30s tick interval runs only while at least one subscriber exists [agentRow/Ago.tsx:subscribe]
- `useAgoClock` never returns a value older than now (`Math.max(tick, now)`) [agentRow/Ago.tsx:useAgoClock]
- `segmentsOf` clamps to `[0, GAUGE_SEGMENTS]`; `contextPercent` is `null` unless both `limit` and `tokens` are defined and is capped at 100 [agentRow/ContextGauge.tsx:segmentsOf, contextPercent]

## Side Effects
- `window.cth.controlSnapshot` IPC call when the context menu opens [agentRow/AgentContextMenu.tsx:AgentMenu useEffect]
- `window.cth.controlResume` / `controlPause` IPC calls to pause/resume [agentRow/AgentContextMenu.tsx:pause]
- `window.cth.hiveSetAgentHold` IPC call plus store `updateAgent` [agentRow/AgentContextMenu.tsx:hold]
- `window.confirm`, `window.cth.killPty`, `disposeTerminal`, `archiveAgent` on archive [agentRow/AgentContextMenu.tsx:archive]
- Global `mousedown`/`keydown` listeners while the menu is open, removed on close [agentRow/AgentContextMenu.tsx:AgentMenu useEffect]
- Menu is rendered via `createPortal(..., document.body)` [agentRow/AgentContextMenu.tsx:createPortal]
- Module-level shared `setInterval`/`clearInterval` timer for the clock [agentRow/Ago.tsx:subscribe]

## Verification
- Run: `npm run test:focused`
