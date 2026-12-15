// The office floor's layout contract: the constants the scene reads (errand
// spots, coffee economy tiles, prop anchors, seat names, tileset URLs, palette,
// monitor gids), kept as data beside the map so OfficeFloor.tsx stays generic.
// There is one office: the default one.
//
// The engine (TiledMapRenderer / BFS pathfinding / Camera / sprite animation)
// is fully generic and needs no change.

import type { Texture } from 'pixi.js';
import { colors } from '@/design/tokens';
import {
  CAST_BY_NAME,
  getCastFrames,
  DEFAULT_CHARACTER,
  type CastMember,
  type OfficeCharacterName,
} from './cast';

import officeTilesetUrl from '@/assets/tilesets/office-tileset.png?url';
import a5FloorsWallsUrl from '@/assets/tilesets/a5-office-floors-walls.png?url';
import interiorsUrl from '@/assets/tilesets/interiors.png?url';
// .tmj is Tiled JSON; imported as raw text and parsed by the loader.
import officeMapRaw from '@/assets/maps/office.tmj?raw';
// The café (scripts/build-cafe-theme.py): a beachfront café with its own plan and tileset.
import cafeTilesetUrl from '@/assets/tilesets/cafe-tileset.png?url';
import cafeMapRaw from '@/assets/maps/cafe.tmj?raw';
import { OFFICE_FLOOR } from './framing';

export interface Tile { x: number; y: number; }
export type Facing = 'up' | 'down' | 'left' | 'right';

/** Kinds of small idle errands around the office (incl. plant watering).
 *  'smoke' is the boss special: cigar at the open window, god only. */
export type ErrandKind =
  | 'water' | 'window' | 'dispenser' | 'fridge' | 'shelf' | 'bin' | 'smoke';

/** One idle-errand anchor: a stand tile + facing, an `fx` tile for the ambient
 *  animation, a duration, and an optional god-only restriction. */
export interface ErrandSpot {
  kind: ErrandKind;
  stand: Tile;
  facing: Facing;
  fx: Tile;
  duration: number;
  godOnly?: boolean;
}

/** One tileset atlas + its placement in the global gid space. `embedded` marks
 *  the atlas whose metadata already lives inline in the map's own `tilesets[0]`
 *  (the loader keeps the map's copy and only patches the appended atlases). */
export interface TilesetEntry {
  url: string;
  embedded?: boolean;
  firstgid?: number;
  image?: string;
  imagewidth?: number;
  imageheight?: number;
  tilewidth?: number;
  tileheight?: number;
  columns?: number;
  tilecount?: number;
}

/** Desk-monitor overlay gids. The map paints an OFF monitor block; DeskScreen
 *  overlays the matching ON tiles while the desk's agent is seated. */
export interface MonitorConfig {
  /** gid of the OFF monitor block's top-left tile, as painted in the map. */
  offTopLeftGid: number;
  /** Matching ON tiles as [gid, dx, dy] relative to the block's top-left. */
  onGids: ReadonlyArray<readonly [number, number, number]>;
}

/** The coffee economy's fixed tiles: sideboard (mug rack) → counter machine →
 *  sink → back to the sideboard. `maxCups` caps the clean-mug stock. */
export interface CoffeeConfig {
  trayTile: Tile;
  trayStand: Tile;
  machineStand: Tile;
  sinkTile: Tile;
  sinkStand: Tile;
  maxCups: number;
  /** The tile the brewing steam rises from (drawn 6-9 px right of its left edge, just above its top). Unset: the
   *  office's counter machine, (26, 17). */
  machineFx?: Tile;
}

/** Clickable prop anchors (tile coords). calendar → TRIGGERS, boards → TASKS,
 *  clock → CLOSING TIME. */
export interface AnchorConfig {
  calendar: Tile;
  boards: Tile;
  clock: Tile;
  /** The ASK ME board's tile (drawn 25 px right of it). Unset: the office's (14, 10). */
  ask?: Tile;
}

/** Where a worker stands to pin a card on the task boards, take one, and file a done one. Unset: the office's. */
export interface BoardStands {
  pin: Tile;
  take: Tile;
  archive: Tile;
}

/** The café's live-decor layout (CafeDecor.ts), in map px unless named a tile. */
export interface CafeLayout {
  /** Left edge and top of the "STUDIO CAFÉ" neon; the OPEN sign hangs under it. */
  neon: { x: number; y: number };
  /** Light strands on the walls (under the people): [x0, x1, hook y, sag]. */
  strands: Array<[number, number, number, number]>;
  /** Light strands strung over the deck (over the people's heads): [x0, x1, hook y, sag]. */
  overhead: Array<[number, number, number, number]>;
  /** The ticket rail over the pass on the bar: one ticket per card in doing. */
  rail: { x0: number; x1: number; y: number; max: number };
  /** Where "ORDER UP!" rings out. */
  pass: { x: number; y: number };
  /** Laptops for the seats with no desk block (sofas, deckchairs, Michael's stool), on the table in front: the seat's spawn name,
   *  the laptop's bottom-centre and where the seated agent's coffee is parked, in map px. */
  loungeLaptops: Array<{ seat: string; x: number; y: number; cup: { x: number; y: number } }>;
  /** Top-left tiles of the window blocks (their glass shows the time of day). */
  windows: Tile[];
  /** The shoreline (map px y) and the sea below it, for the surf, the sparkles and the gulls. */
  sea: { y: number };
}

/** Theme palette. `background` is the canvas clear color; `noteColors` are the
 *  kanban note colors keyed by task status. */
export interface PaletteConfig {
  background: number;
  noteColors: Record<string, number>;
}

/** Per-theme cast loader — the indirection point so a future show can swap its
 *  own roster + sprite frames. The office theme points at cast.ts's exports. */
export interface ThemeCast {
  byName: Record<string, CastMember>;
  getFrames: (name: string) => Promise<Texture[][]>;
  defaultCharacter: string;
}

/** Everything the scene reads about the office. */
export interface ThemeConfig {
  /** Which built-in theme this is ('office' | 'cafe'); unset for an installed package. The floor reads it only to
   *  add a built-in theme's own live decor (the café's CafeDecor); seating and movement never depend on it. */
  id?: string;
  /** Raw Tiled JSON text; parsed + tileset-patched by themeLoader. */
  mapRaw: string;
  /** Ordered atlases — order matches both the texture load order and the map's
   *  tileset array (texture[i] ↔ tilesets[i]). */
  tilesets: TilesetEntry[];
  /** Desk-claim order, by spawn-point name (seat 0 = god / desk-ceo). */
  primarySeatNames: string[];
  /** Paired café table seats, in order. */
  cafeSeatNames: string[];
  /** Café standing spots: [spawn-point name, kind]. */
  cafeStands: ReadonlyArray<readonly [string, 'coffee' | 'vending']>;
  coffee: CoffeeConfig;
  anchors: AnchorConfig;
  errandSpots: ErrandSpot[];
  monitor: MonitorConfig;
  palette: PaletteConfig;
  cast: ThemeCast;
  /** Which way an agent faces on a seat, by spawn name, where the floor's own guess (the first blocked neighbour,
   *  up first) is wrong: a sofa with its back to a wall faces the room. Unset for the office. */
  seatFacing?: Record<string, Facing>;
  boardStands?: BoardStands;
  /** The café's live decor; only the café sets it. */
  cafe?: CafeLayout;
  /** The part of the map shown inside the shared edge (FloorEdge.tsx), in map px: the camera fits it and the canvas is its shape. */
  art: Readonly<{ x: number; y: number; w: number; h: number }>;
}

/** The office. */
export const OFFICE_THEME: ThemeConfig = {
  id: 'office',
  mapRaw: officeMapRaw,
  art: OFFICE_FLOOR,
  tilesets: [
    // office-tileset.png — embedded in the map (firstgid 1); keep the map's copy.
    { url: officeTilesetUrl, embedded: true },
    { url: a5FloorsWallsUrl, firstgid: 513, image: 'a5', imagewidth: 256, imageheight: 512, tilewidth: 16, tileheight: 16, columns: 16, tilecount: 512 },
    { url: interiorsUrl, firstgid: 1025, image: 'interiors', imagewidth: 256, imageheight: 1424, tilewidth: 16, tileheight: 16, columns: 16, tilecount: 1424 },
  ],
  primarySeatNames: [
    'desk-ceo',
    'pc-1', 'pc-2', 'pc-3', 'pc-4', 'pc-5', 'pc-6',
    'desk-chief-architect', 'desk-product-manager', 'desk-team-lead',
    'desk-backend-engineer', 'desk-ui-ux-expert', 'desk-data-engineer',
    'desk-project-manager', 'desk-market-researcher', 'desk-agent-organizer',
  ],
  cafeSeatNames: ['cafe-seat-1', 'cafe-seat-2', 'cafe-seat-3', 'cafe-seat-4'],
  cafeStands: [
    ['cafe-stand-coffee', 'coffee'],
    ['cafe-stand-vending', 'vending'],
  ],
  coffee: {
    trayTile: { x: 29, y: 15 },     // the sideboard (counter piece)
    trayStand: { x: 29, y: 16 },
    machineStand: { x: 26, y: 20 }, // below the counter machine
    sinkTile: { x: 28, y: 18 },     // free counter top, right end
    sinkStand: { x: 28, y: 20 },
    maxCups: 4,
  },
  anchors: {
    calendar: { x: 4, y: 1 },
    boards: { x: 6, y: 10 },
    clock: { x: 1, y: 1 },
  },
  errandSpots: [
    // plants (droplets ride on the character via startWatering)
    { kind: 'water', stand: { x: 2, y: 20 }, facing: 'left', fx: { x: 1, y: 20 }, duration: 4.5 },
    { kind: 'water', stand: { x: 22, y: 20 }, facing: 'right', fx: { x: 23, y: 20 }, duration: 4.5 },
    { kind: 'water', stand: { x: 30, y: 20 }, facing: 'right', fx: { x: 31, y: 20 }, duration: 4.5 },
    // the CEO office is the god's domain: its plant, window, cigar. Workers
    // never set foot in there for errands.
    { kind: 'water', stand: { x: 6, y: 4 }, facing: 'up', fx: { x: 6, y: 3 }, duration: 4.5, godOnly: true },
    { kind: 'smoke', stand: { x: 2, y: 3 }, facing: 'up', fx: { x: 2, y: 1 }, duration: 18, godOnly: true },
    { kind: 'water', stand: { x: 17, y: 4 }, facing: 'up', fx: { x: 17, y: 3 }, duration: 4.5 },
    // the two public wall windows — wind streaks drift into the room
    { kind: 'window', stand: { x: 10, y: 3 }, facing: 'up', fx: { x: 10, y: 1 }, duration: 5 },
    { kind: 'window', stand: { x: 15, y: 3 }, facing: 'up', fx: { x: 14, y: 1 }, duration: 5 },
    // water dispensers (hallway + the top-right corner one)
    { kind: 'dispenser', stand: { x: 16, y: 3 }, facing: 'down', fx: { x: 16, y: 4 }, duration: 3.5 },
    { kind: 'dispenser', stand: { x: 32, y: 4 }, facing: 'up', fx: { x: 32, y: 3 }, duration: 3.5 },
    // the café fridge (door light spills out) + the shelf beside it
    { kind: 'fridge', stand: { x: 29, y: 20 }, facing: 'up', fx: { x: 29, y: 19 }, duration: 3.2 },
    { kind: 'shelf', stand: { x: 30, y: 20 }, facing: 'up', fx: { x: 30, y: 18 }, duration: 4 },
    // garbage bins (entrance + café) — a paper ball arcs in
    { kind: 'bin', stand: { x: 18, y: 20 }, facing: 'left', fx: { x: 17, y: 20 }, duration: 2.6 },
    { kind: 'bin', stand: { x: 31, y: 16 }, facing: 'right', fx: { x: 32, y: 16 }, duration: 2.6 },
  ],
  monitor: {
    offTopLeftGid: 365,
    onGids: [
      [367, 0, 0], [368, 1, 0],
      [383, 0, 1], [384, 1, 1],
    ],
  },
  palette: {
    background: colors.ink[900],
    noteColors: { todo: 0xf2df8a, doing: 0x9ecbf0, blocked: 0xf0a3a3, done: 0xa8e0b0 },
  },
  cast: {
    byName: CAST_BY_NAME as Record<string, CastMember>,
    getFrames: (name: string) => getCastFrames(name as OfficeCharacterName),
    defaultCharacter: DEFAULT_CHARACTER,
  },
};

/** The café's own tileset, appended after the office's three (firstgid 1025 + 1424). Its first eight tiles are the
 *  laptop blocks, in the fixed order build-cafe-theme.py writes them; the sheet is padded to a fixed size. */
export const CAFE_FIRSTGID = 2449;

const CAFE_LOUNGE_SEATS = [
  'desk-s1', 'desk-s2', 'desk-s3', 'desk-s4', 'desk-s5', 'desk-s6',
  'desk-b1', 'desk-b2', 'desk-b3', 'desk-b4', 'desk-b5', 'desk-b6', 'desk-b7', 'desk-b8',
];

/** The café: a beachfront café with its own plan (scripts/build-cafe-theme.py, which names every tile below). Indoors
 *  the bar, a communal laptop table and two small ones; on the deck sofas facing the sea, two tables at the rail and
 *  the coffee-break tables under umbrellas; on the beach deckchairs. Its live touches (neon, lights, laptops, the
 *  order rail, the surf) are CafeDecor.ts. */
export const CAFE_THEME: ThemeConfig = {
  ...OFFICE_THEME,
  id: 'cafe',
  mapRaw: cafeMapRaw,
  tilesets: [
    ...OFFICE_THEME.tilesets,
    { url: cafeTilesetUrl, firstgid: CAFE_FIRSTGID, image: 'cafe', imagewidth: 256, imageheight: 768, tilewidth: 16, tileheight: 16, columns: 16, tilecount: 768 },
  ],
  // Seat 0 is Michael's, behind the bar. The rest spread the team round the café: the communal table, a deckchair,
  // a deck sofa, a table at the rail, indoors again, and so on.
  primarySeatNames: [
    'desk-ceo',
    'desk-c1', 'desk-b1', 'desk-s1', 'desk-d1', 'desk-i1', 'desk-c3', 'desk-b5', 'desk-s3',
    'desk-d2', 'desk-c5', 'desk-b3', 'desk-s5', 'desk-i2', 'desk-b7', 'desk-c2', 'desk-s2',
    'desk-b2', 'desk-c4', 'desk-s4', 'desk-b6', 'desk-s6', 'desk-b4', 'desk-b8',
  ],
  cafeSeatNames: ['cafe-seat-1', 'cafe-seat-2', 'cafe-seat-3', 'cafe-seat-4', 'cafe-seat-5', 'cafe-seat-6', 'cafe-seat-7', 'cafe-seat-8'],
  cafeStands: [
    ['cafe-stand-coffee', 'coffee'],   // the register
    ['cafe-stand-vending', 'vending'], // the pastry case
  ],
  coffee: {
    trayTile: { x: 22, y: 6 },      // clean cups on the bar
    trayStand: { x: 22, y: 7 },
    machineStand: { x: 24, y: 7 },  // before the espresso machine
    sinkTile: { x: 27, y: 6 },      // a bar sink
    sinkStand: { x: 27, y: 7 },
    maxCups: 4,
    machineFx: { x: 24, y: 5 },
  },
  anchors: {
    calendar: { x: 8, y: 1 },
    boards: { x: 9, y: 2 },
    clock: { x: 19, y: 1 },
    ask: { x: 14, y: 2 },
  },
  boardStands: { pin: { x: 11, y: 3 }, take: { x: 12, y: 3 }, archive: { x: 15, y: 3 } },
  errandSpots: [
    // plants indoors, on the deck and a palm on the beach
    { kind: 'water', stand: { x: 8, y: 4 }, facing: 'up', fx: { x: 8, y: 3 }, duration: 4.5 },
    { kind: 'water', stand: { x: 18, y: 4 }, facing: 'up', fx: { x: 18, y: 3 }, duration: 4.5 },
    { kind: 'water', stand: { x: 12, y: 8 }, facing: 'down', fx: { x: 12, y: 9 }, duration: 4.5 },
    { kind: 'water', stand: { x: 14, y: 10 }, facing: 'left', fx: { x: 13, y: 10 }, duration: 4.5 },
    { kind: 'water', stand: { x: 31, y: 13 }, facing: 'right', fx: { x: 32, y: 13 }, duration: 4.5 },
    { kind: 'water', stand: { x: 20, y: 15 }, facing: 'down', fx: { x: 20, y: 16 }, duration: 4.5 },
    // the boss's cigar by the sea, and his fridge and shelves behind the bar
    { kind: 'smoke', stand: { x: 17, y: 18 }, facing: 'down', fx: { x: 17, y: 19 }, duration: 18, godOnly: true },
    { kind: 'fridge', stand: { x: 31, y: 4 }, facing: 'up', fx: { x: 31, y: 3 }, duration: 3.2, godOnly: true },
    { kind: 'shelf', stand: { x: 22, y: 4 }, facing: 'up', fx: { x: 22, y: 3 }, duration: 4, godOnly: true },
    // the window, the bookshelf, the water station on the bar
    { kind: 'window', stand: { x: 4, y: 3 }, facing: 'up', fx: { x: 4, y: 1 }, duration: 5 },
    { kind: 'shelf', stand: { x: 6, y: 4 }, facing: 'up', fx: { x: 6, y: 3 }, duration: 4 },
    { kind: 'dispenser', stand: { x: 21, y: 7 }, facing: 'up', fx: { x: 21, y: 6 }, duration: 3.5 },
    // bins: the end of the bar, and by the deck steps
    { kind: 'bin', stand: { x: 20, y: 9 }, facing: 'up', fx: { x: 20, y: 8 }, duration: 2.6 },
    { kind: 'bin', stand: { x: 19, y: 12 }, facing: 'down', fx: { x: 19, y: 13 }, duration: 2.6 },
  ],
  // The sofas and deckchairs face the sea (the floor's own guess would face their backrests).
  seatFacing: Object.fromEntries(CAFE_LOUNGE_SEATS.map((n) => [n, 'down' as Facing])),
  cafe: {
    neon: { x: 404, y: 18 },
    strands: [[18, 140, 12, 3], [158, 298, 12, 3], [326, 526, 10, 2]],
    overhead: [[16, 200, 156, 6], [208, 330, 156, 5], [338, 526, 156, 6]],
    rail: { x0: 449, x1: 478, y: 78, max: 4 },
    pass: { x: 463, y: 76 },
    loungeLaptops: [
      { seat: 'desk-ceo', x: 424, y: 104, cup: { x: 430, y: 105 } }, // Michael's, on the bar
      { seat: 'desk-s1', x: 35, y: 197, cup: { x: 26, y: 198 } },
      { seat: 'desk-s2', x: 45, y: 197, cup: { x: 50, y: 198 } },
      { seat: 'desk-s3', x: 99, y: 197, cup: { x: 90, y: 198 } },
      { seat: 'desk-s4', x: 109, y: 197, cup: { x: 114, y: 198 } },
      { seat: 'desk-s5', x: 163, y: 197, cup: { x: 154, y: 198 } },
      { seat: 'desk-s6', x: 173, y: 197, cup: { x: 178, y: 198 } },
      { seat: 'desk-b1', x: 37, y: 278, cup: { x: 42, y: 279 } },
      { seat: 'desk-b2', x: 69, y: 278, cup: { x: 74, y: 279 } },
      { seat: 'desk-b3', x: 133, y: 278, cup: { x: 138, y: 279 } },
      { seat: 'desk-b4', x: 165, y: 278, cup: { x: 170, y: 279 } },
      { seat: 'desk-b5', x: 357, y: 278, cup: { x: 362, y: 279 } },
      { seat: 'desk-b6', x: 389, y: 278, cup: { x: 394, y: 279 } },
      { seat: 'desk-b7', x: 453, y: 278, cup: { x: 458, y: 279 } },
      { seat: 'desk-b8', x: 485, y: 278, cup: { x: 490, y: 279 } },
    ],
    windows: [{ x: 4, y: 1 }],
    sea: { y: 304 },
  },
  monitor: {
    offTopLeftGid: CAFE_FIRSTGID,
    onGids: [
      [CAFE_FIRSTGID + 4, 0, 0], [CAFE_FIRSTGID + 5, 1, 0],
      [CAFE_FIRSTGID + 6, 0, 1], [CAFE_FIRSTGID + 7, 1, 1],
    ],
  },
  // The board's note colours stay the office's: they carry meaning (todo, doing, blocked, done), not decoration.
  palette: { ...OFFICE_THEME.palette, background: 0x1d3b4a },
};

/** Built-in theme ids: always offered in Settings, never installed or deleted. */
export const BUILTIN_THEME_IDS = ['office', 'cafe'] as const;

/** Resolves the office's active theme (Phase 8): the built-in office for
 *  `'office'`/empty/anything that fails to load, or an installed package
 *  merged with the BUILT-IN cast — a package re-skins the environment only
 *  (see shared/officeThemePackage.ts's header for why). Never throws: a
 *  theme that was deleted from disk after being selected, or is simply
 *  corrupt, falls back to the office rather than leaving the floor blank. */
export async function resolveActiveTheme(themeId: string | undefined): Promise<ThemeConfig> {
  if (!themeId || themeId === 'office') return OFFICE_THEME;
  if (themeId === 'cafe') return CAFE_THEME;
  try {
    const res = await window.cth.officeThemesLoad(themeId);
    if (!res.ok || !res.theme) return OFFICE_THEME;
    return { ...(res.theme as unknown as Omit<ThemeConfig, 'cast'>), cast: OFFICE_THEME.cast };
  } catch {
    return OFFICE_THEME;
  }
}
