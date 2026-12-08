import './styles.css';
import {
  type DateKey,
  addDays,
  formatLong,
  formatMedium,
  formatMonthLong,
  formatRange,
  isValidDateKey,
  parseDateKey,
  startOfWeek,
  todayKey,
} from './dates';
import { COLS, buildLayout, moveWeek, type HeatmapLayout } from './heatmap';
import {
  type Entries,
  type Totals,
  type Workout,
  monthTotals,
  parseExercises,
  parseMinutes,
  totalsFor,
  weekLevelFor,
} from './model';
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
  logDelete: $<HTMLButtonElement>('log-delete'),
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
  /** Monday of the selected week. */
  selectedWeek: startOfWeek(todayKey()),
  layout: null as HeatmapLayout | null,
  /** Day row to refocus once the log sheet closes. */
  returnFocusDate: null as DateKey | null,
  /** Date whose stored values are currently loaded into the form, if any. */
  formLoadedFrom: null as DateKey | null,
};

/** Week squares keyed by the week's Monday. */
const cellByWeek = new Map<DateKey, HTMLButtonElement>();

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
  const cell = cellByWeek.get(startOfWeek(date));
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
  cellByWeek.clear();
  const frag = document.createDocumentFragment();

  layout.rowLabels.forEach((labels, r) => {
    const row = document.createElement('div');
    row.className = 'hm-row';
    for (const m of labels) {
      const label = document.createElement('span');
      label.className = 'hm-month';
      label.setAttribute('aria-hidden', 'true');
      label.style.gridColumn = `${m.col + 1} / span 3`;
      label.textContent = m.label;
      row.appendChild(label);
    }
    for (let c = 0; c < COLS; c++) {
      const i = r * COLS + c;
      const monday = layout.weeks[i]![0]!;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cell';
      btn.dataset.week = monday;
      btn.dataset.index = String(i);
      btn.tabIndex = -1;
      btn.style.gridColumn = String(c + 1);
      if (monday === layout.lastWeekStart) {
        btn.classList.add('is-today');
        btn.setAttribute('aria-current', 'date');
      }
      cellByWeek.set(monday, btn);
      row.appendChild(btn);
    }
    frag.appendChild(row);
  });

  el.hmGrid.replaceChildren(frag);
  renderCells();
}

function weekDates(monday: DateKey): DateKey[] {
  return Array.from({ length: 7 }, (_, d) => addDays(monday, d));
}

function describeTotals(t: Totals): string {
  if (!t.days) return 'no workouts';
  return `${plural(t.minutes, 'minute', 'minutes')}, ${plural(t.days, 'gym day', 'gym days')}, ${plural(t.exercises, 'exercise', 'exercises')}`;
}

function renderCells(): void {
  const layout = state.layout;
  if (!layout) return;
  let yearDays = 0;
  for (const week of layout.weeks) {
    const monday = week[0]!;
    const btn = cellByWeek.get(monday);
    if (!btn) continue;
    const t = totalsFor(state.entries, week);
    yearDays += t.days;
    btn.classList.remove('l0', 'l1', 'l2', 'l3', 'l4');
    btn.classList.add(`l${weekLevelFor(t.minutes)}`);
    const selected = monday === state.selectedWeek;
    btn.classList.toggle('is-selected', selected);
    btn.tabIndex = selected ? 0 : -1;
    const thisWeek = monday === layout.lastWeekStart ? ', this week' : '';
    btn.setAttribute('aria-label', `Week of ${formatRange(monday, week[6]!)}${thisWeek}: ${describeTotals(t)}`);
  }
  el.yearDays.textContent = plural(yearDays, 'gym day', 'gym days');
}

function renderDetail(): void {
  const monday = state.selectedWeek;
  const dates = weekDates(monday);
  const t = totalsFor(state.entries, dates);
  const isThisWeek = monday === startOfWeek(state.today);
  const hasAny = Object.keys(state.entries).length > 0;
  const focusedDate =
    el.detail.contains(document.activeElement) && document.activeElement instanceof HTMLElement
      ? document.activeElement.dataset.date
      : undefined;

  const wrap = document.createElement('div');
  wrap.className = 'detail-inner';

  const head = document.createElement('div');
  head.className = 'detail-head';
  const title = document.createElement('p');
  title.className = 'detail-date';
  title.textContent = formatRange(monday, dates[6]!);
  head.appendChild(title);
  if (isThisWeek) {
    const chip = document.createElement('span');
    chip.className = 'chip';
    chip.textContent = 'This week';
    head.appendChild(chip);
  }
  wrap.appendChild(head);

  const figures = document.createElement('p');
  figures.className = 'detail-figures';
  figures.append(
    figure(numberFmt.format(t.minutes), 'min'),
    figure(numberFmt.format(t.days), t.days === 1 ? 'gym day' : 'gym days'),
    figure(numberFmt.format(t.exercises), t.exercises === 1 ? 'exercise' : 'exercises'),
  );
  wrap.appendChild(figures);

  if (!hasAny) {
    const msg = document.createElement('p');
    msg.className = 'detail-empty';
    msg.textContent =
      "No workouts yet. Each square is a week, and it gets brighter as that week's minutes add up. Rest days stay empty, so there's no need to log them.";
    wrap.appendChild(msg);
  }

  const list = document.createElement('ul');
  list.className = 'day-list';
  list.setAttribute('aria-label', 'Days in this week');
  for (const date of dates) {
    const li = document.createElement('li');
    const w = state.entries[date];
    const future = date > state.today;
    const row = document.createElement(future ? 'div' : 'button');
    row.className = 'day-row';
    if (row instanceof HTMLButtonElement) {
      row.type = 'button';
      row.dataset.date = date;
      row.addEventListener('click', () => {
        state.returnFocusDate = date;
        openLog(date);
      });
      row.setAttribute(
        'aria-label',
        `${formatLong(date)}${date === state.today ? ', today' : ''}: ${w ? describeWorkout(w) + '. Edit' : 'no workout. Log'}`,
      );
    } else {
      row.classList.add('is-future');
    }
    if (w) row.classList.add('is-logged');

    const day = document.createElement('span');
    day.className = 'day-name';
    day.textContent = formatMedium(date);
    if (date === state.today) {
      const today = document.createElement('span');
      today.className = 'chip chip-sm';
      today.textContent = 'Today';
      day.append(' ', today);
    }

    const value = document.createElement('span');
    value.className = 'day-value';
    if (w) {
      value.append(figure(numberFmt.format(w.minutes), 'min'), figure(numberFmt.format(w.exercises), 'ex'));
    } else {
      value.textContent = future ? 'Upcoming' : '—';
    }

    const action = document.createElement('span');
    action.className = 'day-action';
    action.setAttribute('aria-hidden', 'true');
    action.textContent = future ? '' : w ? 'Edit' : 'Log';

    row.append(day, value, action);
    li.appendChild(row);
    list.appendChild(li);
  }
  wrap.appendChild(list);
  el.detail.replaceChildren(wrap);

  if (focusedDate) {
    el.detail.querySelector<HTMLElement>(`[data-date="${focusedDate}"]`)?.focus({ preventScroll: true });
  }
}

function figure(value: string, unit: string): HTMLSpanElement {
  const span = document.createElement('span');
  const b = document.createElement('b');
  b.textContent = value;
  span.append(b, ` ${unit}`);
  return span;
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

function selectWeek(monday: DateKey, { focus = false } = {}): void {
  state.selectedWeek = monday;
  renderCells();
  renderDetail();
  if (focus) cellByWeek.get(monday)?.focus();
}

/** Selects the week containing `date`, if that week is on the heatmap. */
function selectWeekOf(date: DateKey): void {
  const monday = startOfWeek(date);
  if (cellByWeek.has(monday)) selectWeek(monday);
}

el.hmGrid.addEventListener('click', (e) => {
  const cell = (e.target as HTMLElement).closest<HTMLButtonElement>('button.cell');
  if (!cell?.dataset.week) return;
  selectWeek(cell.dataset.week, { focus: true });
});

el.hmGrid.addEventListener('focusin', (e) => {
  const cell = (e.target as HTMLElement).closest<HTMLButtonElement>('button.cell');
  if (cell?.dataset.week && cell.dataset.week !== state.selectedWeek) selectWeek(cell.dataset.week);
});

el.hmGrid.addEventListener('keydown', (e) => {
  const layout = state.layout;
  if (!layout) return;
  const cell = (e.target as HTMLElement).closest<HTMLButtonElement>('button.cell');
  if (!cell?.dataset.index) return;
  if (e.key === 'Enter') {
    // Jump into this week's days.
    e.preventDefault();
    el.detail.querySelector<HTMLElement>('button.day-row')?.focus();
    return;
  }
  const next = moveWeek(e.key, Number(cell.dataset.index), { ctrl: e.ctrlKey || e.metaKey });
  if (next === null) return;
  e.preventDefault();
  selectWeek(layout.weeks[next]![0]!, { focus: true });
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
    el.logDelete.hidden = false;
  } else {
    if (state.formLoadedFrom) {
      // Values came from another day's entry; don't carry them over.
      el.fMinutes.value = '';
      el.fExercises.value = '';
      state.formLoadedFrom = null;
    }
    el.logTitle.textContent = 'Log workout';
    el.logNotice.hidden = true;
    el.logDelete.hidden = true;
  }
}

el.fDate.addEventListener('change', () => {
  clearFieldError(el.fDate, el.eDate);
  syncFormToDate();
});
el.fMinutes.addEventListener('input', () => clearFieldError(el.fMinutes, el.eMinutes));
el.fExercises.addEventListener('input', () => clearFieldError(el.fExercises, el.eExercises));
el.logClose.addEventListener('click', () => closeDialog(el.dialog));
el.logDelete.addEventListener('click', () => {
  if (state.formLoadedFrom) void confirmDelete(state.formLoadedFrom);
});
// Put focus back on the day row the sheet was opened from (the list re-renders on save).
el.dialog.addEventListener('close', () => {
  const date = state.returnFocusDate;
  state.returnFocusDate = null;
  if (date) el.detail.querySelector<HTMLElement>(`[data-date="${date}"]`)?.focus({ preventScroll: true });
});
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
  selectWeekOf(date);
  popCell(date);
  toast(`${wasLogged ? 'Updated' : 'Saved'} ${formatMedium(date)}.`);
});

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
  closeDialog(el.dialog);
  selectWeekOf(date);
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
  const followToday = state.selectedWeek === startOfWeek(state.today);
  state.today = now;
  if (followToday) state.selectedWeek = startOfWeek(now);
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
