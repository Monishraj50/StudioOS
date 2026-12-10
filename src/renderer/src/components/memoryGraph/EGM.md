# memoryGraph

## Overview
Pure data-shaping layer for the memory graph visualization: builds the node/edge graph from agents + message log + memories, extracts topics, and computes a force-directed layout. No React, no IPC.

## Interface
- `AgentNode`, `TopicNode`, `TaskNode`, `PseudoNode`, `GraphNode`, `GraphEdge`, `GraphData`, `MinimalAgent`, `MessageLogEntry`, `BuildOpts`, `buildGraph(agents, log, opts?): GraphData` [buildGraph.ts]
- `Topic`, `TopicResult`, `extractTopics(memories, max = 24): TopicResult` [extractTopics.ts]
- `LayoutNode`, `LayoutEdge`, `LayoutOpts`, `Positions`, `forceLayout(nodes, edges, opts): Positions` [forceLayout.ts]

## Invariants
- Pair aggregation uses a canonical key `a < b ? a\u0000b : b\u0000a` [buildGraph.ts:sortedPairKey]
- `degree` counts agents only, never pseudo nodes [buildGraph.ts:degree]
- Unknown endpoint ids resolve to `null` and are skipped [buildGraph.ts:resolve]
- `extractTopics` keeps a topic only when `agents.size >= 2`, caps results via `slice(0, max)`, sorted by weight desc then label [extractTopics.ts:extractTopics]
- `isUsable` requires length 3-40, not in the stop set, not pure numeric, and contains a letter [extractTopics.ts:isUsable]
- `forceLayout` seeding is deterministic (phyllotaxis spiral, no `Math.random`); pinned nodes stay fixed through the integration loop; positions are clamped into `[padding, dimension-padding]` [forceLayout.ts:forceLayout]

## Side Effects
- None

## Verification
- Run: `npm run test:focused`
