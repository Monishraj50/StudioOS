# office

## Overview
The Pixi.js-rendered virtual office floor: `OfficeFloor.tsx` is the single React entry point that owns the Pixi `Application`, agent-to-character sync, task boards, café/break/errand/coffee-run simulation, and message-envelope animations. The rest of the directory supplies the building blocks it composes — camera, character sprites/animation, costumes/portraits, pathfinding, the Tiled map renderer, seasonal decor, thought/tool speech bubbles, theme/cast registries, and WebGL recovery helpers.

## Interface
- `OfficeFloor()` — the only exported symbol; renders the Pixi canvas host [OfficeFloor.tsx]
- `Camera` — viewport pan/zoom/follow controller [Camera.ts]
- `Character`, `CharacterAnimation`, `StatusGlyph`, `paintCup` — the per-agent sprite+behavior object (walk/sit/carry/cheer/thought bubble/status glyph) [Character.ts]
- `CharacterSprite`, `Direction`, `AnimState` — low-level animated-sprite frame driver [CharacterSprite.ts]
- `DeskScreen`, `MONITOR_OFF_TOPLEFT_GID` — desk monitor on/off overlay [DeskScreen.ts]
- `FloorEdge`, `FloorInner` — aspect-fit framing wrapper around the canvas [FloorEdge.tsx]
- `MessageEnvelope`, `MessageAct` — flying message animation between two agents [MessageEnvelope.ts]
- `SeasonDecor`, `DUSK_ALPHA`, `SeasonDecorOptions` — Halloween floor decorations (lamps, cobwebs, pumpkins) [SeasonDecor.ts]
- `ThoughtBubble` — per-agent speech/thought bubble [ThoughtBubble.ts]
- `TiledMap`, `TiledLayer`, `TiledObject`, `TiledTilesetRef`, `ZoneRect`, `Point`, `TiledMapRenderer` — Tiled JSON map loader/renderer, walkability and spawn/zone queries [TiledMapRenderer.ts]
- `toolIcon`, `ToolBubble` — per-agent "using tool X" bubble [ToolBubble.ts]
- `setCustomAvatars`, `customAvatars`, `getCustomAvatar`, `avatarsVersion`, `subscribeAvatars` — custom-avatar registry (fed by the store, never persisted here) [avatarRegistry.ts]
- `BreakSpot`, `pickSoloLine`, `pickExchange` — cafeteria flavor-text picker [cafeteriaLines.ts]
- `getCastFrames`, `paintCastPortrait`, plus re-exports `OFFICE_CAST`, `CAST_BY_NAME`, `DEFAULT_CHARACTER`, `castMemberFor`, `hexToNumber`, `OfficeCharacterName`, `CastMember` [cast.ts]
- `BuiltinCharacterName`, `OfficeCharacterName`, `CastMember`, `OFFICE_CAST`, `CAST_BY_NAME`, `DEFAULT_CHARACTER`, `isBuiltinCharacter`, `castMemberFor`, `hexToNumber`, `PORTRAIT_W`, `PORTRAIT_H` [castRoster.ts]
- `COSTUMES`, `Costume`, `CAST_COSTUMES`, `POOL`, `costumeForRecipe`, `costumeRecipe`, `paintCostume` [costumes.ts]
- `timeScaledLerp` [easing.ts]
- `FloorPauseInputs`, `floorPaused`, `applyFloorPause`, `drawOnceWhilePaused`, `drawSettledWhilePaused`, `FLOOR_MAX_FPS` [floorPause.ts]
- `OFFICE_ART`, `OFFICE_FLOOR`, `OFFICE_EDGE`, `floorEdge`, `fitRect` [framing.ts]
- `GlRecoveryOptions`, `DEFAULT_MAX_REBUILDS`, `DEFAULT_REBUILD_DELAY_MS`, `installContextLossRecovery`, `DEFAULT_MAX_INIT_RETRIES`, `isContextUnavailableError`, `InitFailurePlan`, `planInitFailure` [glRecovery.ts]
- `Walkable`, `findPath`, `PathStep`, `advanceAlongPath` [pathfinding.ts]
- `PORTRAIT_W`/`PORTRAIT_H` (re-export), `SCENE_W`, `SCENE_H`, `SKIN_SWATCHES`, `CAST_RECIPES`, `resolveRecipe`, `SceneFrames`, `setCostumeOverride`, `costumesOn`, `costumeOf`, `portraitBufFor`, `portraitBuf`, `sceneFrameBufsFor`, `sceneFrameBufs`, `paintPortrait`, `paintRecipe`, `paintSceneFrame` [portraitArt.ts]
- `PlanTile`, `HalloweenPlanInput`, `PlanProp`, `PlanPumpkin`, `PlanCobweb`, `PlanLamp`, `HalloweenPlan`, size constants, `planHalloween` [seasonPlan.ts]
- `resolveThemeMap`, `themeTilesetUrls` [themeLoader.ts]
- `Tile`, `Facing`, `ErrandKind`, `ErrandSpot`, `TilesetEntry`, `MonitorConfig`, `CoffeeConfig`, `AnchorConfig`, `PaletteConfig`, `ThemeCast`, `ThemeConfig`, `OFFICE_THEME` [themeRegistry.ts]

## Invariants
- Seat 0 (`desk-ceo`) is reserved for the god agent; all other agents claim seats from index 1 [OfficeFloor.tsx]
- An agent mid-`addCharacter` is tracked so the roster sync cannot double-add it while orphaning its seat [OfficeFloor.tsx]
- In-flight message envelopes are capped at `MAX_ENVELOPES` (16); an agent never mails itself [OfficeFloor.tsx]
- Clean coffee cups are clamped to `[0, MAX_CUPS]`; a coffee run only consumes a cup if one is available, else emits `office.mugs.empty` [OfficeFloor.tsx]
- The café room is capped at 4 occupants before a new break is allowed to start [OfficeFloor.tsx:updateCafeteria]
- A finishing-work cheer only fires if the busy stretch lasted at least `CHEER_MIN_BUSY_MS` (60000ms) [OfficeFloor.tsx]
- The orchestrator (god agent) returns to its reserved chair whenever it has something on (any status but idle/success); idle, it roams, takes coffee breaks and runs its own (`godOnly`) errands like the others [OfficeFloor.tsx]
- A 'doing' task with no resolvable runtime still appears on the board (as a doing-colored note) rather than disappearing [OfficeFloor.tsx:drawTaskBoard]
- A stale/torn-down mount is guarded via `mountIdRef` before any async continuation touches state [OfficeFloor.tsx]
- Frame rate is capped at `FLOOR_MAX_FPS` regardless of display refresh rate [OfficeFloor.tsx, floorPause.ts]
- `Camera.nudgeToward`/`setViewSize`'s auto-fit are both disabled while `manualOverride` is true; `focusOn`'s zoom is clamped to `[minZoom, 4]` [Camera.ts]
- `Character.cheer()` is a no-op while sitting; `setCupOnDesk` is a no-op without a cup spot; `faceDirection` is a no-op mid-walk or seated [Character.ts]
- `CharacterSprite.setAnimation` is a no-op if animation+direction are unchanged; left-facing is rendered via horizontal flip of the right-facing row, never a separate asset [CharacterSprite.ts]
- `DeskScreen.setOn`/`.update` are no-ops when the requested/current state already matches or the screen is off [DeskScreen.ts]
- `MessageEnvelope`'s flight duration is clamped to `[0.8s, 2.0s]`; it transitions flight→burst→finished exactly once each [MessageEnvelope.ts]
- `findPath` returns `null` if the goal tile isn't walkable; `advanceAlongPath` spends its full movement budget every frame so distance is purely a function of elapsed time [pathfinding.ts]
- `glRecovery.ts`'s context-loss handler must call `preventDefault()` or the browser never returns the context; rebuild attempts are capped at `max` [glRecovery.ts]
- `portraitArt.ts`'s `CAST_RECIPES` is exhaustive over `BuiltinCharacterName` (enforced at compile time); its bitmap caches are capped at 512 entries and keyed by recipe content, not name, so an edited custom avatar simply misses rather than needing invalidation [portraitArt.ts]
- `seasonPlan.ts`'s pumpkin/cobweb/lamp placement rules only select specific wall/floor adjacency patterns (documented per-rule in file) and lamp picks enforce a minimum `LAMP_GAP` (3 tiles) between any two chosen lamps [seasonPlan.ts]
- `SeasonDecor`'s red lamps are lit whenever decor is on — an explicit override of the season's "no red" rule, scoped to this one light [SeasonDecor.ts]
- `TiledMapRenderer.textureForGid` allocates a fresh Texture per call and must not be called per-frame (documented leak risk); seat/desk/warroom/entrance tiles are forced walkable even though their base tile is marked non-walkable in the collision layer [TiledMapRenderer.ts]
- `avatarRegistry.setCustomAvatars` drops any entry that fails `normalizeCustomAvatar` so a broken/future config can't crash the picker, and de-dupes by id [avatarRegistry.ts]
- `cast.ts`'s frame cache key includes the avatar recipe content and costume state, so editing a custom avatar or toggling the season always produces fresh textures [cast.ts]

## Side Effects
- `OfficeFloor.tsx` owns a full Pixi `Application` lifecycle: creates/destroys the renderer, installs WebGL context-loss recovery, polls `window.cth.hiveTasks()` on an interval for the task board, subscribes to `window.cth.onHiveMessage`/a demo `cth:demo-handoff` DOM event for message envelopes, subscribes to avatar/season change notifications, observes window resize/visibility, and mutates the DOM under its host div directly; clicking the wall calendar/board/clock routes into the app store or calls `window.close()` [OfficeFloor.tsx]
- `Camera.update` mutates the externally-owned Pixi `Container` passed into its constructor every frame [Camera.ts]
- `Character`/`CharacterSprite`/`MessageEnvelope`/`ThoughtBubble`/`ToolBubble`/`DeskScreen` all mutate Pixi scene-graph objects (add/removeChild, Graphics redraw) and call `.destroy()` on teardown [Character.ts, CharacterSprite.ts, MessageEnvelope.ts, ThoughtBubble.ts, ToolBubble.ts, DeskScreen.ts]
- `FloorEdge` creates/disconnects a `ResizeObserver` [FloorEdge.tsx]
- `glRecovery.ts` adds/removes a `webglcontextlost` canvas listener and schedules rebuilds via `setTimeout` (or an injected scheduler) [glRecovery.ts]
- `floorPause.ts` starts/stops Pixi `Ticker` instances and mutates `ticker.maxFPS` [floorPause.ts]
- `portraitArt.ts`/`cast.ts` create DOM `<canvas>` elements and write pixel data via `CanvasRenderingContext2D` to build sprite textures [portraitArt.ts, cast.ts]
- `avatarRegistry.ts` mutates module-level registry state and notifies subscribers [avatarRegistry.ts]

## Verification
- Run: `npm run test:focused`
