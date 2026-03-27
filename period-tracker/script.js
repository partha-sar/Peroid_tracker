// ===== State =====
let state = {
  lastPeriod: '',      // ISO date string
  cycleLength: 28,
  periodDuration: 5,
  symptoms: {},        // { 'YYYY-MM-DD': { mood, cramps, headache, energy, notes } }
  darkMode: false,
  pin: ''
};

let currentMonth;     // Date object for calendar view
let selectedDate = null;

// ===== LocalStorage =====
function saveState() {
  localStorage.setItem('pt_state', JSON.stringify(state));
}

function loadState() {
  const raw = localStorage.getItem('pt_state');
  if (raw) {
    try { state = { ...state, ...JSON.parse(raw) }; } catch (e) {}
  }
}

// ===== Date Helpers =====
function toISO(date) {
  return date.toISOString().split('T')[0];
}

function parseISO(str) {
  // Parse as local date to avoid timezone shifts
  const [y, m, d] = str.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function addDays(date, n) {
  const d = new Date(date);
  d.setDate(d.getDate() + n);
  return d;
}

function diffDays(a, b) {
  return Math.round((b - a) / 86400000);
}

// ===== Cycle Calculations =====
function calcCycleData() {
  if (!state.lastPeriod) return null;

  const last = parseISO(state.lastPeriod);
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  // Find the most recent period start on or before today
  let periodStart = new Date(last);
  while (addDays(periodStart, state.cycleLength) <= today) {
    periodStart = addDays(periodStart, state.cycleLength);
  }

  const nextPeriod = addDays(periodStart, state.cycleLength);
  // Ovulation ~14 days before next period
  const ovulation = addDays(nextPeriod, -14);
  // Fertile window: 5 days before ovulation + ovulation day
  const fertileStart = addDays(ovulation, -5);
  const fertileEnd = ovulation;

  const cycleDay = diffDays(periodStart, today) + 1;
  const daysUntil = diffDays(today, nextPeriod);

  return { periodStart, nextPeriod, ovulation, fertileStart, fertileEnd, cycleDay, daysUntil };
}

// Returns a Set of ISO date strings for a given type across multiple cycles
function getMarkedDates(year, month) {
  const periodDays = new Set();
  const fertileDays = new Set();
  const ovulationDays = new Set();

  if (!state.lastPeriod) return { periodDays, fertileDays, ovulationDays };

  const last = parseISO(state.lastPeriod);
  // Generate cycles covering ±2 months around the viewed month
  const viewStart = new Date(year, month - 2, 1);
  const viewEnd = new Date(year, month + 2, 0);

  let cycleStart = new Date(last);
  // Rewind to before viewStart
  while (cycleStart > viewStart) {
    cycleStart = addDays(cycleStart, -state.cycleLength);
  }

  while (cycleStart <= viewEnd) {
    // Period days
    for (let i = 0; i < state.periodDuration; i++) {
      periodDays.add(toISO(addDays(cycleStart, i)));
    }
    // Ovulation & fertile
    const nextP = addDays(cycleStart, state.cycleLength);
    const ov = addDays(nextP, -14);
    ovulationDays.add(toISO(ov));
    for (let i = -5; i <= 0; i++) {
      fertileDays.add(toISO(addDays(ov, i)));
    }
    cycleStart = addDays(cycleStart, state.cycleLength);
  }

  // Remove ovulation from fertile (it gets its own style)
  ovulationDays.forEach(d => fertileDays.delete(d));

  return { periodDays, fertileDays, ovulationDays };
}

// ===== Insights =====
function updateInsights() {
  const data = calcCycleData();
  if (!data) {
    ['next-period-date', 'days-until', 'cycle-day', 'ovulation-date'].forEach(id => {
      document.getElementById(id).textContent = '—';
    });
    return;
  }

  const fmt = d => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  document.getElementById('next-period-date').textContent = fmt(data.nextPeriod);
  document.getElementById('days-until').textContent =
    data.daysUntil === 0 ? 'Today' : data.daysUntil < 0 ? 'Now' : `${data.daysUntil}d`;
  document.getElementById('cycle-day').textContent = `Day ${Math.max(1, data.cycleDay)}`;
  document.getElementById('ovulation-date').textContent = fmt(data.ovulation);
}

// ===== Calendar =====
function renderCalendar() {
  const year = currentMonth.getFullYear();
  const month = currentMonth.getMonth(); // 0-indexed

  document.getElementById('calendar-title').textContent =
    currentMonth.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

  const { periodDays, fertileDays, ovulationDays } = getMarkedDates(year, month + 1);

  const today = toISO(new Date());
  const grid = document.getElementById('calendar-grid');

  // Remove old day cells (keep day-name headers = first 7 children)
  while (grid.children.length > 7) grid.removeChild(grid.lastChild);

  const firstDay = new Date(year, month, 1).getDay(); // 0=Sun
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  // Empty cells before first day
  for (let i = 0; i < firstDay; i++) {
    const empty = document.createElement('div');
    empty.className = 'day-cell empty';
    grid.appendChild(empty);
  }

  for (let d = 1; d <= daysInMonth; d++) {
    const iso = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const cell = document.createElement('div');
    cell.className = 'day-cell';
    cell.textContent = d;
    cell.dataset.date = iso;

    if (iso === today) cell.classList.add('today');
    if (periodDays.has(iso)) cell.classList.add('period-day');
    else if (ovulationDays.has(iso)) {
      cell.classList.add('ovulation-day');
      const star = document.createElement('span');
      star.className = 'ov-star';
      star.textContent = '★';
      cell.appendChild(star);
    } else if (fertileDays.has(iso)) cell.classList.add('fertile-day');

    if (state.symptoms[iso]) cell.classList.add('has-log');

    cell.addEventListener('click', () => openSymptomModal(iso));
    grid.appendChild(cell);
  }
}

// ===== Symptom Modal =====
function openSymptomModal(iso) {
  selectedDate = iso;
  const d = parseISO(iso);
  document.getElementById('modal-date-title').textContent =
    d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });

  const log = state.symptoms[iso] || {};

  // Reset all selections
  document.querySelectorAll('.emoji-picker button, .scale-picker button').forEach(btn => {
    btn.classList.remove('selected');
  });

  // Restore saved values
  if (log.mood) selectPickerValue('mood', log.mood);
  if (log.cramps !== undefined) selectPickerValue('cramps', String(log.cramps));
  if (log.headache !== undefined) selectPickerValue('headache', String(log.headache));
  if (log.energy) selectPickerValue('energy', log.energy);
  document.getElementById('symptom-notes').value = log.notes || '';

  document.getElementById('symptom-modal').classList.remove('hidden');
}

function selectPickerValue(field, val) {
  const container = document.querySelector(`[data-field="${field}"]`);
  if (!container) return;
  container.querySelectorAll('button').forEach(btn => {
    if (btn.dataset.val === val) btn.classList.add('selected');
  });
}

function getPickerValue(field) {
  const container = document.querySelector(`[data-field="${field}"]`);
  if (!container) return null;
  const sel = container.querySelector('button.selected');
  return sel ? sel.dataset.val : null;
}

function closeSymptomModal() {
  document.getElementById('symptom-modal').classList.add('hidden');
  selectedDate = null;
}

// ===== Settings =====
function loadSettingsUI() {
  if (state.lastPeriod) document.getElementById('last-period').value = state.lastPeriod;
  document.getElementById('cycle-length').value = state.cycleLength;
  document.getElementById('period-duration').value = state.periodDuration;
}

function saveSettings() {
  const lp = document.getElementById('last-period').value;
  const cl = parseInt(document.getElementById('cycle-length').value);
  const pd = parseInt(document.getElementById('period-duration').value);

  if (!lp) { alert('Please enter your last period start date.'); return; }
  if (cl < 21 || cl > 45) { alert('Cycle length must be between 21 and 45 days.'); return; }
  if (pd < 2 || pd > 10) { alert('Period duration must be between 2 and 10 days.'); return; }

  state.lastPeriod = lp;
  state.cycleLength = cl;
  state.periodDuration = pd;
  saveState();
  updateInsights();
  renderCalendar();
}

// ===== Dark Mode =====
function applyDarkMode() {
  document.documentElement.setAttribute('data-theme', state.darkMode ? 'dark' : '');
  document.getElementById('dark-mode-toggle').textContent = state.darkMode ? '☀️' : '🌙';
}

// ===== Export / Import =====
function exportData() {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `period-tracker-${toISO(new Date())}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

function importData(file) {
  const reader = new FileReader();
  reader.onload = e => {
    try {
      const imported = JSON.parse(e.target.result);
      state = { ...state, ...imported };
      saveState();
      loadSettingsUI();
      applyDarkMode();
      updateInsights();
      renderCalendar();
      alert('Data imported successfully.');
    } catch {
      alert('Invalid file. Please select a valid export file.');
    }
  };
  reader.readAsText(file);
}

// ===== PIN Lock =====
function checkLock() {
  if (state.pin) {
    document.getElementById('lock-screen').classList.remove('hidden');
    document.getElementById('app').style.display = 'none';
  }
}

function unlock() {
  const entered = document.getElementById('pin-input').value;
  if (entered === state.pin) {
    document.getElementById('lock-screen').classList.add('hidden');
    document.getElementById('app').style.display = '';
    document.getElementById('pin-input').value = '';
    document.getElementById('pin-error').classList.add('hidden');
  } else {
    document.getElementById('pin-error').classList.remove('hidden');
    document.getElementById('pin-input').value = '';
  }
}

// ===== Init =====
function init() {
  loadState();
  applyDarkMode();
  checkLock();
  loadSettingsUI();

  currentMonth = new Date();
  currentMonth.setDate(1);

  updateInsights();
  renderCalendar();

  // Settings
  document.getElementById('save-settings').addEventListener('click', saveSettings);

  // Calendar nav
  document.getElementById('prev-month').addEventListener('click', () => {
    currentMonth.setMonth(currentMonth.getMonth() - 1);
    renderCalendar();
  });
  document.getElementById('next-month').addEventListener('click', () => {
    currentMonth.setMonth(currentMonth.getMonth() + 1);
    renderCalendar();
  });

  // Symptom modal
  document.getElementById('modal-close').addEventListener('click', closeSymptomModal);
  document.getElementById('symptom-modal').addEventListener('click', e => {
    if (e.target === e.currentTarget) closeSymptomModal();
  });

  // Picker buttons
  document.querySelectorAll('.emoji-picker, .scale-picker').forEach(picker => {
    picker.addEventListener('click', e => {
      const btn = e.target.closest('button');
      if (!btn) return;
      picker.querySelectorAll('button').forEach(b => b.classList.remove('selected'));
      btn.classList.add('selected');
    });
  });

  // Save symptoms
  document.getElementById('save-symptoms').addEventListener('click', () => {
    if (!selectedDate) return;
    const log = {
      mood: getPickerValue('mood'),
      cramps: getPickerValue('cramps'),
      headache: getPickerValue('headache'),
      energy: getPickerValue('energy'),
      notes: document.getElementById('symptom-notes').value.trim()
    };
    // Only save if something was entered
    const hasData = Object.values(log).some(v => v !== null && v !== '');
    if (hasData) {
      state.symptoms[selectedDate] = log;
    } else {
      delete state.symptoms[selectedDate];
    }
    saveState();
    renderCalendar();
    closeSymptomModal();
  });

  // Dark mode
  document.getElementById('dark-mode-toggle').addEventListener('click', () => {
    state.darkMode = !state.darkMode;
    applyDarkMode();
    saveState();
  });

  // Export
  document.getElementById('export-btn').addEventListener('click', exportData);

  // Import
  document.getElementById('import-btn').addEventListener('click', () => {
    document.getElementById('import-file').click();
  });
  document.getElementById('import-file').addEventListener('change', e => {
    if (e.target.files[0]) importData(e.target.files[0]);
    e.target.value = '';
  });

  // PIN lock button
  document.getElementById('lock-btn').addEventListener('click', () => {
    document.getElementById('new-pin').value = '';
    document.getElementById('pin-modal').classList.remove('hidden');
  });
  document.getElementById('pin-modal-close').addEventListener('click', () => {
    document.getElementById('pin-modal').classList.add('hidden');
  });
  document.getElementById('pin-modal').addEventListener('click', e => {
    if (e.target === e.currentTarget) document.getElementById('pin-modal').classList.add('hidden');
  });
  document.getElementById('save-pin').addEventListener('click', () => {
    const pin = document.getElementById('new-pin').value.trim();
    if (pin && !/^\d{4}$/.test(pin)) { alert('PIN must be exactly 4 digits.'); return; }
    state.pin = pin;
    saveState();
    document.getElementById('pin-modal').classList.add('hidden');
    alert(pin ? 'PIN set successfully.' : 'PIN updated.');
  });
  document.getElementById('remove-pin').addEventListener('click', () => {
    state.pin = '';
    saveState();
    document.getElementById('pin-modal').classList.add('hidden');
    alert('PIN removed.');
  });

  // Lock screen unlock
  document.getElementById('pin-submit').addEventListener('click', unlock);
  document.getElementById('pin-input').addEventListener('keydown', e => {
    if (e.key === 'Enter') unlock();
  });
}

document.addEventListener('DOMContentLoaded', init);
