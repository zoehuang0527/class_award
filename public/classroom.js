export const defaultGrowth = { juvenile: 10, adult: 20, guardian: 30, regress: true };

export function validateGrowth(growth) {
  const { juvenile, adult, guardian, regress } = growth;
  if (![juvenile, adult, guardian].every(Number.isInteger)
      || juvenile < 1 || juvenile >= adult || adult >= guardian || guardian > 1000000000
      || typeof regress !== 'boolean') {
    throw new Error('請輸入依序增加的三個正整數門檻。');
  }
  return growth;
}

export function studentFields(name, seat) {
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 40) throw new Error('請輸入 1 至 40 字元的姓名。');
  if (!Number.isInteger(seat) || seat < 1 || seat > 999) throw new Error('請輸入 1 至 999 的整數座號。');
  return { name: trimmed, seat };
}

export function rosterFromStudents(students) {
  const group = archived => Object.fromEntries(
    students.filter(student => Boolean(student.archived) === archived).map(({ id, name, seat, pet }) =>
      [id, pet ? { name, seat, pet } : { name, seat }])
  );
  return { active: group(false), archived: group(true) };
}

function checkSeat(active, seat, exceptId) {
  if (Object.entries(active).some(([id, student]) => id !== exceptId && student.seat === seat)) {
    throw new Error('座號 ' + seat + ' 已有人使用。');
  }
}

export function changeRoster(roster, changes) {
  const active = { ...roster.active };
  const archived = { ...roster.archived };
  for (const { action, id, name, seat, pet } of changes) {
    if (action === 'add') {
      if (Object.hasOwn(active, id) || Object.hasOwn(archived, id)) {
        throw new Error('該學生已加入獎勵名單。如已移出，請使用復原。');
      }
      const fields = studentFields(name, seat);
      checkSeat(active, seat);
      active[id] = fields;
    } else if (action === 'restore') {
      if (!Object.hasOwn(archived, id)) throw new Error('這位學生已回到名單。');
      const fields = studentFields(archived[id].name, seat);
      checkSeat(active, seat);
      active[id] = { ...archived[id], ...fields };
      delete archived[id];
    } else {
      if (!Object.hasOwn(active, id)) throw new Error('這位學生已移出名單。');
      if (action === 'edit') {
        checkSeat(active, seat, id);
        active[id] = { ...active[id], ...studentFields(name, seat) };
      } else if (action === 'archive') {
        archived[id] = active[id];
        delete active[id];
      } else if (action === 'pet') {
        active[id] = { ...active[id], pet };
      }
    }
  }
  return { active, archived };
}

export function adjustmentPayload(roster, ids, delta, reason) {
  if (ids.length < 1 || ids.length > 100 || new Set(ids).size !== ids.length) throw new Error('請選取 1 至 100 位學生。');
  if (!Number.isInteger(delta) || !delta || Math.abs(delta) > 999) throw new Error('請輸入 1 至 999 的整數點數。');
  if (!reason.trim() || reason.length > 120) throw new Error('請輸入 1 至 120 字元的調整原因。');
  const participants = Object.fromEntries(ids.map(id => {
    if (!Object.hasOwn(roster.active, id)) throw new Error('名單已變更，請重新選取學生。');
    return [id, roster.active[id]];
  }));
  return { version: 2, delta, reason, participants };
}

export function recordStudents(record) {
  const entries = Array.isArray(record.students)
    ? record.students.filter(student => typeof student?.id === 'string').map(student => [student.id, student])
    : Object.entries(record.participants ?? {});
  return entries.map(([id, student]) => ({
    id,
    name: typeof student?.name === 'string' ? student.name : '未知學生',
    seat: Number.isInteger(student?.seat) ? student.seat : 0
  })).sort((a, b) => a.seat - b.seat);
}

export function reverseAdjustment(record) {
  if (record.undoOf) throw new Error('撤銷紀錄不能再撤銷。');
  return {
    version: 2, undoOf: record.id, delta: -record.delta, reason: record.reason,
    ...(record.version === 2 ? { participants: record.participants } : { students: record.students })
  };
}

export function classroomSnapshot(roster, base, records, growth) {
  const normalized = records.map(record => ({ ...record, students: recordStudents(record) }));
  const reversed = new Set(normalized.filter(record => record.undoOf).map(record => record.undoOf));
  const baseline = new Map(base);
  for (const record of normalized) {
    if (record.version === 2) continue;
    for (const { id } of record.students) {
      baseline.set(id, (baseline.get(id) ?? 0) - record.delta);
    }
  }
  const totals = new Map(base);
  const running = new Map(baseline);
  const peak = new Map(baseline);
  // The store orders the latest records first, including a deterministic tie-breaker.
  for (const record of normalized.toReversed()) {
    for (const { id } of record.students) {
      if (record.version === 2) totals.set(id, (totals.get(id) ?? 0) + record.delta);
      if (record.undoOf || reversed.has(record.id)) continue;
      const points = (running.get(id) ?? 0) + record.delta;
      running.set(id, points);
      peak.set(id, Math.max(peak.get(id) ?? 0, points));
    }
  }
  const decorate = group => Object.entries(group).map(([id, student]) => {
    const points = totals.get(id) ?? 0;
    return { ...student, id, points, growthPoints: growth.regress ? points : Math.max(points, peak.get(id) ?? 0) };
  });
  return {
    students: decorate(roster.active),
    archived: decorate(roster.archived),
    growth,
    records: normalized.map(record => ({ ...record, undone: reversed.has(record.id) }))
  };
}
