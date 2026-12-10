'use strict';

/**
 * REPO-MAP generator (Phase 7): the pure export extractor + markdown builder
 * (shared/repoMap.ts), and the real directory walk (main/repoMapGenerator.ts)
 * against a throwaway tmp tree — confirming node_modules is skipped and a
 * binary file doesn't crash the scan.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');

const { extractExports, buildRepoMap } = loadTs('src/shared/repoMap.ts');
const { generateRepoMap } = loadTs('src/main/repoMapGenerator.ts');

test('extractExports finds every top-level export kind, in source order', () => {
  const content = [
    'export function foo() {}',
    'export class Bar {}',
    'export interface Baz {}',
    'export type Qux = string;',
    'export const n = 1;',
    'export enum Color { Red }',
    'export default function Main() {}'
  ].join('\n');
  const found = extractExports(content);
  assert.deepEqual(found.map((s) => s.name), ['foo', 'Bar', 'Baz', 'Qux', 'n', 'Color', 'Main']);
  assert.deepEqual(found.map((s) => s.kind), ['function', 'class', 'interface', 'type', 'const', 'enum', 'default']);
});

test('extractExports ignores a non-top-level (indented) export', () => {
  const content = 'function outer() {\n  export const nope = 1;\n}'; // not valid TS, but the regex only cares about column 0
  assert.deepEqual(extractExports(content), []);
});

test('buildRepoMap lists every file and nests its exports as bullets; an export-less file is tree-only', () => {
  const md = buildRepoMap([
    { path: 'src/a.ts', content: 'export function f() {}' },
    { path: 'README.md', content: '# hi' }
  ]);
  assert.match(md, /- src\/a\.ts/);
  assert.match(md, /^ {2}- function f$/m);
  assert.match(md, /- README\.md/);
  assert.equal(md.includes('  - README.md'), false);
});

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'repo-map-'));
}

test('generateRepoMap walks a real tree, skips node_modules, and survives a binary file', () => {
  const root = tmpDir();
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'src', 'index.ts'), 'export function main() {}\n');
  fs.mkdirSync(path.join(root, 'node_modules', 'dep'), { recursive: true });
  fs.writeFileSync(path.join(root, 'node_modules', 'dep', 'index.js'), 'module.exports = {};');
  fs.writeFileSync(path.join(root, 'image.bin'), Buffer.from([0, 1, 2, 3, 0, 255]));

  const result = generateRepoMap(root);
  assert.equal(result.ok, true);
  assert.equal(result.path, path.join(root, 'REPO-MAP.md'));

  const written = fs.readFileSync(result.path, 'utf8');
  assert.match(written, /src\/index\.ts/);
  assert.match(written, /function main/);
  assert.doesNotMatch(written, /node_modules/, 'node_modules must be skipped entirely');
  assert.match(written, /image\.bin/, 'a binary file still appears in the tree');

  fs.rmSync(root, { recursive: true, force: true });
});

test('generateRepoMap on a missing folder fails cleanly, not an uncaught throw', () => {
  const result = generateRepoMap(path.join(os.tmpdir(), 'repo-map-does-not-exist-xyz'));
  assert.equal(result.ok, false, 'cannot write REPO-MAP.md into a root that does not exist');
  assert.ok(result.error);
});
