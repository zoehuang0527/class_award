import assert from 'node:assert/strict';
import test from 'node:test';
import { adjustmentPayload, changeRoster, classroomSnapshot, defaultGrowth, reverseAdjustment, rosterFromStudents, validateGrowth } from '../public/classroom.js';
import { historyCsv, rosterPreview } from '../public/csv.js';
import { petStage } from '../public/pets.js';

const seed = [
  { id: 'a', name: '小安', seat: 1, points: 20 },
  { id: 'b', name: '小美', seat: 2, points: 8, archived: true }
];

test('roster changes preserve IDs and prevent duplicate active seats', () => {
  const roster = rosterFromStudents(seed);
  assert.throws(() => changeRoster(roster, [{ action: 'restore', id: 'b', seat: 1 }]), /已有人使用/);
  const changed = changeRoster(roster, [
    { action: 'edit', id: 'a', seat: 3, name: '安安' },
    { action: 'restore', id: 'b', seat: 1 }
  ]);
  assert.deepEqual(changed.active.a, { name: '安安', seat: 3 });
  assert.deepEqual(changed.active.b, { name: '小美', seat: 1 });
  assert.deepEqual(changed.archived, {});
  assert.throws(() => changeRoster(changed, [
    { action: 'add', id: 'c', seat: 4, name: '測試' },
    { action: 'add', id: 'd', seat: 4, name: '重複' }
  ]), /已有人使用/);
  assert(!changed.active.c);
});

test('legacy balances, immutable corrections, and growth work for current and archived students', () => {
  const roster = rosterFromStudents(seed);
  const base = seed.map(({ id, points }) => [id, points]);
  const old = { id: 'old', delta: 12, reason: '舊活動', students: seed, createdAt: 1 };
  const award = { ...adjustmentPayload(roster, ['a'], 15, '協助同學'), id: 'award', createdAt: 2 };
  const deduct = { ...adjustmentPayload(roster, ['a'], -15, '扣分'), id: 'deduct', createdAt: 3 };
  const undoOld = { ...reverseAdjustment(old), id: 'undo-old', createdAt: 4 };
  const undoAward = { ...reverseAdjustment(award), id: 'undo-award', createdAt: 5 };
  assert.throws(() => adjustmentPayload(roster, ['a', 'b'], 1, '測試'), /名單已變更/);
  const snapshot = classroomSnapshot(roster, base, [deduct, award, old], { ...defaultGrowth, regress: false });
  assert.equal(snapshot.students[0].points, 20);
  assert.equal(snapshot.students[0].growthPoints, 35);
  assert.equal(petStage(snapshot.students[0].growthPoints, snapshot.growth), 3);
  const corrected = classroomSnapshot(roster, base, [undoAward, undoOld, deduct, award, old], defaultGrowth);
  assert.equal(corrected.students[0].points, -7);
  assert.equal(corrected.archived[0].points, -4);
  assert.equal(corrected.records.find(record => record.id === 'old').undone, true);
  assert.equal(corrected.records.find(record => record.id === 'award').undone, true);
  assert.throws(() => validateGrowth({ ...defaultGrowth, juvenile: 20 }), /依序/);
});

test('CSV handles BOM, quotes, conflicting seats and safe spreadsheet text', () => {
  const input = '\uFEFF座號,姓名\r\n1,原有\r\n3,"姓,名"\r\n3,重複\r\n4,"他說""好"""';
  const rows = rosterPreview(input, seed);
  assert.match(rows[0].issue, /相同座號/);
  assert.equal(rows[1].name, '姓,名');
  assert.match(rows[2].issue, /重複/);
  assert.equal(rows[3].name, '他說"好"');
  assert.throws(() => rosterPreview('座號,姓名\n13,"少引號', []), /未關閉/);
  const csv = historyCsv([{
    id: 'record', createdAt: Date.UTC(2026, 11, 14, 16), delta: -2, reason: '=SUM(1,2)',
    students: [{ seat: 1, name: '@名字' }]
  }]);
  assert.match(csv, /2026-12-15 00:00:00/);
  assert.match(csv, /"'@名字"/);
  assert.match(csv, /"-2","'=SUM\(1,2\)"/);
});
