# git

## Overview
Commit-graph rendering for a single repo view: lane layout math plus the SVG component that draws it.

## Interface
- `CommitGraphProps { commits, currentBranch?, onCommitClick? }`, `CommitGraph({ commits, currentBranch, onCommitClick })` [git/CommitGraph.tsx]
- `CommitInput`, `CommitLayout`, `GraphLayout`, `layoutGraph(commits): GraphLayout`, `LANE_COLORS` [git/graph.ts]

## Invariants
- `CommitGraph` renders `null` when `commits.length === 0` [git/CommitGraph.tsx:CommitGraph]
- `MAX_LANES = 6`; lanes beyond index 5 are clamped via modulo into the last color [git/CommitGraph.tsx:MAX_LANES]
- A parent outside the fetched commit window draws a line to the bottom edge rather than being dropped [git/CommitGraph.tsx: svg path]
- `cleanRefs` strips empty/`'HEAD'` ref entries and de-duplicates [git/CommitGraph.tsx:cleanRefs]
- Trailing empty lanes are trimmed after each commit is processed [git/graph.ts:layoutGraph]
- A commit's first parent continues in its own lane; additional parents take the leftmost free lane or a new one [git/graph.ts:layoutGraph]

## Side Effects
- None

## Verification
- Run: `npm run test:focused`
