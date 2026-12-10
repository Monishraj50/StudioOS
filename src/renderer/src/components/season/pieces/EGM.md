# pieces

## Overview
Small decorative SVG pieces used by the Halloween seasonal theme (candle, ghost, grave web, night cobwebs/spider/bat), re-exported from a single index.

## Interface
- `Wick()`, `Flame({ height })` [Candle.tsx]
- `Ghost({ face, size })`, `GhostFace` type [Ghost.tsx]
- `WebStrands({ size })` [Grave.tsx]
- `Cobweb({ size })`, `Spider({ width })`, `Bat({ className })` [Night.tsx]
- `index.ts` re-exports: `Ghost`, `GhostFace`, `Wick`, `Flame`, `Cobweb`, `Spider`, `Bat`, `WebStrands` [pieces/index.ts]

## Invariants
- None

## Side Effects
- None

## Verification
- Run: `npm run test:focused`
