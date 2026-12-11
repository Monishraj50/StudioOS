'use strict';

/**
 * "Show the prompt, let the user modify it" for a UNIVERSAL bundled skill
 * (e.g. an Engineering Core skill), as opposed to one tied to a hired
 * professional (see professionals.test.cjs). An edit never touches the
 * app's own resources/skills/<name> — it materializes a writable copy under
 * an overrides dir, and hive.ts's copyBundledSkills must layer that dir on
 * top of the bundled source so every later-spawned agent gets the edit too.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');

const { listBundledSkillsByName, readBundledSkillContent, writeBundledSkillContent } = loadTs('src/main/skills.ts');

function tmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function writeSkill(dir, name, desc = 'does a thing') {
  const skillDir = path.join(dir, name);
  fs.mkdirSync(skillDir, { recursive: true });
  fs.writeFileSync(path.join(skillDir, 'SKILL.md'), `---\nname: ${name}\ndescription: ${desc}\n---\n\nBody.\n`);
  fs.writeFileSync(path.join(skillDir, 'reference.md'), 'some reference content');
}

test('readBundledSkillContent: reads the bundled copy when no override exists', () => {
  const bundledDir = tmpDir('bundled-');
  const overridesDir = tmpDir('overrides-');
  writeSkill(bundledDir, 'fix', 'fixes things');
  const content = readBundledSkillContent(bundledDir, overridesDir, 'fix');
  assert.match(content, /fixes things/);
});

test('writeBundledSkillContent: materializes the skill folder on first edit, then just overwrites SKILL.md', () => {
  const bundledDir = tmpDir('bundled2-');
  const overridesDir = tmpDir('overrides2-');
  writeSkill(bundledDir, 'fix', 'fixes things');

  writeBundledSkillContent(bundledDir, overridesDir, 'fix', 'edited prompt');
  assert.equal(fs.readFileSync(path.join(overridesDir, 'fix', 'SKILL.md'), 'utf8'), 'edited prompt');
  // the sibling reference.md came along in the materialize, same as professional packs do
  assert.ok(fs.existsSync(path.join(overridesDir, 'fix', 'reference.md')));

  // a second edit only touches SKILL.md, not the whole dir again
  fs.writeFileSync(path.join(overridesDir, 'fix', 'marker.txt'), 'should survive');
  writeBundledSkillContent(bundledDir, overridesDir, 'fix', 'second edit');
  assert.ok(fs.existsSync(path.join(overridesDir, 'fix', 'marker.txt')));
  assert.equal(fs.readFileSync(path.join(overridesDir, 'fix', 'SKILL.md'), 'utf8'), 'second edit');
});

test('readBundledSkillContent: an override wins over the bundled copy once saved', () => {
  const bundledDir = tmpDir('bundled3-');
  const overridesDir = tmpDir('overrides3-');
  writeSkill(bundledDir, 'fix', 'original');
  writeBundledSkillContent(bundledDir, overridesDir, 'fix', 'overridden content');
  assert.equal(readBundledSkillContent(bundledDir, overridesDir, 'fix'), 'overridden content');
});

test('writeBundledSkillContent: refuses an unknown skill name rather than inventing a folder', () => {
  const bundledDir = tmpDir('bundled4-');
  const overridesDir = tmpDir('overrides4-');
  assert.throws(() => writeBundledSkillContent(bundledDir, overridesDir, 'does-not-exist', 'x'));
});

test('listBundledSkillsByName: real description, override preferred, missing skill skipped', () => {
  const bundledDir = tmpDir('bundled5-');
  const overridesDir = tmpDir('overrides5-');
  writeSkill(bundledDir, 'fix', 'original description');
  writeSkill(bundledDir, 'generate', 'generates things');

  let list = listBundledSkillsByName(bundledDir, overridesDir, ['fix', 'generate', 'missing-one']);
  assert.deepEqual(list.map((s) => s.name), ['fix', 'generate']);
  assert.equal(list[0].description, 'original description');

  writeBundledSkillContent(bundledDir, overridesDir, 'fix', '---\nname: fix\ndescription: overridden description\n---\n\nBody.\n');
  list = listBundledSkillsByName(bundledDir, overridesDir, ['fix', 'generate']);
  assert.equal(list.find((s) => s.name === 'fix').description, 'overridden description');
});
