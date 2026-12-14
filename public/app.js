import { centralPortal, demoStore, firebaseConnection, isLocal, useEmulators } from './store.js';
import { petById, pets, petStage, petStages } from './pets.js';
import { defaultGrowth, validateGrowth } from './classroom.js';
import { historyCsv, rosterPreview } from './csv.js';

const byId = id => document.getElementById(id);
const selected = new Set();
const number = new Intl.NumberFormat('zh-TW');
const date = new Intl.DateTimeFormat('zh-TW', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Taipei' });
const maxSelection = 100;
let students = [];
let records = [];
let archivedStudents = [];
let growth = defaultGrowth;
let historyPage = 1;
let studentChange;
let undoTarget;
let importRows = [];
let adjustRequest;
let archiveTarget;
let petTarget;
let store;
let stopListening;
let adjusting = false;
let toastTimer;
let session = 0;

function element(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function setMessage(id, message) {
  const node = byId(id);
  node.textContent = message;
  node.hidden = !message;
}

function notify(message) {
  setMessage('toast', message);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => setMessage('toast', ''), 4000);
}

function visibleStudents() {
  const query = byId('search').value.trim().normalize('NFKC').toLowerCase();
  return students.filter(student => student.name.normalize('NFKC').toLowerCase().includes(query)
    || String(student.seat).padStart(2, '0').includes(query));
}

function petSprite(pet, stage) {
  const sprite = element('span', 'pet-sprite');
  sprite.style.backgroundPosition = (stage / (petStages.length - 1) * 100) + '% '
    + (pets.indexOf(pet) / (pets.length - 1) * 100) + '%';
  sprite.setAttribute('aria-hidden', 'true');
  return sprite;
}

function petButton(student) {
  const pet = petById(student.pet);
  const stage = petStage(student.growthPoints, growth);
  const button = element('button', 'student-pet');
  button.type = 'button';
  button.dataset.stage = String(stage);
  button.setAttribute('aria-label', '選擇 ' + student.seat + ' 號 ' + student.name
    + ' 的寵物，目前是' + pet.name + '・' + petStages[stage].name);
  const detail = element('span', 'pet-detail');
  detail.append(element('strong', '', pet.name), element('span', 'pet-stage', petStages[stage].name));
  button.append(petSprite(pet, stage), detail, element('span', 'pet-edit', '更換'));
  button.addEventListener('click', () => {
    petTarget = student.id;
    setMessage('pet-error', '');
    renderPetDialog(student, pet.id);
    byId('pet-dialog').showModal();
  });
  return button;
}

function renderPetGrowth(pet, student) {
  const stageIndex = petStage(student.growthPoints, growth);
  const stages = petStages.map(stage => ({ ...stage, min: growth[stage.threshold] }));
  const steps = stages.map((stage, index) => {
    const next = stages[index + 1];
    const range = index === 0 ? (next.min - 1) + ' 點以下'
      : next ? stage.min + '–' + (next.min - 1) + ' 點' : stage.min + ' 點以上';
    const item = element('li', 'pet-step');
    if (index === stageIndex) item.setAttribute('aria-current', 'step');
    item.append(petSprite(pet, index), element('span', '', stage.name), element('small', '', range));
    return item;
  });
  byId('pet-stages').replaceChildren(...steps);
  const next = stages[stageIndex + 1];
  byId('pet-next').textContent = next
    ? '再獲得 ' + number.format(next.min - student.points) + ' 點即可成為' + next.name + '。'
    : '寵物已達到最高階段。';
}

function renderPetDialog(student, selectedPet) {
  const stage = petStage(student.growthPoints, growth);
  const highest = growth.regress ? '' : ' · 曾達 ' + number.format(student.growthPoints) + ' 點';
  byId('pet-student').textContent = student.seat + ' 號 ' + student.name + ' · 目前 ' + number.format(student.points) + ' 點' + highest;
  const choices = pets.map(pet => {
    const label = element('label', 'pet-option');
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = 'pet';
    input.value = pet.id;
    input.checked = pet.id === selectedPet;
    input.addEventListener('change', () => {
      if (input.checked) renderPetGrowth(pet, student);
    });
    const preview = element('span', 'pet-option-preview');
    preview.append(petSprite(pet, stage), element('span', '', pet.name));
    label.append(input, preview);
    return label;
  });
  byId('pet-options').replaceChildren(...choices);
  renderPetGrowth(petById(selectedPet), student);
}

function studentCard(student) {
  const item = element('li', 'student-card');
  item.dataset.id = student.id;
  item.dataset.color = String(student.seat % 4);
  const label = element('label', 'student-choice');
  const check = document.createElement('input');
  check.type = 'checkbox';
  check.setAttribute('aria-label', '選取 ' + student.seat + ' 號 ' + student.name);
  const initials = element('span', 'avatar', Array.from(student.name)[0]);
  initials.setAttribute('aria-hidden', 'true');
  const name = element('span', 'student-name', student.name);
  const seat = element('span', 'student-seat', String(student.seat).padStart(2, '0') + ' 號');
  const identity = element('span', 'identity');
  identity.append(name, seat);
  const score = element('span', 'student-points', number.format(student.points));
  score.append(element('small', '', ' 點'));
  label.append(check, initials, identity, score);

  const archive = element('button', 'archive-button', '移出');
  archive.type = 'button';
  archive.setAttribute('aria-label', '移出 ' + student.seat + ' 號 ' + student.name);
  archive.addEventListener('click', () => {
    archiveTarget = student;
    setMessage('archive-error', '');
    byId('archive-description').textContent = '將 ' + student.seat + ' 號 ' + student.name + ' 移出名單？既有的點數調整紀錄會保留。';
    byId('archive-dialog').showModal();
  });
  check.addEventListener('change', () => {
    if (check.checked) selected.add(student.id);
    else selected.delete(student.id);
    renderSelection();
  });
  const edit = element('button', 'archive-button edit-button', '編輯');
  edit.type = 'button';
  edit.setAttribute('aria-label', '編輯 ' + student.seat + ' 號 ' + student.name);
  edit.addEventListener('click', () => openStudentEditor('edit', student));
  const actions = element('div', 'student-actions');
  actions.append(edit, archive);
  item.append(label, actions, petButton(student));
  return item;
}

function renderRoster() {
  const visible = visibleStudents();
  byId('total-students').textContent = number.format(students.length);
  byId('total-points').textContent = number.format(students.reduce((total, student) => total + student.points, 0));
  byId('roster-count').textContent = visible.length + ' 人';
  byId('students').replaceChildren(...visible.map(studentCard));
  const empty = students.length === 0 ? '名單目前是空的。按「新增學生」加入第一位學生。' : '找不到符合的學生。';
  setMessage('empty-roster', visible.length ? '' : empty);
  renderSelection();
}

function renderSelection() {
  const visible = visibleStudents();
  const allVisibleSelected = visible.length > 0 && visible.every(student => selected.has(student.id));
  byId('selection-count').textContent = '已選 ' + selected.size + ' 位學生';
  byId('clear-selection').disabled = !selected.size || adjusting;
  byId('select-all').textContent = allVisibleSelected ? '取消選取顯示學生' : '選取顯示學生';
  byId('select-all').disabled = adjusting || !visible.length
    || (!allVisibleSelected && selected.size >= maxSelection);
  byId('apply').disabled = adjusting || selected.size === 0;
  byId('mobile-adjust').hidden = selected.size === 0;
  byId('mobile-adjust').textContent = '調整點數 · 已選 ' + selected.size + ' 位';
  for (const card of byId('students').children) {
    const check = card.querySelector('input');
    check.checked = selected.has(card.dataset.id);
    check.disabled = adjusting || (!check.checked && selected.size >= maxSelection);
    for (const button of card.querySelectorAll('.student-actions button')) button.disabled = adjusting;
  }
  const names = students.filter(student => selected.has(student.id));
  const chips = names.slice(0, 8).map(student => element('li', 'chip', student.seat + ' 號 ' + student.name));
  if (names.length > 8) chips.push(element('li', 'chip', '另 ' + (names.length - 8) + ' 位'));
  byId('selected-names').replaceChildren(...chips);
}

const historyPageSize = 20;

function filteredHistory() {
  const startValue = byId('history-start').value;
  const endValue = byId('history-end').value;
  const invalid = !!(startValue && endValue && startValue > endValue);
  setMessage('history-error', invalid ? '結束日期須在起始日期當天或之後。' : '');
  if (invalid) return [];
  const start = startValue ? Date.parse(startValue + 'T00:00:00+08:00') : -Infinity;
  const end = endValue ? Date.parse(endValue + 'T00:00:00+08:00') + 86400000 : Infinity;
  return records.filter(record => record.createdAt >= start && record.createdAt < end);
}

function renderHistory() {
  const filtered = filteredHistory();
  const pages = Math.max(1, Math.ceil(filtered.length / historyPageSize));
  historyPage = Math.min(historyPage, pages);
  const offset = (historyPage - 1) * historyPageSize;
  byId('history-pagination').hidden = !filtered.length;
  byId('history-prev').disabled = historyPage === 1;
  byId('history-next').disabled = historyPage === pages;
  byId('export-history').disabled = !filtered.length;
  byId('history-page').textContent = '第 ' + historyPage + ' / ' + pages + ' 頁 · ' + filtered.length + ' 筆';
  setMessage('empty-history', filtered.length ? '' : records.length ? '這段日期沒有調整紀錄。' : '目前沒有點數調整紀錄。');
  byId('records').replaceChildren(...filtered.slice(offset, offset + historyPageSize).map(record => {
    const entry = element('li', 'record');
    const score = element('span', 'record-score', (record.delta > 0 ? '+' : '−') + Math.abs(record.delta) + ' 點');
    score.classList.toggle('negative', record.delta < 0);
    const details = element('div', 'record-details');
    const names = record.students.map(student => student.seat + ' 號 ' + student.name).join('、');
    const reason = record.undoOf ? '撤銷 · ' + record.reason : record.reason;
    details.append(element('strong', '', reason), element('p', '', record.students.length + ' 位學生 · ' + names));
    const actions = element('div', 'record-actions');
    actions.append(element('time', '', date.format(record.createdAt)));
    if (record.undone) {
      actions.append(element('span', 'count', '已撤銷'));
    } else if (!record.undoOf) {
      const undo = element('button', 'quiet', '撤銷');
      undo.type = 'button';
      undo.setAttribute('aria-label', '撤銷「' + record.reason + '」');
      undo.addEventListener('click', () => {
        undoTarget = record;
        setMessage('undo-error', '');
        byId('undo-description').textContent = '撤銷「' + record.reason + '」的 ' + record.students.length
          + ' 位學生點數調整？系統會新增一筆反向調整並保留原始紀錄。';
        byId('undo-dialog').showModal();
      });
      actions.append(undo);
    }
    entry.append(score, details, actions);
    return entry;
  }));
}

function renderArchived() {
  byId('empty-archived').hidden = !!archivedStudents.length;
  byId('archived-list').replaceChildren(...archivedStudents.map(student => {
    const row = element('li', 'management-row');
    const label = student.seat + ' 號 ' + student.name;
    const restore = element('button', 'secondary', '復原');
    restore.type = 'button';
    restore.setAttribute('aria-label', '復原 ' + label);
    restore.addEventListener('click', () => {
      byId('archived-dialog').close();
      openStudentEditor('restore', student);
    });
    row.append(element('span', '', label + ' · ' + number.format(student.points) + ' 點'), restore);
    return row;
  }));
}

function openStudentEditor(action, student) {
  const occupied = new Set(students.map(entry => entry.seat));
  const available = Array.from({ length: 999 }, (_, index) => index + 1).find(seat => !occupied.has(seat));
  const title = { add: '新增學生', edit: '編輯學生', restore: '復原學生' }[action];
  studentChange = { action, id: student?.id };
  byId('add').reset();
  byId('add-title').textContent = title;
  byId('student-submit').textContent = { add: '新增', edit: '儲存', restore: '復原' }[action];
  byId('name').readOnly = action === 'restore';
  byId('name').value = student?.name ?? '';
  // Keep the old seat available for review even if it is now occupied.
  byId('seat').value = student?.seat ?? available ?? '';
  setMessage('add-error', action === 'restore' && occupied.has(student.seat) ? '原座號已有人使用，請輸入新座號。' : '');
  byId('add-dialog').showModal();
  byId(action === 'restore' ? 'seat' : 'name').focus();
}

function refreshImport(rows) {
  importRows = rows;
  const invalid = rows.filter(row => row.issue).length;
  byId('confirm-import').disabled = !rows.length || !!invalid;
  byId('import-preview').hidden = !rows.length;
  byId('import-summary').textContent = rows.length
    ? (rows.length - invalid) + ' 位可匯入' + (invalid ? ' · ' + invalid + ' 筆需先修正' : '')
    : '';
  byId('import-rows').replaceChildren(...rows.map(({ line, seat, name, issue }) => {
    const row = document.createElement('tr');
    row.append(element('td', '', line), element('td', '', seat), element('td', '', name),
      element('td', issue ? 'error' : '', issue || '可匯入'));
    return row;
  }));
}

function setView(view) {
  const history = view === 'history';
  byId('roster').hidden = history;
  byId('history').hidden = !history;
  byId('overview-title').textContent = history ? '點數紀錄' : '班級總覽';
  byId('overview-description').textContent = history
    ? '查看每次加扣點的原因、時間與學生。'
    : '查看學生點數，選取學生即可加點或扣點。';
  for (const button of byId('nav').querySelectorAll('button')) {
    if (button.dataset.view === view) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
}

function showEntry(title, message, login = false) {
  byId('entry').hidden = false;
  byId('entry-title').textContent = title;
  setMessage('entry-status', message);
  byId('login').hidden = !login;
  byId('dashboard').hidden = true;
  byId('nav').hidden = true;
}

function connect(storeToUse, demo = false) {
  const currentSession = ++session;
  store = storeToUse;
  stopListening = store.subscribe(
    data => {
      if (currentSession !== session) return;
      const bySeat = (a, b) => a.seat - b.seat || a.name.localeCompare(b.name, 'zh-TW');
      students = data.students.sort(bySeat);
      archivedStudents = data.archived.sort(bySeat);
      records = data.records;
      growth = data.growth;
      const active = new Set(students.map(student => student.id));
      for (const id of selected) {
        if (!active.has(id)) selected.delete(id);
      }
      renderRoster();
      renderHistory();
      if (byId('archived-dialog').open) renderArchived();
      if (byId('pet-dialog').open) {
        const student = students.find(student => student.id === petTarget);
        if (student) {
          const chosen = new FormData(byId('pet-form')).get('pet');
          renderPetDialog(student, chosen ?? petById(student.pet).id);
        }
      }
      byId('entry').hidden = true;
      byId('dashboard').hidden = false;
      byId('nav').hidden = false;
      byId('demo').hidden = !demo;
    },
    error => {
      if (currentSession !== session) return;
      disconnect();
      const message = error.code === 'permission-denied'
        ? '此帳號尚未取得教師權限。請在 Firebase 設定教師名單後重新登入。'
        : '請確認網路及 Firebase 設定，再登出並重新登入。';
      showEntry('無法開啟班級', message);
    }
  );
}

function disconnect() {
  session += 1;
  stopListening?.();
  stopListening = undefined;
  store = undefined;
  students = [];
  records = [];
  archivedStudents = [];
  growth = defaultGrowth;
  historyPage = 1;
  adjustRequest = undefined;
  refreshImport([]);
  for (const id of ['history-start', 'history-end']) byId(id).value = '';
  selected.clear();
  clearTimeout(toastTimer);
  setMessage('toast', '');
  for (const id of ['add', 'archive', 'adjust', 'pet-form', 'undo-form', 'import-form', 'growth-form']) byId(id).reset();
  for (const id of ['add-dialog', 'archive-dialog', 'pet-dialog', 'undo-dialog', 'import-dialog', 'growth-dialog', 'archived-dialog']) byId(id).close();
  byId('search').value = '';
  setMessage('adjust-error', '');
  renderRoster();
  renderHistory();
  setView('roster');
}

function errorMessage(error) {
  if (!error.code) return error.message;
  if (error.code === 'permission-denied') return '帳號沒有操作權限，請確認教師名單設定。';
  return '操作未完成，請確認網路連線後再試。';
}

function onSubmit(id, errorId, action) {
  const form = byId(id);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (form.dataset.busy) return;
    const currentSession = session;
    const submit = form.querySelector('[type="submit"]');
    form.dataset.busy = 'true';
    const dialog = form.closest('dialog');
    const cancel = event => event.preventDefault();
    dialog?.addEventListener('cancel', cancel);
    const close = dialog?.querySelector('[data-close]');
    if (close) close.disabled = true;
    submit.disabled = true;
    setMessage(errorId, '');
    try {
      await action(() => currentSession === session);
    } catch (error) {
      if (currentSession === session) setMessage(errorId, errorMessage(error));
    } finally {
      dialog?.removeEventListener('cancel', cancel);
      if (close) close.disabled = false;
      delete form.dataset.busy;
      submit.disabled = id === 'import-form' && (!importRows.length || importRows.some(row => row.issue));
      renderSelection();
    }
  });
}

byId('nav').addEventListener('click', event => {
  const view = event.target.dataset.view;
  if (view) setView(view);
});
byId('search').addEventListener('input', renderRoster);
byId('mobile-adjust').addEventListener('click', () => byId('adjust-title').focus());
byId('clear-selection').addEventListener('click', () => {
  selected.clear();
  renderSelection();
});
byId('select-all').addEventListener('click', () => {
  const visible = visibleStudents();
  if (visible.every(student => selected.has(student.id))) {
    visible.forEach(student => selected.delete(student.id));
  } else {
    for (const student of visible) {
      if (selected.size >= maxSelection) {
        notify('每次最多可調整 100 位學生。');
        break;
      }
      selected.add(student.id);
    }
  }
  renderSelection();
});
byId('open-add').addEventListener('click', () => openStudentEditor('add'));
byId('open-archived').addEventListener('click', () => {
  renderArchived();
  byId('archived-dialog').showModal();
});
byId('open-growth').addEventListener('click', () => {
  for (const field of ['juvenile', 'adult', 'guardian']) byId(field).value = growth[field];
  byId('regress').checked = growth.regress;
  setMessage('growth-error', '');
  byId('growth-dialog').showModal();
});
byId('open-import').addEventListener('click', () => {
  byId('import-form').reset();
  byId('roster-file').required = true;
  byId('import-shared-roster').hidden = !store.sharedStudents;
  refreshImport([]);
  setMessage('import-error', '');
  byId('import-dialog').showModal();
});
byId('import-shared-roster').addEventListener('click', async () => {
  const currentSession = session;
  const button = byId('import-shared-roster');
  button.disabled = true;
  byId('roster-file').value = '';
  byId('roster-file').required = false;
  refreshImport([]);
  setMessage('import-error', '');
  try {
    const profiles = await store.sharedStudents();
    if (session !== currentSession || !byId('import-dialog').open || byId('roster-file').files.length) return;
    const linked = new Set([...students, ...archivedStudents].map(student => student.id));
    const candidates = profiles.filter(profile => !linked.has(profile.id));
    if (!candidates.length) {
      setMessage('import-summary', '共用名冊目前沒有可帶入的新學生。');
      return;
    }
    const rows = ['seat,name', ...candidates.map(({ name, seat }) => seat + ',"' + name.replaceAll('"', '""') + '"')];
    refreshImport(rosterPreview(rows.join('\n'), students));
  } catch (error) {
    if (session === currentSession) setMessage('import-error', errorMessage(error));
  } finally {
    button.disabled = false;
  }
});
byId('roster-file').addEventListener('change', async () => {
  byId('roster-file').required = true;
  const file = byId('roster-file').files[0];
  const currentSession = session;
  refreshImport([]);
  setMessage('import-error', '');
  if (!file) return;
  try {
    if (file.size > 256000) throw new Error('CSV 檔案須小於 256 KB。');
    const source = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
    if (currentSession === session && file === byId('roster-file').files[0]) refreshImport(rosterPreview(source, students));
  } catch (error) {
    if (currentSession !== session || file !== byId('roster-file').files[0]) return;
    setMessage('import-error', error instanceof TypeError ? '請將 CSV 存成 UTF-8 格式。' : error.message);
  }
});

for (const id of ['history-start', 'history-end']) byId(id).addEventListener('change', () => {
  historyPage = 1;
  renderHistory();
});
byId('clear-dates').addEventListener('click', () => {
  for (const id of ['history-start', 'history-end']) byId(id).value = '';
  historyPage = 1;
  renderHistory();
});
byId('history-prev').addEventListener('click', () => { historyPage -= 1; renderHistory(); });
byId('history-next').addEventListener('click', () => { historyPage += 1; renderHistory(); });
byId('export-history').addEventListener('click', () => {
  const href = URL.createObjectURL(new Blob([historyCsv(filteredHistory())], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = href;
  link.download = '班級點數紀錄.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
});
for (const button of document.querySelectorAll('[data-close]')) {
  button.addEventListener('click', () => byId(button.dataset.close).close());
}

onSubmit('add', 'add-error', async isCurrent => {
  const name = byId('name').value.trim();
  const seat = byId('seat').valueAsNumber;
  const { action, id } = studentChange;
  await store.changeRoster([{ action, id: id ?? crypto.randomUUID(), name, seat }]);
  if (!isCurrent()) return;
  byId('add-dialog').close();
  notify({ add: '已新增 ', edit: '已更新 ', restore: '已復原 ' }[action] + name + '。');
});
onSubmit('archive', 'archive-error', async isCurrent => {
  const { id, name } = archiveTarget;
  await store.changeRoster([{ action: 'archive', id }]);
  if (!isCurrent()) return;
  byId('archive-dialog').close();
  notify('已將 ' + name + ' 移出名單。');
});
onSubmit('pet-form', 'pet-error', async isCurrent => {
  const student = students.find(student => student.id === petTarget);
  if (!student) throw new Error('這位學生已移出名單。');
  const pet = petById(new FormData(byId('pet-form')).get('pet'));
  await store.changeRoster([{ action: 'pet', id: student.id, pet: pet.id }]);
  if (!isCurrent()) return;
  byId('pet-dialog').close();
  byId('students').querySelector('[data-id="' + CSS.escape(student.id) + '"] .student-pet')?.focus();
  notify('已為 ' + student.name + ' 選擇' + pet.name + '。');
});
onSubmit('import-form', 'import-error', async isCurrent => {
  if (!importRows.length || importRows.some(row => row.issue)) throw new Error('請先修正名單預覽中的問題。');
  const changes = importRows.map(({ name, seat }) => ({ action: 'add', id: crypto.randomUUID(), name, seat }));
  await store.changeRoster(changes);
  if (!isCurrent()) return;
  byId('import-dialog').close();
  notify('已匯入 ' + changes.length + ' 位學生。');
});
onSubmit('growth-form', 'growth-error', async isCurrent => {
  const next = Object.fromEntries(['juvenile', 'adult', 'guardian'].map(key => [key, byId(key).valueAsNumber]));
  await store.setGrowth(validateGrowth({ ...next, regress: byId('regress').checked }));
  if (!isCurrent()) return;
  byId('growth-dialog').close();
  notify('已儲存寵物成長設定。');
});
onSubmit('undo-form', 'undo-error', async isCurrent => {
  await store.undo(undoTarget.id);
  if (!isCurrent()) return;
  byId('undo-dialog').close();
  notify('已撤銷這批調整。');
});
onSubmit('adjust', 'adjust-error', async isCurrent => {
  const ids = students.filter(student => selected.has(student.id)).map(student => student.id);
  const reason = byId('reason').value.trim();
  if (!ids.length) throw new Error('請至少選取一位學生。');
  if (!reason) throw new Error('請輸入調整原因。');
  const points = byId('points').valueAsNumber;
  if (!Number.isInteger(points) || points < 1 || points > 999) throw new Error('請輸入 1 至 999 的整數點數。');
  const direction = Number(new FormData(byId('adjust')).get('direction'));
  adjusting = true;
  byId('adjust-fields').disabled = true;
  renderSelection();
  try {
    const delta = points * direction;
    const input = JSON.stringify([ids.toSorted(), delta, reason]);
    if (adjustRequest?.input !== input) adjustRequest = { input, id: crypto.randomUUID() };
    await store.adjust(adjustRequest.id, ids, delta, reason);
    if (!isCurrent()) return;
    adjustRequest = undefined;
    selected.clear();
    byId('adjust').reset();
    notify('已為 ' + ids.length + ' 位學生各' + (direction > 0 ? '加' : '扣') + ' ' + points + ' 點。');
  } finally {
    adjusting = false;
    byId('adjust-fields').disabled = false;
  }
});

async function start() {
  if (isLocal && !useEmulators && !centralPortal) {
    connect(demoStore(), true);
    return;
  }
  const firebase = await firebaseConnection();
  onSubmit('login', 'entry-status', async () => {
    try {
      await firebase.login(byId('email').value.trim(), byId('password').value);
    } catch (error) {
      const message = error.code === 'auth/network-request-failed'
        ? '無法連線，請檢查網路後再試。'
        : '登入失敗。請確認教師帳號及密碼。';
      throw new Error(message);
    }
  });
  byId('sign-out').addEventListener('click', async () => {
    try {
      await firebase.logout();
    } catch {
      notify('登出失敗，請再試一次。');
    }
  });
  firebase.onUser(user => {
    disconnect();
    byId('sign-out').hidden = !user;
    if (user) {
      byId('login').reset();
      showEntry('正在載入班級', '正在同步學生名單與點數紀錄。');
      connect(firebase.classroom(user));
    } else if (centralPortal) {
      location.replace('/?platform=award');
    } else {
      showEntry('教師登入', '使用 Firebase 管理員建立的教師帳號。', true);
    }
  });
}

start().catch(error => {
  console.error(error);
  showEntry('無法啟動班級獎勵系統', '請確認 Firebase Hosting 設定與網路連線後重新整理。');
});
