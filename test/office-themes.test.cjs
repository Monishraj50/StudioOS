'use strict';

/**
 * Office theme packages (Phase 8): manifest validation, install/list/load/
 * delete against a real throwaway tmp dir (no Electron, no app.getPath —
 * every function takes `themesRoot` directly, see main/officeThemes.ts).
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');

const { validateManifest, VALID_THEME_ID } = loadTs('src/shared/officeThemePackage.ts');
const { installTheme, listThemes, loadTheme, deleteTheme } = loadTs('src/main/officeThemes.ts');

function tmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

/** A minimal but fully valid manifest + the files it names, written into `dir`. */
function writeValidPackage(dir, overrides = {}) {
  const manifest = {
    id: 'library', name: 'Library', mapFile: 'map.tmj',
    tilesets: [{ file: 'tiles.png', embedded: true }],
    primarySeatNames: ['desk-ceo', 'desk-1'],
    cafeSeatNames: [], cafeStands: [],
    coffee: { trayTile: { x: 0, y: 0 }, trayStand: { x: 0, y: 0 }, machineStand: { x: 0, y: 0 }, sinkTile: { x: 0, y: 0 }, sinkStand: { x: 0, y: 0 }, maxCups: 4 },
    anchors: { calendar: { x: 0, y: 0 }, boards: { x: 0, y: 0 }, clock: { x: 0, y: 0 } },
    errandSpots: [],
    monitor: { offTopLeftGid: 1, onGids: [[2, 0, 0]] },
    palette: { background: 0x000000, noteColors: {} },
    art: { x: 0, y: 0, w: 100, h: 100 },
    ...overrides
  };
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
  fs.writeFileSync(path.join(dir, 'map.tmj'), JSON.stringify({ tilesets: [{}] }));
  fs.writeFileSync(path.join(dir, 'tiles.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47])); // PNG magic, fake body
  return manifest;
}

test('VALID_THEME_ID accepts lowercase-hyphen ids and rejects traversal/garbage', () => {
  assert.ok(VALID_THEME_ID.test('library'));
  assert.ok(VALID_THEME_ID.test('old-library-2'));
  assert.equal(VALID_THEME_ID.test('../escape'), false);
  assert.equal(VALID_THEME_ID.test('Library'), false);
  assert.equal(VALID_THEME_ID.test(''), false);
  assert.equal(VALID_THEME_ID.test('a/b'), false);
});

test('validateManifest: a complete manifest with every referenced file present passes', () => {
  const manifest = writeValidPackage(tmpDir('theme-valid-'));
  const r = validateManifest(manifest, () => true);
  assert.equal(r.ok, true);
});

test('validateManifest: rejects a missing referenced tileset file', () => {
  const manifest = writeValidPackage(tmpDir('theme-missing-'));
  const r = validateManifest(manifest, (rel) => rel !== 'tiles.png');
  assert.equal(r.ok, false);
  assert.match(r.error, /tiles\.png/);
});

test('validateManifest: rejects a bad id even if every file exists', () => {
  const manifest = { ...writeValidPackage(tmpDir('theme-badid-')), id: 'NOT valid!' };
  const r = validateManifest(manifest, () => true);
  assert.equal(r.ok, false);
});

test('installTheme: copies exactly the manifest + named files, nothing extra, into themesRoot/<id>', () => {
  const source = tmpDir('theme-src-');
  writeValidPackage(source);
  fs.writeFileSync(path.join(source, 'unrelated-notes.txt'), 'not part of the package');
  const themesRoot = tmpDir('theme-root-');

  const result = installTheme(source, themesRoot);
  assert.equal(result.ok, true);
  assert.equal(result.id, 'library');

  const installedFiles = fs.readdirSync(path.join(themesRoot, 'library')).sort();
  assert.deepEqual(installedFiles, ['manifest.json', 'map.tmj', 'tiles.png']);
});

test('installTheme: refuses an invalid package (missing file) without creating anything', () => {
  const source = tmpDir('theme-src-bad-');
  const manifest = writeValidPackage(source);
  fs.rmSync(path.join(source, 'tiles.png'));
  const themesRoot = tmpDir('theme-root-bad-');

  const result = installTheme(source, themesRoot);
  assert.equal(result.ok, false);
  assert.equal(fs.existsSync(path.join(themesRoot, manifest.id)), false);
});

test('installTheme twice with the same id reinstalls (overwrite), not an error', () => {
  const source = tmpDir('theme-src-reinstall-');
  writeValidPackage(source);
  const themesRoot = tmpDir('theme-root-reinstall-');

  assert.equal(installTheme(source, themesRoot).ok, true);
  assert.equal(installTheme(source, themesRoot).ok, true);
  assert.equal(listThemes(themesRoot).length, 1);
});

test('listThemes: skips a folder with no readable manifest instead of throwing', () => {
  const themesRoot = tmpDir('theme-root-list-');
  const goodDir = path.join(themesRoot, 'library');
  fs.mkdirSync(goodDir, { recursive: true });
  writeValidPackage(goodDir);
  fs.mkdirSync(path.join(themesRoot, 'junk'), { recursive: true }); // no manifest.json at all

  const list = listThemes(themesRoot);
  assert.deepEqual(list, [{ id: 'library', name: 'Library' }]);
});

test('loadTheme: returns render-ready data with tilesets as data: URIs, not file paths', () => {
  const source = tmpDir('theme-src-load-');
  writeValidPackage(source);
  const themesRoot = tmpDir('theme-root-load-');
  installTheme(source, themesRoot);

  const loaded = loadTheme(themesRoot, 'library');
  assert.ok(loaded);
  assert.equal(JSON.parse(loaded.mapRaw).tilesets.length, 1);
  assert.equal(loaded.tilesets.length, 1);
  assert.match(loaded.tilesets[0].url, /^data:image\/png;base64,/);
  assert.equal(loaded.tilesets[0].embedded, true);
  assert.equal(loaded.art.w, 100);
});

test('loadTheme: an id that was never installed is null, not an error', () => {
  assert.equal(loadTheme(tmpDir('theme-root-empty-'), 'never-installed'), null);
});

test('loadTheme: refuses a path-traversal id before touching the filesystem', () => {
  assert.equal(loadTheme('/tmp', '../../etc'), null);
});

test('deleteTheme: removes an installed theme; deleting twice is not an error', () => {
  const source = tmpDir('theme-src-del-');
  writeValidPackage(source);
  const themesRoot = tmpDir('theme-root-del-');
  installTheme(source, themesRoot);
  assert.equal(listThemes(themesRoot).length, 1);

  assert.equal(deleteTheme(themesRoot, 'library').ok, true);
  assert.equal(listThemes(themesRoot).length, 0);
  assert.equal(deleteTheme(themesRoot, 'library').ok, true, 'deleting an already-gone theme is not an error');
});
