import { studentFields } from './classroom.js';

function parseCsv(source) {
  const text = source.replace(/^\uFEFF/u, '');
  const rows = [];
  let row = [], field = '', quoted = false, closed = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char !== '"') field += char;
      else if (text[index + 1] === '"') { field += '"'; index += 1; }
      else { quoted = false; closed = true; }
    } else if (char === ',' || char === '\n' || char === '\r') {
      row.push(field);
      field = '';
      closed = false;
      if (char !== ',') {
        if (char === '\r' && text[index + 1] === '\n') index += 1;
        rows.push(row);
        row = [];
      }
    } else if (char === '"' && !field && !closed) {
      quoted = true;
    } else {
      if (closed || char === '"') throw new Error('CSV 引號格式有誤。');
      field += char;
    }
  }
  if (quoted) throw new Error('CSV 出現未關閉的引號。');
  rows.push([...row, field]);
  return rows;
}

export function rosterPreview(source, students) {
  const rows = parseCsv(source).map((values, index) => ({ values, line: index + 1 }))
    .filter(({ values }) => values.some(value => value.trim()));
  const header = rows[0]?.values.map(value => value.trim().toLowerCase()).join(',');
  if (header !== '座號,姓名' && header !== 'seat,name') throw new Error('CSV 第一列請使用「座號,姓名」。');
  if (rows.length < 2) throw new Error('CSV 裡沒有學生資料。');
  if (rows.length > 1000) throw new Error('CSV 最多可匯入 999 位學生。');
  const occupied = new Set(students.map(student => student.seat));
  const seen = new Set();
  return rows.slice(1).map(({ values: [seatText, name = '', ...extra], line }) => {
    const seat = /^\d+$/u.test(seatText.trim()) ? Number(seatText) : NaN;
    let issue = '';
    try {
      if (extra.length) throw new Error('欄位數應為兩欄。');
      studentFields(name, seat);
      if (seen.has(seat)) throw new Error('CSV 內座號重複。');
      if (occupied.has(seat)) throw new Error('班級已有相同座號。');
    } catch (error) { issue = error.message; }
    if (Number.isInteger(seat)) seen.add(seat);
    return { line, seat: Number.isInteger(seat) ? seat : seatText, name: name.trim(), issue };
  });
}

function csvCell(value) {
  let text = String(value);
  // Keep exported names and reasons from being interpreted as spreadsheet formulas.
  if (typeof value === 'string' && /^[\s\uFEFF]*(?:[=+@-]|[\t\r\n])/u.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}

export function historyCsv(records) {
  const rows = [['時間（台灣）', '座號', '姓名', '每人加扣點數', '原因', '紀錄狀態', '紀錄 ID', '撤銷原紀錄 ID']];
  const date = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei', dateStyle: 'short', timeStyle: 'medium' });
  for (const record of records) {
    for (const student of record.students) {
      rows.push([date.format(record.createdAt), student.seat, student.name, record.delta, record.reason,
        record.undoOf ? '撤銷更正' : record.undone ? '已撤銷' : '調整', record.id, record.undoOf ?? '']);
    }
  }
  return '\uFEFF' + rows.map(row => row.map(csvCell).join(',')).join('\r\n');
}
