'use strict';

// The Café theme is a beachfront café with its own plan (scripts/build-cafe-theme.py). Everything that makes agents
// sit, walk, take breaks and run errands reads the map's collision, spawn points and zones, and CAFE_THEME in
// themeRegistry.ts names tiles on that map: these tests keep the two in step.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');

const REPO = path.resolve(__dirname, '..');
const MAPS = path.join(REPO, 'src/renderer/src/assets/maps');
const office = JSON.parse(fs.readFileSync(path.join(MAPS, 'office.tmj'), 'utf8'));
const cafe = JSON.parse(fs.readFileSync(path.join(MAPS, 'cafe.tmj'), 'utf8'));
const registry = fs.readFileSync(path.join(REPO, 'src/renderer/src/scene/office/themeRegistry.ts'), 'utf8');
// CAFE_THEME's own text (it is the last theme in the file, before the built-in ids)
const cafeTheme = registry.slice(registry.indexOf('export const CAFE_THEME'), registry.indexOf('export const BUILTIN_THEME_IDS'));
const { findPath } = loadTs('src/renderer/src/scene/office/pathfinding.ts');

const ID = 0x1fffffff;
const layer = (m, name) => m.layers.find((l) => l.name === name);
const W = cafe.width;
const at = (m, name, x, y) => (layer(m, name).data[y * W + x] ?? 0) & ID;
const spawns = (m) => new Map(layer(m, 'spawn-points').objects.map((o) => [o.name, { x: Math.floor(o.x / 16), y: Math.floor(o.y / 16) }]));
const firstgid = Number(/CAFE_FIRSTGID = (\d+)/.exec(registry)[1]);
const tiles = (re) => [...cafeTheme.matchAll(re)].map((m) => ({ x: +m[1], y: +m[2] }));

/** The renderer's walkability: collision, then seat/desk/entrance spawn tiles forced walkable. */
function walkable(m) {
  const col = layer(m, 'collision').data;
  const forced = new Set();
  for (const [name, p] of spawns(m)) if (['desk-', 'pc-', 'warroom-', 'entrance'].some((k) => name.startsWith(k))) forced.add(`${p.x},${p.y}`);
  return {
    width: m.width, height: m.height,
    isWalkable: (x, y) => x >= 0 && y >= 0 && x < m.width && y < m.height && (forced.has(`${x},${y}`) || (col[y * m.width + x] & ID) === 0),
  };
}

test('the café map has the office\'s size and the layers and zones the floor reads', () => {
  assert.equal(cafe.width, office.width);
  assert.equal(cafe.height, office.height);
  assert.equal(cafe.tilewidth, office.tilewidth);
  for (const name of ['floor', 'walls', 'furniture-below', 'furniture-above', 'collision', 'spawn-points', 'zones']) {
    assert.ok(layer(cafe, name), `layer ${name}`);
  }
  const zones = layer(cafe, 'zones').objects.map((o) => o.name);
  assert.ok(zones.includes('boardroom') && zones.includes('cafeteria'), zones.join(', '));
});

test('every seat, café seat and stand the theme names is on the map and reachable from the beach', () => {
  const sp = spawns(cafe);
  const grid = walkable(cafe);
  const door = sp.get('entrance');
  assert.ok(door, 'entrance');
  const names = [...new Set([...cafeTheme.matchAll(/'((?:desk|cafe-seat|cafe-stand)-[a-z0-9-]+)'/g)].map((m) => m[1]))];
  assert.ok(names.length >= 30, `the café lists its seats (${names.length})`);
  for (const name of names) {
    const p = sp.get(name);
    assert.ok(p, `${name} exists`);
    assert.ok(findPath(grid, door, p), `${name} is reachable`);
  }
  // errand stands, the coffee run's stands and the board stands: free floor, reachable
  const stands = [
    ...tiles(/stand: \{ x: (\d+), y: (\d+) \}/g),
    ...tiles(/(?:trayStand|machineStand|sinkStand|pin|take|archive): \{ x: (\d+), y: (\d+) \}/g),
  ];
  assert.ok(stands.length >= 20, `found ${stands.length} stands`);
  for (const s of stands) assert.ok(findPath(grid, door, s), `stand ${s.x},${s.y} is reachable`);
});

test('every seat is a laptop desk, a lounge seat with its laptop, or Michael\'s stool', () => {
  const sp = spawns(cafe);
  const primary = [...(/primarySeatNames: \[([^\]]*)\]/.exec(cafeTheme)[1]).matchAll(/'([^']+)'/g)].map((m) => m[1]);
  const lounge = new Set([...cafeTheme.matchAll(/\{ seat: '([^']+)', x: \d+, y: \d+, cup: \{ x: \d+, y: \d+ \} \}/g)].map((m) => m[1]));
  const facing = [...(/CAFE_LOUNGE_SEATS = \[([^\]]*)\]/.exec(cafeTheme) ?? /CAFE_LOUNGE_SEATS = \[([^\]]*)\]/.exec(registry))[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  assert.equal(primary[0], 'desk-ceo');
  assert.equal(new Set(primary).size, primary.length, 'no seat listed twice');
  let desks = 0;
  for (const name of primary.slice(1)) {
    const p = sp.get(name);
    const desk = at(cafe, 'furniture-above', p.x, p.y - 2) === firstgid && at(cafe, 'furniture-above', p.x + 1, p.y - 1) === firstgid + 3;
    if (desk) desks++;
    else {
      assert.ok(lounge.has(name), `${name}: neither a laptop desk nor a lounge seat with a laptop`);
      assert.ok(facing.includes(name), `${name}: a lounge seat faces the sea`);
    }
  }
  assert.ok(desks >= 9, `found ${desks} laptop desks`);
  // every lounge laptop belongs to a seat on the map
  for (const name of lounge) assert.ok(sp.get(name), `${name} exists`);
});

test('the coffee-break seats come in pairs across a table', () => {
  const sp = spawns(cafe);
  const col = layer(cafe, 'collision').data;
  const names = [...cafeTheme.matchAll(/'(cafe-seat-\d+)'/g)].map((m) => m[1]);
  assert.ok(names.length >= 4 && names.length % 2 === 0);
  for (let i = 0; i < names.length; i += 2) {
    const a = sp.get(names[i]);
    const b = sp.get(names[i + 1]);
    assert.equal(a.x, b.x, `${names[i]} and ${names[i + 1]} share a column`);
    assert.equal(b.y - a.y, 2, `${names[i]} and ${names[i + 1]} sit two apart`);
    assert.ok(col[(a.y + 1) * W + a.x], `a table between ${names[i]} and ${names[i + 1]}`);
  }
});

test('the café tileset image matches what the registry and the map say about it', () => {
  const png = fs.readFileSync(path.join(REPO, 'src/renderer/src/assets/tilesets/cafe-tileset.png'));
  const w = png.readUInt32BE(16);
  const h = png.readUInt32BE(20);
  assert.equal(w, 256);
  assert.match(registry, new RegExp(`image: 'cafe', imagewidth: 256, imageheight: ${h},`));
  assert.match(registry, new RegExp(`tilecount: ${(h / 16) * 16} }`));
  const ts = cafe.tilesets.find((t) => t.name === 'cafe');
  assert.equal(ts.firstgid, firstgid);
  assert.equal(ts.imageheight, h);
  // no tile on the map points past the end of the café sheet
  const last = ts.firstgid + (h / 16) * 16 - 1;
  for (const l of cafe.layers) if (l.type === 'tilelayer' && l.name !== 'collision') for (const g of l.data) assert.ok((g & ID) <= last, `gid ${g & ID} in ${l.name}`);
});
