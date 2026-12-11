'use strict';

/**
 * Professionals (the agent-hiring-team feature): manifest validation
 * (including the skill-folder consistency checks, which departments/themes
 * don't need), the install → apply-to-agent round trip, and the config.ts
 * setters, driven against real throwaway dirs.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');

const { VALID_PROFESSIONAL_ID } = loadTs('src/shared/professionals.ts');
const { readProfessionalPack, installProfessionalPack, applyProfessionalSkills, removeProfessionalPack } = loadTs('src/main/professionalPacks.ts');
const { setOfficePaths } = loadTs('src/core/paths.ts');

function tmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function writeSkill(dir, name, desc = 'does a thing') {
  const skillDir = path.join(dir, name);
  fs.mkdirSync(skillDir, { recursive: true });
  fs.writeFileSync(path.join(skillDir, 'SKILL.md'), `---\nname: ${name}\ndescription: ${desc}\n---\n\nBody.\n`);
  fs.writeFileSync(path.join(skillDir, 'reference.md'), 'some reference content');
}

/** A valid package: one professional, one skill folder, both referenced
 *  consistently. */
function writeValidPack(dir) {
  writeSkill(dir, 'playwright-skill');
  const manifest = {
    professionals: [{
      id: 'qa-engineer', name: 'QA Engineer', department: 'qa',
      description: 'writes and maintains tests', goal: 'Write and run Playwright tests.',
      skills: ['playwright-skill'], keywords: ['testing', 'e2e']
    }]
  };
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
  return manifest;
}

test('VALID_PROFESSIONAL_ID accepts lowercase-hyphen ids and rejects garbage', () => {
  assert.ok(VALID_PROFESSIONAL_ID.test('qa-engineer'));
  assert.equal(VALID_PROFESSIONAL_ID.test('QA Engineer'), false);
  assert.equal(VALID_PROFESSIONAL_ID.test(''), false);
  assert.equal(VALID_PROFESSIONAL_ID.test('../escape'), false);
});

test('readProfessionalPack: a complete, consistent manifest reads cleanly', () => {
  const dir = tmpDir('propack-ok-');
  writeValidPack(dir);
  const r = readProfessionalPack(dir);
  assert.equal(r.ok, true);
  assert.equal(r.professionals.length, 1);
  assert.deepEqual(r.professionals[0].skills, ['playwright-skill']);
});

test('readProfessionalPack: rejects a professional naming a skill folder that is not in the package', () => {
  const dir = tmpDir('propack-missingskill-');
  const manifest = { professionals: [{ id: 'qa-engineer', name: 'QA', description: 'x', goal: 'y', skills: ['nonexistent-skill'] }] };
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
  const r = readProfessionalPack(dir);
  assert.equal(r.ok, false);
  assert.match(r.error, /nonexistent-skill/);
});

test('readProfessionalPack: rejects a skill folder with no SKILL.md', () => {
  const dir = tmpDir('propack-noskillmd-');
  fs.mkdirSync(path.join(dir, 'bare-skill'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'bare-skill', 'notes.txt'), 'hi');
  const manifest = { professionals: [{ id: 'qa-engineer', name: 'QA', description: 'x', goal: 'y', skills: ['bare-skill'] }] };
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
  const r = readProfessionalPack(dir);
  assert.equal(r.ok, false);
  assert.match(r.error, /SKILL\.md/);
});

test('readProfessionalPack: rejects a skill with no frontmatter name', () => {
  const dir = tmpDir('propack-nofrontmatter-');
  const skillDir = path.join(dir, 'odd-skill');
  fs.mkdirSync(skillDir, { recursive: true });
  fs.writeFileSync(path.join(skillDir, 'SKILL.md'), 'no frontmatter here');
  const manifest = { professionals: [{ id: 'qa-engineer', name: 'QA', description: 'x', goal: 'y', skills: ['odd-skill'] }] };
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
  const r = readProfessionalPack(dir);
  assert.equal(r.ok, false);
});

test('readProfessionalPack: one bad professional rejects the whole pack', () => {
  const dir = tmpDir('propack-partial-');
  writeSkill(dir, 'playwright-skill');
  const manifest = {
    professionals: [
      { id: 'qa-engineer', name: 'QA', description: 'x', goal: 'y', skills: ['playwright-skill'] },
      { id: 'BAD ID', name: 'Bad', description: 'x', goal: 'y', skills: ['playwright-skill'] }
    ]
  };
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
  const r = readProfessionalPack(dir);
  assert.equal(r.ok, false);
  assert.equal(r.professionals, undefined);
});

test('installProfessionalPack: copies the skill folder into packsRoot/<id>/<skill>/', () => {
  const source = tmpDir('propack-src-');
  writeValidPack(source);
  const packsRoot = tmpDir('propack-root-');
  const result = installProfessionalPack(source, packsRoot);
  assert.equal(result.ok, true);
  const skillMd = path.join(packsRoot, 'qa-engineer', 'playwright-skill', 'SKILL.md');
  assert.ok(fs.existsSync(skillMd));
  assert.ok(fs.existsSync(path.join(packsRoot, 'qa-engineer', 'playwright-skill', 'reference.md')));
});

test('installProfessionalPack: an invalid package installs nothing', () => {
  const source = tmpDir('propack-src-bad-');
  const manifest = { professionals: [{ id: 'qa-engineer', name: 'QA', description: 'x', goal: 'y', skills: ['missing-skill'] }] };
  fs.writeFileSync(path.join(source, 'manifest.json'), JSON.stringify(manifest));
  const packsRoot = tmpDir('propack-root-bad-');
  const result = installProfessionalPack(source, packsRoot);
  assert.equal(result.ok, false);
  assert.equal(fs.existsSync(path.join(packsRoot, 'qa-engineer')), false);
});

test('applyProfessionalSkills: copies an installed professional\'s skills into a destination skills dir', () => {
  const source = tmpDir('propack-src-apply-');
  writeValidPack(source);
  const packsRoot = tmpDir('propack-root-apply-');
  installProfessionalPack(source, packsRoot);

  const destSkillsDir = path.join(tmpDir('agent-skills-'), '.claude', 'skills');
  const { applied } = applyProfessionalSkills(packsRoot, 'qa-engineer', ['playwright-skill'], destSkillsDir);
  assert.deepEqual(applied, ['playwright-skill']);
  assert.ok(fs.existsSync(path.join(destSkillsDir, 'playwright-skill', 'SKILL.md')));
});

test('applyProfessionalSkills: a missing skill folder is skipped, not thrown, and does not block the rest', () => {
  const source = tmpDir('propack-src-apply2-');
  writeSkill(source, 'skill-a');
  writeSkill(source, 'skill-b');
  const manifest = { professionals: [{ id: 'multi', name: 'Multi', description: 'x', goal: 'y', skills: ['skill-a', 'skill-b'] }] };
  fs.writeFileSync(path.join(source, 'manifest.json'), JSON.stringify(manifest));
  const packsRoot = tmpDir('propack-root-apply2-');
  installProfessionalPack(source, packsRoot);
  fs.rmSync(path.join(packsRoot, 'multi', 'skill-a'), { recursive: true, force: true }); // simulate drift

  const destSkillsDir = path.join(tmpDir('agent-skills2-'), '.claude', 'skills');
  const { applied } = applyProfessionalSkills(packsRoot, 'multi', ['skill-a', 'skill-b'], destSkillsDir);
  assert.deepEqual(applied, ['skill-b']);
});

test('removeProfessionalPack: removes the cached skill folders; removing twice is not an error', () => {
  const source = tmpDir('propack-src-remove-');
  writeValidPack(source);
  const packsRoot = tmpDir('propack-root-remove-');
  installProfessionalPack(source, packsRoot);
  assert.ok(fs.existsSync(path.join(packsRoot, 'qa-engineer')));

  assert.equal(removeProfessionalPack(packsRoot, 'qa-engineer').ok, true);
  assert.equal(fs.existsSync(path.join(packsRoot, 'qa-engineer')), false);
  assert.equal(removeProfessionalPack(packsRoot, 'qa-engineer').ok, true, 'removing an already-gone pack is not an error');
});

/* ── config.ts setters ── */
test('config setters: upsertCustomProfessional / removeCustomProfessional persist and clear correctly', () => {
  const userData = tmpDir('pro-config-');
  setOfficePaths({ userData: () => userData, bundled: () => { throw new Error('not used in this test'); } });
  try {
    const cfg = loadTs('src/main/config.ts');
    const prof = { id: 'qa-engineer', name: 'QA Engineer', description: 'writes tests', goal: 'test things', skills: ['playwright-skill'], department: 'qa', keywords: ['testing'] };

    const after = cfg.upsertCustomProfessional(prof);
    assert.deepEqual(after.customProfessionals, [prof]);

    const afterRemove = cfg.removeCustomProfessional('qa-engineer');
    assert.deepEqual(afterRemove.customProfessionals, []);
    assert.doesNotThrow(() => cfg.removeCustomProfessional('never-added'));
  } finally {
    setOfficePaths(null);
  }
});

test('config setters: invalid input is rejected before it touches disk', () => {
  const userData = tmpDir('pro-config-invalid-');
  setOfficePaths({ userData: () => userData, bundled: () => { throw new Error('not used in this test'); } });
  try {
    const cfg = loadTs('src/main/config.ts');
    assert.throws(() => cfg.upsertCustomProfessional({ id: 'Not Valid', name: 'x', description: 'x', goal: 'x', skills: [] }));
    assert.throws(() => cfg.upsertCustomProfessional({ id: 'ok', name: '', description: 'x', goal: 'x', skills: [] }));
    assert.throws(() => cfg.upsertCustomProfessional({ id: 'ok', name: 'x', description: '', goal: 'x', skills: [] }));
    assert.throws(() => cfg.upsertCustomProfessional({ id: 'ok', name: 'x', description: 'x', goal: '', skills: [] }));
    assert.throws(() => cfg.upsertCustomProfessional({ id: 'ok', name: 'x', description: 'x', goal: 'x', skills: 'not-an-array' }));
  } finally {
    setOfficePaths(null);
  }
});
