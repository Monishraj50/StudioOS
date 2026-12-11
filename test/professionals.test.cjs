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

const { VALID_PROFESSIONAL_ID, BUILTIN_PROFESSIONALS, allProfessionals, resolveProfessional, isBuiltinProfessional } = loadTs('src/shared/professionals.ts');
const { readProfessionalPack, installProfessionalPack, applyProfessionalSkills, removeProfessionalPack, readSkillContent, writeSkillContent } = loadTs('src/main/professionalPacks.ts');
const { parseSkillFrontmatter } = loadTs('src/main/skills.ts');
const { setOfficePaths } = loadTs('src/core/paths.ts');

const REPO_ROOT = path.resolve(__dirname, '..');

test('BUILTIN_PROFESSIONALS: every one has a real, valid SKILL.md for every skill it names', () => {
  for (const prof of BUILTIN_PROFESSIONALS) {
    assert.ok(VALID_PROFESSIONAL_ID.test(prof.id), `${prof.id} must be a valid id`);
    assert.ok(prof.skills.length > 0, `${prof.id} needs at least one skill`);
    for (const skillName of prof.skills) {
      const skillMd = path.join(REPO_ROOT, 'resources', 'professionals', prof.id, skillName, 'SKILL.md');
      assert.ok(fs.existsSync(skillMd), `${skillMd} must exist`);
      const { name, description } = parseSkillFrontmatter(fs.readFileSync(skillMd, 'utf8'));
      assert.equal(name, skillName, `${skillMd}'s frontmatter name must match its folder name`);
      assert.ok(description && description.trim().length > 0, `${skillMd} needs a real description`);
    }
  }
});

test('allProfessionals / resolveProfessional / isBuiltinProfessional: built-ins resolve, overrides replace not duplicate', () => {
  const list = allProfessionals(undefined);
  assert.equal(list.length, BUILTIN_PROFESSIONALS.length);
  assert.ok(isBuiltinProfessional('qa-engineer'));
  assert.equal(isBuiltinProfessional('not-a-real-one'), false);
  assert.equal(resolveProfessional('qa-engineer', undefined).name, 'QA Engineer');
  assert.equal(resolveProfessional('not-a-real-one', undefined), undefined);

  const overridden = allProfessionals([{ id: 'qa-engineer', name: 'QA (custom)', description: 'x', goal: 'y', skills: ['z'] }]);
  const qa = overridden.filter((p) => p.id === 'qa-engineer');
  assert.equal(qa.length, 1, 'override replaces, does not duplicate');
  assert.equal(qa[0].name, 'QA (custom)');
  assert.equal(overridden.length, BUILTIN_PROFESSIONALS.length);
});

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

/* ── skill prompt view/edit ── */
test('readSkillContent / writeSkillContent: an installed professional\'s skill reads and edits directly in packsRoot', () => {
  const source = tmpDir('propack-src-edit-');
  writeValidPack(source);
  const packsRoot = tmpDir('propack-root-edit-');
  installProfessionalPack(source, packsRoot);

  const read = readSkillContent(packsRoot, 'qa-engineer', 'playwright-skill');
  assert.equal(read.ok, true);
  assert.match(read.content, /name: playwright-skill/);

  const write = writeSkillContent(packsRoot, 'qa-engineer', 'playwright-skill', '---\nname: playwright-skill\ndescription: edited\n---\nEdited body.\n');
  assert.equal(write.ok, true);
  const reread = readSkillContent(packsRoot, 'qa-engineer', 'playwright-skill');
  assert.match(reread.content, /Edited body\./);
});

test('writeSkillContent: editing a built-in for the first time materializes its WHOLE sibling skill set, not just the edited one', () => {
  const builtinRoot = tmpDir('builtin-root-');
  // Two sibling skills under one "professional", as a built-in ships.
  const profDir = path.join(builtinRoot, 'frontend-engineer');
  writeSkill(profDir, 'skill-a');
  writeSkill(profDir, 'skill-b');

  const packsRoot = tmpDir('propack-root-materialize-');
  const write = writeSkillContent(packsRoot, 'frontend-engineer', 'skill-a', 'edited content', {
    builtinRoot, allSkillNames: ['skill-a', 'skill-b']
  });
  assert.equal(write.ok, true);
  assert.ok(fs.existsSync(path.join(packsRoot, 'frontend-engineer', 'skill-a', 'SKILL.md')), 'the edited skill lands');
  assert.equal(fs.readFileSync(path.join(packsRoot, 'frontend-engineer', 'skill-a', 'SKILL.md'), 'utf8'), 'edited content');
  assert.ok(fs.existsSync(path.join(packsRoot, 'frontend-engineer', 'skill-b', 'SKILL.md')), 'its untouched sibling comes along too, not just the edited skill');
});

test('writeSkillContent: a second edit does not re-materialize (would overwrite anything saved via another route)', () => {
  const builtinRoot = tmpDir('builtin-root2-');
  writeSkill(path.join(builtinRoot, 'frontend-engineer'), 'skill-a');
  const packsRoot = tmpDir('propack-root-materialize2-');

  writeSkillContent(packsRoot, 'frontend-engineer', 'skill-a', 'first edit', { builtinRoot, allSkillNames: ['skill-a'] });
  // Simulate a second professional's own file dropped in between edits.
  fs.writeFileSync(path.join(packsRoot, 'frontend-engineer', 'marker.txt'), 'should survive');
  writeSkillContent(packsRoot, 'frontend-engineer', 'skill-a', 'second edit', { builtinRoot, allSkillNames: ['skill-a'] });

  assert.ok(fs.existsSync(path.join(packsRoot, 'frontend-engineer', 'marker.txt')), 're-materializing would have required re-copying the dir, which this skips once it exists');
  assert.equal(fs.readFileSync(path.join(packsRoot, 'frontend-engineer', 'skill-a', 'SKILL.md'), 'utf8'), 'second edit');
});
