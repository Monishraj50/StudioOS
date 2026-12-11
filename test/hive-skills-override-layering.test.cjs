'use strict';

/**
 * ensureAgent's copyBundledSkills refreshes an agent's .claude/skills/ from
 * the app's bundled skills dir on every spawn (W3). An edit saved via
 * skills.ts's writeBundledSkillContent lives in a separate "overrides" dir
 * (never the app's own read-only resources), so copyBundledSkills must layer
 * it on top at copy time — otherwise an edited Engineering Core prompt would
 * never actually reach a hired agent.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');

const { HiveManager } = loadTs('src/main/hive.ts');

function tmpHome() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'md-hive-skills-'));
}

function writeSkill(dir, name, body) {
  const skillDir = path.join(dir, name);
  fs.mkdirSync(skillDir, { recursive: true });
  fs.writeFileSync(path.join(skillDir, 'SKILL.md'), body);
}

test('copyBundledSkills: an override layers on top of the bundled skill at spawn', async (t) => {
  const home = tmpHome();
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));

  const bundledDir = fs.mkdtempSync(path.join(os.tmpdir(), 'md-bundled-'));
  const overridesDir = fs.mkdtempSync(path.join(os.tmpdir(), 'md-overrides-'));
  writeSkill(bundledDir, 'fix', 'original bundled prompt');
  writeSkill(bundledDir, 'generate', 'untouched bundled prompt');
  writeSkill(overridesDir, 'fix', 'edited prompt');

  const hive = new HiveManager(() => home);
  await hive.ensureAgent(
    { id: 'a1', name: 'A', provider: 'claude', cwd: home },
    { skillsDir: bundledDir, skillsOverridesDir: overridesDir }
  );

  const skillsDest = path.join(home, 'hive', 'agents', 'a1', '.claude', 'skills');
  assert.equal(fs.readFileSync(path.join(skillsDest, 'fix', 'SKILL.md'), 'utf8'), 'edited prompt', 'the override must win');
  assert.equal(fs.readFileSync(path.join(skillsDest, 'generate', 'SKILL.md'), 'utf8'), 'untouched bundled prompt', 'a skill with no override is unaffected');
});

test('copyBundledSkills: a missing overrides dir is a no-op, same as a missing bundled dir', async (t) => {
  const home = tmpHome();
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));

  const bundledDir = fs.mkdtempSync(path.join(os.tmpdir(), 'md-bundled2-'));
  writeSkill(bundledDir, 'fix', 'original bundled prompt');

  const hive = new HiveManager(() => home);
  await hive.ensureAgent(
    { id: 'a1', name: 'A', provider: 'claude', cwd: home },
    { skillsDir: bundledDir, skillsOverridesDir: path.join(os.tmpdir(), 'does-not-exist-ever') }
  );

  const skillsDest = path.join(home, 'hive', 'agents', 'a1', '.claude', 'skills');
  assert.equal(fs.readFileSync(path.join(skillsDest, 'fix', 'SKILL.md'), 'utf8'), 'original bundled prompt');
});
