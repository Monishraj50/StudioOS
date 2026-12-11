'use strict';

/**
 * Departments (the "hire a clearer role" follow-up): the pure shared model,
 * the department-pack installer's all-or-nothing validation, and the
 * config.ts setters that actually persist an agent's department / a custom
 * department, driven against a real throwaway userData dir via
 * core/paths.ts's setOfficePaths override.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');

const { BUILTIN_DEPARTMENTS, allDepartments, resolveDepartment, VALID_DEPARTMENT_ID } = loadTs('src/shared/departments.ts');
const { readDepartmentPack } = loadTs('src/main/departmentPacks.ts');
const { setOfficePaths } = loadTs('src/core/paths.ts');

function tmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('VALID_DEPARTMENT_ID accepts lowercase-hyphen ids and rejects garbage', () => {
  assert.ok(VALID_DEPARTMENT_ID.test('engineering'));
  assert.ok(VALID_DEPARTMENT_ID.test('data-research'));
  assert.equal(VALID_DEPARTMENT_ID.test('Engineering'), false);
  assert.equal(VALID_DEPARTMENT_ID.test(''), false);
  assert.equal(VALID_DEPARTMENT_ID.test('a/b'), false);
});

test('allDepartments: no custom list is just the built-ins', () => {
  const list = allDepartments(undefined);
  assert.deepEqual(list.map((d) => d.id), BUILTIN_DEPARTMENTS.map((d) => d.id));
});

test('allDepartments: a custom department with a new id is appended', () => {
  const list = allDepartments([{ id: 'legal', name: 'Legal', color: 0x112233 }]);
  assert.equal(list.length, BUILTIN_DEPARTMENTS.length + 1);
  assert.equal(list.at(-1).id, 'legal');
});

test('allDepartments: a custom department reusing a built-in id overrides it, not duplicates it', () => {
  const list = allDepartments([{ id: 'engineering', name: 'Eng (repainted)', color: 0xABCDEF }]);
  const eng = list.filter((d) => d.id === 'engineering');
  assert.equal(eng.length, 1, 'exactly one engineering entry, not two');
  assert.equal(eng[0].name, 'Eng (repainted)');
  assert.equal(list.length, BUILTIN_DEPARTMENTS.length, 'override, not append');
});

test('resolveDepartment finds a built-in by id and returns undefined for unknown/empty', () => {
  assert.equal(resolveDepartment('engineering', undefined).name, 'Engineering');
  assert.equal(resolveDepartment('not-a-real-dept', undefined), undefined);
  assert.equal(resolveDepartment(undefined, undefined), undefined);
});

test('readDepartmentPack: a valid manifest reads cleanly', () => {
  const dir = tmpDir('deptpack-ok-');
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({
    departments: [{ id: 'legal', name: 'Legal', color: 0x112233 }, { id: 'sales', name: 'Sales', color: 0x445566 }]
  }));
  const r = readDepartmentPack(dir);
  assert.equal(r.ok, true);
  assert.equal(r.departments.length, 2);
  assert.equal(r.departments[0].id, 'legal');
});

test('readDepartmentPack: missing manifest.json fails with a clear error', () => {
  const r = readDepartmentPack(tmpDir('deptpack-missing-'));
  assert.equal(r.ok, false);
  assert.match(r.error, /manifest\.json/);
});

test('readDepartmentPack: invalid JSON fails without throwing', () => {
  const dir = tmpDir('deptpack-badjson-');
  fs.writeFileSync(path.join(dir, 'manifest.json'), '{not json');
  const r = readDepartmentPack(dir);
  assert.equal(r.ok, false);
});

test('readDepartmentPack: one bad entry rejects the WHOLE pack, not just that entry', () => {
  const dir = tmpDir('deptpack-partial-');
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({
    departments: [{ id: 'legal', name: 'Legal', color: 0x112233 }, { id: 'BAD ID', name: 'Bad', color: 0x000000 }]
  }));
  const r = readDepartmentPack(dir);
  assert.equal(r.ok, false);
  assert.equal(r.departments, undefined, 'nothing should be returned for a half-bad pack');
});

/* ── config.ts setters, against a real tmp userData dir ── */
test('config setters: setAgentDepartment / upsertCustomDepartment / removeCustomDepartment persist and clear correctly', () => {
  const userData = tmpDir('dept-config-');
  setOfficePaths({ userData: () => userData, bundled: () => { throw new Error('not used in this test'); } });
  try {
    const cfg = loadTs('src/main/config.ts');

    const afterUpsert = cfg.upsertCustomDepartment({ id: 'legal', name: 'Legal', color: 0x112233 });
    assert.deepEqual(afterUpsert.customDepartments, [{ id: 'legal', name: 'Legal', color: 0x112233 }]);

    const afterAssign = cfg.setAgentDepartment('agent-1', 'legal');
    assert.equal(afterAssign.agentDepartments['agent-1'], 'legal');

    const afterClear = cfg.setAgentDepartment('agent-1', undefined);
    assert.equal('agent-1' in (afterClear.agentDepartments ?? {}), false, 'clearing removes the row, not just empties it');

    const afterRemove = cfg.removeCustomDepartment('legal');
    assert.deepEqual(afterRemove.customDepartments, []);

    // Removing (or re-removing) an id that isn't there is not an error.
    assert.doesNotThrow(() => cfg.removeCustomDepartment('never-added'));
  } finally {
    setOfficePaths(null);
  }
});

test('config setters: invalid input is rejected before it touches disk', () => {
  const userData = tmpDir('dept-config-invalid-');
  setOfficePaths({ userData: () => userData, bundled: () => { throw new Error('not used in this test'); } });
  try {
    const cfg = loadTs('src/main/config.ts');
    assert.throws(() => cfg.upsertCustomDepartment({ id: 'Not Valid', name: 'x', color: 0 }));
    assert.throws(() => cfg.upsertCustomDepartment({ id: 'ok', name: '', color: 0 }));
    assert.throws(() => cfg.upsertCustomDepartment({ id: 'ok', name: 'x', color: -1 }));
    assert.throws(() => cfg.setAgentDepartment('', 'legal'));
    assert.throws(() => cfg.setAgentDepartment('agent-1', 'NOT VALID'));
  } finally {
    setOfficePaths(null);
  }
});
