# scene

## Overview
Top of the Pixi.js scene tree: a small direct module probing WebGL/graphics capability, plus the `office` package containing the full virtual-office floor renderer.

## Interface
- `graphicsStatusOnce()`, `floorPowerPreference()`, `webglRendererName(gl)`, `recordFloorRenderer(app)`, `currentRendererName()`, `probeWebglRenderer()` [graphicsProbe.ts]
- Subdirectory: [./office/EGM.md](./office/EGM.md) — the Pixi office-floor renderer (camera, characters, map, costumes, decor)

## Invariants
- `webglRendererName` returns `null` if `gl` is falsy or lacks `getExtension` [graphicsProbe.ts:webglRendererName]
- `recordFloorRenderer` never throws out of a floor's init — it is explicitly "best-effort" via try/catch [graphicsProbe.ts:recordFloorRenderer]

## Side Effects
- `window.cth.graphicsStatus()` IPC call, memoized once per renderer [graphicsProbe.ts:graphicsStatusOnce]
- Module-level `lastRenderer` mutation [graphicsProbe.ts:recordFloorRenderer]
- Creates a throwaway `<canvas>`, requests a webgl2/webgl context, and releases it via `WEBGL_lose_context` [graphicsProbe.ts:probeWebglRenderer]

## Verification
- Run: `npm run test:focused`
