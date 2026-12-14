import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';

const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const databaseHost = process.env.FIRESTORE_EMULATOR_HOST;

test('Firestore enforces immutable adjustments, membership, and a single exact reversal', {
  skip: !authHost || !databaseHost
}, async () => {
  const project = 'demo-class-award';
  const api = 'http://' + databaseHost + '/v1/projects/' + project + '/databases/(default)/documents/';
  const asFields = value => Object.fromEntries(Object.entries(value).map(([key, item]) => [key, field(item)]));
  function field(value) {
    if (typeof value === 'string') return { stringValue: value };
    if (typeof value === 'number') return { integerValue: String(value) };
    if (typeof value === 'boolean') return { booleanValue: value };
    if (Array.isArray(value)) return { arrayValue: { values: value.map(field) } };
    return { mapValue: { fields: asFields(value) } };
  }

  async function request(url, method, data, token, expected = 200) {
    const response = await fetch(url, {
      method, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: data ? JSON.stringify(data) : undefined
    });
    const json = await response.json();
    assert.equal(response.status, expected, JSON.stringify(json));
    return json;
  }

  const signUp = () => request('http://' + authHost + '/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo',
    'POST', { email: randomUUID() + '@example.test', password: 'local-test-password', returnSecureToken: true }, '');
  const teacher = await signUp();
  const visitor = await signUp();
  const room = 'classrooms/' + teacher.localId + '/';
  const teacherToken = teacher.idToken;
  const patch = (path, fields, token = teacherToken, expected = 200) =>
    request(api + path, 'PATCH', { fields: asFields(fields) }, token, expected);
  const adjustment = (id, data, token = teacherToken, expected = 200) => {
    const document = 'projects/' + project + '/databases/(default)/documents/' + room + 'adjustments/' + id;
    return request(api.slice(0, -1) + ':commit', 'POST', { writes: [{
      update: { name: document, fields: asFields(data) },
      updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }]
    }] }, token, expected);
  };
  await patch('teachers/' + teacher.localId, { enabled: true }, 'owner');
  await patch(room + 'students/s1', { name: '原有學生', seat: 1, points: 12, archived: false }, 'owner');
  await patch(room + 'students/s1', { name: '原有學生', seat: 1, points: 99, archived: false }, teacherToken, 403);
  const active = Object.fromEntries(Array.from({ length: 30 }, (_, index) =>
    ['s' + (index + 1), { name: '測試學生 ' + (index + 1), seat: index + 1 }]));
  await patch(room + 'settings/roster', { active, archived: {} });
  await patch(room + 'settings/roster', { active: {}, archived: {} }, teacherToken, 403);
  await patch(room + 'settings/growth', { juvenile: 5, adult: 25, guardian: 40, regress: false });
  await patch(room + 'settings/growth', { juvenile: 9, adult: 7, guardian: 40, regress: true }, teacherToken, 403);

  const event = { version: 2, delta: 5, reason: '團隊合作', participants: active };
  await adjustment(randomUUID(), event, visitor.idToken, 403);
  await adjustment(randomUUID(), { ...event, participants: { nonexistent: { name: '測試', seat: 999 } } }, teacherToken, 403);
  await adjustment(randomUUID(), { ...event, participants: { s1: { name: '不符', seat: 1 } } }, teacherToken, 403);
  const id = randomUUID();
  await adjustment(id, event);
  await adjustment(id, event, teacherToken, 403);
  await adjustment('undo-' + id, { ...event, undoOf: id, delta: -7 }, teacherToken, 403);
  await adjustment('undo-' + id, { ...event, undoOf: id, delta: -5 });
  await adjustment('undo-' + id, { ...event, undoOf: id, delta: -5 }, teacherToken, 403);
  await adjustment('undo-undo-' + id, { ...event, undoOf: 'undo-' + id }, teacherToken, 403);

  // An old record is already reflected in the read-only balance. Its inverse can
  // still be written, with the original participant list copied unchanged.
  const legacy = { delta: 3, reason: '舊活動', students: [{ id: 's1', seat: 1, name: '原有學生' }] };
  const legacyDocument = 'projects/' + project + '/databases/(default)/documents/' + room + 'adjustments/legacy';
  await request(api.slice(0, -1) + ':commit', 'POST', { writes: [{
    update: { name: legacyDocument, fields: asFields(legacy) },
    updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }]
  }] }, 'owner');
  await adjustment('undo-legacy', { ...legacy, version: 2, undoOf: 'legacy', delta: -3 });
});
