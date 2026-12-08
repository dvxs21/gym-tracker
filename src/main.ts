import './styles.css';
import {
  type DateKey,
  addDays,
  formatLong,
  formatMedium,
  formatMonthLong,
  isValidDateKey,
  parseDateKey,
  todayKey,
} from './dates';
import { buildLayout, moveKey, type HeatmapLayout } from './heatmap';
import { type Entries, type Workout, levelFor, monthTotals, parseExercises, parseMinutes } from './model';
import { STORAGE_KEY, buildBackup, loadEntries, parseBackup, saveEntries } from './storage';

// ---------- DOM ----------

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing #${id}`);
  return el as T;
};

const el = {
  todayLabel: $('today-label'),
  logBtn: $<HTMLButtonElement>('log-btn'),
  banner: $('banner'),
  bannerText: $('banner-text'),
  bannerActions: $('banner-actions'),
  bannerReset: $<HTMLButtonElement>('banner-reset'),
  monthName: $('month-name'),
  statDays: $('stat-days'),
  statMinutes: $('stat-minutes'),
  statExercises: $('stat-exercises'),
  yearDays: $('year-days'),
  hmScroll: $('hm-scroll'),
  hmGrid: $('hm-grid'),
  detail: $('day-detail'),
  entryCount: $('entry-count'),
  exportBtn: $<HTMLButtonElement>('export-btn'),
  importBtn: $<HTMLButtonElement>('import-btn'),
  importFile: $<HTMLInputElement>('import-file'),
  dialog: $<HTMLDialogElement>('log-dialog'),
  form: $<HTMLFormElement>('log-form'),
  logTitle: $('log-title'),
  logNotice: $('log-notice'),
  logClose: $<HTMLButtonElement>('log-close'),
  fDate: $<HTMLInputElement>('f-date'),
  fMinutes: $<HTMLInputElement>('f-minutes'),
  fExercises: $<HTMLInputElement>('f-exercises'),
  eDate: $('e-date'),
  eMinutes: $('e-minutes'),
  eExercises: $('e-exercises'),
  logError: $('log-error'),
  confirm: $<HTMLDialogElement>('confirm-dialog'),
  confirmTitle: $('confirm-title'),
  confirmBody: $('confirm-body'),
  confirmOk: $<HTMLButtonElement>('confirm-ok'),
  confirmCancel: $<HTMLButtonElement>('confirm-cancel'),
  toast: $('toast'),
};

// ---------- State ----------

type StorageState = 'ok' | 'unavailable' | 'corrupt';

const state = {
  entries: {} as Entries,
  storage: 'ok' as StorageState,
  storageError: '',
  today: todayKey(),
  selected: todayKey(),
  layout: null as HeatmapLayout | null,
  /** Date whose stored values are currently loaded into the form, if any. */
  formLoadedFrom: null as DateKey | null,
};

const cellByDate = new Map<DateKey, HTMLButtonElement>();

// ---------- Persistence ----------

function loadFromStorage(): void {
  const result = loadEntries();
  if (result.status === 'ok') {
    state.entries = result.entries;
    state.storage = 'ok';
    state.storageError = '';
  } else {
    state.entries = {};
    state.storage = result.status;
    state.storageError = result.error;
  }
}

/** Writes `next` to storage and only then adopts it as app state. */
function commit(next: Entries, { force = false } = {}): { ok: true } | { ok: false; error: string } {
  if (state.storage === 'corrupt' && !force) {
    return {
      ok: false,
      error: 'Saving is paused because existing saved data could not be read. Import a backup or reset saved data first.',
    };
  }
  const res = saveEntries(next);
  if (!res.ok) return res;
  state.entries = next;
  if (state.storage === 'corrupt') {
    state.storage = 'ok';
    state.storageError = '';
  }
  renderAll();
  return { ok: true };
}

// ---------- Motion ----------

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

/** Plays the closing animation, then actually closes the dialog. */
function closeDialog(d: HTMLDialogElement): void {
  if (!d.open || d.classList.contains('is-closing')) return;
  if (reducedMotion.matches) {
    d.close();
    return;
  }
  d.classList.add('is-closing');
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    d.removeEventListener('animationend', onEnd);
    d.classList.remove('is-closing');
    d.close();
  };
  const onEnd = (e: AnimationEvent) => {
    if (e.target === d && !e.pseudoElement) finish();
  };
  d.addEventListener('animationend', onEnd);
  window.setTimeout(finish, 400); // in case animationend never fires
}

function openDialog(d: HTMLDialogElement): void {
  if (d.open) {
    // Still animating out from a previous close: finish it now.
    d.classList.remove('is-closing');
    d.close();
  }
  d.showModal();
}

for (const d of [el.dialog, el.confirm]) {
  // Esc: animate out instead of vanishing.
  d.addEventListener('cancel', (e) => {
    e.preventDefault();
    closeDialog(d);
  });
}

const statShown = new WeakMap<HTMLElement, number>();
const statFrames = new WeakMap<HTMLElement, number>();

/** Counts a stat from its current value to the new one. */
function animateNumber(node: HTMLElement, to: number): void {
  const from = statShown.get(node);
  statShown.set(node, to);
  cancelAnimationFrame(statFrames.get(node) ?? 0);
  if (from === undefined || from === to || reducedMotion.matches) {
    node.textContent = numberFmt.format(to);
    return;
  }
  const duration = 550;
  const start = performance.now();
  const tick = (now: number) => {
    const t = Math.min(1, (now - start) / duration);
    const eased = 1 - Math.pow(1 - t, 3);
    node.textContent = numberFmt.format(Math.round(from + (to - from) * eased));
    if (t < 1) statFrames.set(node, requestAnimationFrame(tick));
  };
  statFrames.set(node, requestAnimationFrame(tick));
  node.classList.remove('is-bumped');
  void node.offsetWidth; // restart the CSS bump
  node.classList.add('is-bumped');
}

function popCell(date: DateKey): void {
  const cell = cellByDate.get(date);
  if (!cell || reducedMotion.matches) return;
  cell.classList.remove('is-popping');
  void cell.offsetWidth;
  cell.classList.add('is-popping');
  cell.addEventListener('animationend', () => cell.classList.remove('is-popping'), { once: true });
}

// ---------- Rendering ----------

const numberFmt = new Intl.NumberFormat();

function plural(n: number, one: string, many: string): string {
  return `${numberFmt.format(n)} ${n === 1 ? one : many}`;
}

function describeWorkout(w: Workout): string {
  return `${plural(w.minutes, 'minute', 'minutes')}, ${plural(w.exercises, 'exercise', 'exercises')}`;
}

function renderAll(): void {
  renderHeader();
  renderStats();
  renderCells();
  renderDetail();
  renderBanner();
  renderDataCard();
}

function renderHeader(): void {
  el.todayLabel.textContent = formatLong(state.today).replace(/,? \d{4}$/, '');
  el.monthName.textContent = formatMonthLong(state.today);
}

function renderStats(): void {
  const t = monthTotals(state.entries, state.today);
  animateNumber(el.statDays, t.days);
  animateNumber(el.statMinutes, t.minutes);
  animateNumber(el.statExercises, t.exercises);
}

function buildGrid(): void {
  const layout = buildLayout(state.today);
  state.layout = layout;
  cellByDate.clear();
  const frag = document.createDocumentFragment();

  for (const m of layout.monthLabels) {
    const label = document.createElement('span');
    label.className = 'hm-month';
    label.setAttribute('aria-hidden', 'true');
    label.style.gridColumn = `${m.col + 1} / span 4`;
    label.textContent = m.label;
    frag.appendChild(label);
  }

  // DOM order is chronological (week by week) so screen readers read in date order;
  // CSS grid placement draws weeks as columns and weekdays as rows.
  layout.weeks.forEach((week, c) => {
    week.forEach((date, r) => {
      if (date > state.today) {
        const blank = document.createElement('span');
        blank.className = 'cell is-future';
        blank.setAttribute('aria-hidden', 'true');
        blank.style.gridColumn = String(c + 1);
        blank.style.gridRow = String(r + 2);
        frag.appendChild(blank);
        return;
      }
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cell';
      btn.dataset.date = date;
      btn.tabIndex = -1;
      btn.style.gridColumn = String(c + 1);
      btn.style.gridRow = String(r + 2);
      if (date === state.today) {
        btn.classList.add('is-today');
        btn.setAttribute('aria-current', 'date');
      }
      cellByDate.set(date, btn);
      frag.appendChild(btn);
    });
  });

  el.hmGrid.replaceChildren(frag);
  renderCells();
  // Start at the most recent weeks; older weeks are to the left.
  requestAnimationFrame(() => {
    el.hmScroll.scrollLeft = el.hmScroll.scrollWidth;
  });
}

function renderCells(): void {
  if (!state.layout) return;
  let yearDays = 0;
  for (const [date, btn] of cellByDate) {
    const w = state.entries[date];
    if (w) yearDays += 1;
    const level = levelFor(w?.minutes);
    btn.classList.remove('l0', 'l1', 'l2', 'l3', 'l4');
    btn.classList.add(`l${level}`);
    const selected = date === state.selected;
    btn.classList.toggle('is-selected', selected);
    btn.tabIndex = selected ? 0 : -1;
    const todayNote = date === state.today ? ', today' : '';
    btn.setAttribute('aria-label', `${formatLong(date)}${todayNote}: ${w ? describeWorkout(w) : 'no workout'}`);
  }
  el.yearDays.textContent = plural(yearDays, 'gym day', 'gym days');
}

function renderDetail(): void {
  const date = state.selected;
  const w = state.entries[date];
  const isToday = date === state.today;
  const hasAny = Object.keys(state.entries).length > 0;

  const wrap = document.createElement('div');
  wrap.className = 'detail-inner';

  const head = document.createElement('div');
  head.className = 'detail-head';
  const title = document.createElement('p');
  title.className = 'detail-date';
  title.textContent = formatLong(date);
  head.appendChild(title);
  if (isToday) {
    const chip = document.createElement('span');
    chip.className = 'chip';
    chip.textContent = 'Today';
    head.appendChild(chip);
  }
  wrap.appendChild(head);

  const body = document.createElement('div');
  body.className = 'detail-body';

  if (w) {
    const figures = document.createElement('p');
    figures.className = 'detail-figures';
    figures.append(
      figure(numberFmt.format(w.minutes), 'min'),
      figure(numberFmt.format(w.exercises), w.exercises === 1 ? 'exercise' : 'exercises'),
    );
    body.appendChild(figures);

    const actions = document.createElement('div');
    actions.className = 'detail-actions';
    actions.append(
      makeButton('Edit', 'btn btn-secondary btn-sm', () => openLog(date)),
      makeButton('Delete', 'btn btn-ghost-danger btn-sm', () => confirmDelete(date)),
    );
    body.appendChild(actions);
  } else {
    const msg = document.createElement('p');
    msg.className = 'detail-empty';
    msg.textContent = hasAny
      ? 'No workout logged.'
      : "No workouts yet. Each day you log fills in a square, and longer sessions show brighter. Rest days stay empty, so there's no need to log them.";
    body.appendChild(msg);
    const actions = document.createElement('div');
    actions.className = 'detail-actions';
    actions.append(makeButton(isToday ? 'Log today' : 'Log this day', 'btn btn-secondary btn-sm', () => openLog(date)));
    body.appendChild(actions);
  }
  wrap.appendChild(body);
  el.detail.replaceChildren(wrap);
}

function figure(value: string, unit: string): HTMLSpanElement {
  const span = document.createElement('span');
  const b = document.createElement('b');
  b.textContent = value;
  span.append(b, ` ${unit}`);
  return span;
}

function makeButton(label: string, className: string, onClick: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = className;
  b.textContent = label;
  b.addEventListener('click', onClick);
  return b;
}

function renderBanner(): void {
  if (state.storage === 'ok') {
    el.banner.hidden = true;
    return;
  }
  el.banner.hidden = false;
  if (state.storage === 'corrupt') {
    el.bannerText.textContent = `${state.storageError} Saving is paused so it isn't overwritten. Import a backup, or reset saved data to start fresh.`;
    el.bannerActions.hidden = false;
  } else {
    el.bannerText.textContent = state.storageError;
    el.bannerActions.hidden = true;
  }
}

function renderDataCard(): void {
  const n = Object.keys(state.entries).length;
  el.entryCount.textContent = n ? `${plural(n, 'workout', 'workouts')} saved in this browser.` : 'No workouts saved yet.';
  el.exportBtn.disabled = n === 0;
}

// ---------- Selection & keyboard ----------

function select(date: DateKey, { focus = false } = {}): void {
  state.selected = date;
  renderCells();
  renderDetail();
  if (focus) {
    const cell = cellByDate.get(date);
    if (cell) {
      cell.focus({ preventScroll: true });
      cell.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }
}

el.hmGrid.addEventListener('click', (e) => {
  const cell = (e.target as HTMLElement).closest<HTMLButtonElement>('button.cell');
  if (!cell?.dataset.date) return;
  select(cell.dataset.date, { focus: true });
});

el.hmGrid.addEventListener('focusin', (e) => {
  const cell = (e.target as HTMLElement).closest<HTMLButtonElement>('button.cell');
  if (cell?.dataset.date && cell.dataset.date !== state.selected) select(cell.dataset.date);
});

el.hmGrid.addEventListener('keydown', (e) => {
  if (!state.layout) return;
  if (e.key === 'Enter') {
    e.preventDefault();
    openLog(state.selected);
    return;
  }
  const next = moveKey(e.key, state.selected, state.layout.start, state.today, {
    shift: e.shiftKey,
    ctrl: e.ctrlKey || e.metaKey,
  });
  if (next === null) return;
  e.preventDefault();
  select(next, { focus: true });
});

// ---------- Log dialog ----------

function openLog(date: DateKey = state.today): void {
  clearFormErrors();
  el.fDate.max = state.today;
  el.fDate.min = '1900-01-01';
  el.fDate.value = date;
  el.fMinutes.value = '';
  el.fExercises.value = '';
  state.formLoadedFrom = null;
  syncFormToDate();
  openDialog(el.dialog);
  el.fMinutes.focus();
  if (el.fMinutes.value) el.fMinutes.select();
}

/** Keeps one entry per day: picking a logged date loads it for editing instead of creating a duplicate. */
function syncFormToDate(): void {
  const date = el.fDate.value;
  const existing = isValidDateKey(date) ? state.entries[date] : undefined;
  if (existing) {
    el.fMinutes.value = String(existing.minutes);
    el.fExercises.value = String(existing.exercises);
    state.formLoadedFrom = date;
    el.logTitle.textContent = 'Edit workout';
    el.logNotice.textContent = `${formatMedium(date)} is already logged. Saving updates that entry.`;
    el.logNotice.hidden = false;
  } else {
    if (state.formLoadedFrom) {
      // Values came from another day's entry; don't carry them over.
      el.fMinutes.value = '';
      el.fExercises.value = '';
      state.formLoadedFrom = null;
    }
    el.logTitle.textContent = 'Log workout';
    el.logNotice.hidden = true;
  }
}

el.fDate.addEventListener('change', () => {
  clearFieldError(el.fDate, el.eDate);
  syncFormToDate();
});
el.fMinutes.addEventListener('input', () => clearFieldError(el.fMinutes, el.eMinutes));
el.fExercises.addEventListener('input', () => clearFieldError(el.fExercises, el.eExercises));
el.logClose.addEventListener('click', () => closeDialog(el.dialog));
// Tap on the backdrop closes the sheet.
el.dialog.addEventListener('click', (e) => {
  if (e.target === el.dialog) closeDialog(el.dialog);
});

function setFieldError(input: HTMLInputElement, msgEl: HTMLElement, msg: string): void {
  input.setAttribute('aria-invalid', 'true');
  msgEl.textContent = msg;
  msgEl.hidden = false;
}
function clearFieldError(input: HTMLInputElement, msgEl: HTMLElement): void {
  input.removeAttribute('aria-invalid');
  msgEl.hidden = true;
  msgEl.textContent = '';
  el.logError.hidden = true;
}
function clearFormErrors(): void {
  clearFieldError(el.fDate, el.eDate);
  clearFieldError(el.fMinutes, el.eMinutes);
  clearFieldError(el.fExercises, el.eExercises);
}

el.form.addEventListener('submit', (e) => {
  e.preventDefault();
  clearFormErrors();
  // Re-check the date in case the dialog stayed open past midnight.
  refreshToday();

  const date = el.fDate.value;
  let firstInvalid: HTMLInputElement | null = null;
  if (!isValidDateKey(date)) {
    setFieldError(el.fDate, el.eDate, 'Pick a date.');
    firstInvalid ??= el.fDate;
  } else if (date > state.today) {
    setFieldError(el.fDate, el.eDate, 'Pick today or an earlier date.');
    firstInvalid ??= el.fDate;
  }
  const minutes = parseMinutes(el.fMinutes.value);
  if (!minutes.ok) {
    setFieldError(el.fMinutes, el.eMinutes, minutes.error);
    firstInvalid ??= el.fMinutes;
  }
  const exercises = parseExercises(el.fExercises.value);
  if (!exercises.ok) {
    setFieldError(el.fExercises, el.eExercises, exercises.error);
    firstInvalid ??= el.fExercises;
  }
  if (firstInvalid || !minutes.ok || !exercises.ok) {
    firstInvalid?.focus();
    return;
  }

  const wasLogged = Boolean(state.entries[date]);
  const next: Entries = { ...state.entries, [date]: { minutes: minutes.value, exercises: exercises.value } };
  const res = commit(next);
  if (!res.ok) {
    el.logError.textContent = res.error;
    el.logError.hidden = false;
    return;
  }
  closeDialog(el.dialog);
  select(date);
  scrollCellIntoView(date);
  popCell(date);
  toast(`${wasLogged ? 'Updated' : 'Saved'} ${formatMedium(date)}.`);
});

function scrollCellIntoView(date: DateKey): void {
  const cell = cellByDate.get(date);
  if (!cell) return;
  const sc = el.hmScroll;
  const left = cell.offsetLeft;
  if (left < sc.scrollLeft || left > sc.scrollLeft + sc.clientWidth - cell.offsetWidth) {
    sc.scrollLeft = left - sc.clientWidth / 2;
  }
}

el.logBtn.addEventListener('click', () => openLog(state.today));

// ---------- Confirm dialog ----------

function confirmAction(opts: { title: string; body: string; ok: string; danger?: boolean }): Promise<boolean> {
  el.confirmTitle.textContent = opts.title;
  el.confirmBody.textContent = opts.body;
  el.confirmOk.textContent = opts.ok;
  el.confirmOk.className = `btn ${opts.danger === false ? 'btn-primary' : 'btn-danger'}`;
  return new Promise((resolve) => {
    const finish = (value: boolean) => {
      el.confirmOk.removeEventListener('click', onOk);
      el.confirmCancel.removeEventListener('click', onCancel);
      el.confirm.removeEventListener('close', onClose);
      closeDialog(el.confirm);
      resolve(value);
    };
    const onOk = () => finish(true);
    const onCancel = () => finish(false);
    const onClose = () => finish(false);
    el.confirmOk.addEventListener('click', onOk);
    el.confirmCancel.addEventListener('click', onCancel);
    el.confirm.addEventListener('close', onClose);
    openDialog(el.confirm);
    // Safe default: focus Cancel for destructive prompts.
    el.confirmCancel.focus();
  });
}

async function confirmDelete(date: DateKey): Promise<void> {
  const w = state.entries[date];
  if (!w) return;
  const ok = await confirmAction({
    title: 'Delete this workout?',
    body: `${formatLong(date)}: ${describeWorkout(w)}. This can't be undone.`,
    ok: 'Delete',
  });
  if (!ok) return;
  const next = { ...state.entries };
  delete next[date];
  const res = commit(next);
  if (!res.ok) {
    toast(res.error, true);
    return;
  }
  select(date, { focus: !!cellByDate.get(date) });
  toast(`Deleted ${formatMedium(date)}.`);
}

// ---------- Export / import ----------

el.exportBtn.addEventListener('click', () => {
  const data = buildBackup(state.entries);
  const blob = new Blob([JSON.stringify(data, null, 2) + '\n'], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `gym-tracker-backup-${state.today}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast(`Exported ${plural(data.entries.length, 'workout', 'workouts')}.`);
});

el.importBtn.addEventListener('click', () => el.importFile.click());

el.importFile.addEventListener('change', async () => {
  const file = el.importFile.files?.[0];
  el.importFile.value = '';
  if (!file) return;
  let text: string;
  try {
    text = await file.text();
  } catch {
    toast("Couldn't read that file. Nothing was changed.", true);
    return;
  }
  refreshToday();
  const parsed = parseBackup(text, state.today);
  if (!parsed.ok) {
    toast(`${parsed.error} Nothing was changed.`, true);
    return;
  }
  const existing = Object.keys(state.entries).length;
  if (existing > 0 || state.storage === 'corrupt') {
    const ok = await confirmAction({
      title: 'Replace saved workouts?',
      body:
        state.storage === 'corrupt'
          ? `The unreadable saved data will be replaced with ${plural(parsed.count, 'workout', 'workouts')} from "${file.name}".`
          : `Your ${plural(existing, 'workout', 'workouts')} in this browser will be replaced with ${plural(parsed.count, 'workout', 'workouts')} from "${file.name}". Export first if you want to keep a copy.`,
      ok: 'Replace',
    });
    if (!ok) return;
  }
  const res = commit(parsed.entries, { force: true });
  if (!res.ok) {
    toast(res.error, true);
    return;
  }
  toast(`Imported ${plural(parsed.count, 'workout', 'workouts')}.`);
});

el.bannerReset.addEventListener('click', async () => {
  const ok = await confirmAction({
    title: 'Reset saved data?',
    body: "The unreadable saved workout data will be erased and you'll start with an empty tracker. Other sites' and apps' data is not touched.",
    ok: 'Reset',
  });
  if (!ok) return;
  const res = commit({}, { force: true });
  if (!res.ok) toast(res.error, true);
  else toast('Saved data reset.');
});

// ---------- Toast ----------

let toastTimer: number | undefined;
function toast(message: string, isError = false): void {
  el.toast.textContent = message;
  el.toast.classList.toggle('is-error', isError);
  el.toast.setAttribute('role', isError ? 'alert' : 'status');
  el.toast.classList.remove('is-leaving');
  el.toast.hidden = false;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    if (reducedMotion.matches) {
      el.toast.hidden = true;
      return;
    }
    el.toast.classList.add('is-leaving');
    toastTimer = window.setTimeout(() => {
      el.toast.hidden = true;
      el.toast.classList.remove('is-leaving');
    }, 220);
  }, isError ? 7000 : 3000);
}

// ---------- Day rollover, other tabs, mobile keyboard ----------

function refreshToday(): void {
  const now = todayKey();
  if (now === state.today) return;
  const followToday = state.selected === state.today;
  state.today = now;
  if (followToday) state.selected = now;
  buildGrid();
  renderAll();
}

function scheduleMidnight(): void {
  const now = new Date();
  const next = parseDateKey(addDays(todayKey(now), 1));
  next.setHours(0, 0, 5, 0);
  window.setTimeout(() => {
    refreshToday();
    scheduleMidnight();
  }, next.getTime() - now.getTime());
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') refreshToday();
});

window.addEventListener('storage', (e) => {
  if (e.key !== STORAGE_KEY && e.key !== null) return;
  loadFromStorage();
  renderAll();
});

// iOS Safari doesn't resize the layout viewport for the keyboard; lift the sheet manually.
if (window.visualViewport) {
  const vv = window.visualViewport;
  const update = () => {
    const offset = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    document.documentElement.style.setProperty('--kb-offset', `${offset}px`);
  };
  vv.addEventListener('resize', update);
  vv.addEventListener('scroll', update);
}

// Zoom is disabled. The viewport meta covers most browsers; iOS Safari ignores
// it for pinch, so block its gesture events and multi-touch moves directly.
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener(
  'touchmove',
  (e) => {
    if (e.touches.length > 1) e.preventDefault();
  },
  { passive: false },
);

// ---------- Boot ----------

loadFromStorage();
buildGrid();
renderAll();
scheduleMidnight();
