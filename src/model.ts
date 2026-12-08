import { type DateKey, isValidDateKey, monthKey } from './dates';

export interface Workout {
  minutes: number;
  exercises: number;
}

/** One entry per local calendar day. */
export type Entries = Record<DateKey, Workout>;

export const MAX_MINUTES = 1440;
export const MAX_EXERCISES = 999;

export type FieldResult = { ok: true; value: number } | { ok: false; error: string };

const WHOLE_NUMBER_RE = /^\d+$/;

export function parseMinutes(raw: string): FieldResult {
  const s = raw.trim();
  if (s === '') return { ok: false, error: 'Enter the minutes you trained.' };
  if (!WHOLE_NUMBER_RE.test(s)) return { ok: false, error: 'Use a whole number, like 45.' };
  const n = Number(s);
  if (n < 1) return { ok: false, error: 'Minutes must be at least 1.' };
  if (n > MAX_MINUTES) return { ok: false, error: `Minutes can't exceed ${MAX_MINUTES} (24 hours).` };
  return { ok: true, value: n };
}

export function parseExercises(raw: string): FieldResult {
  const s = raw.trim();
  if (s === '') return { ok: false, error: 'Enter how many exercises. Use 0 for cardio-only.' };
  if (!WHOLE_NUMBER_RE.test(s)) return { ok: false, error: 'Use a whole number, like 6.' };
  const n = Number(s);
  if (n > MAX_EXERCISES) return { ok: false, error: `Exercises can't exceed ${MAX_EXERCISES}.` };
  return { ok: true, value: n };
}

export function isValidWorkout(v: unknown): v is Workout {
  if (typeof v !== 'object' || v === null) return false;
  const w = v as Record<string, unknown>;
  return (
    Number.isInteger(w.minutes) &&
    (w.minutes as number) >= 1 &&
    (w.minutes as number) <= MAX_MINUTES &&
    Number.isInteger(w.exercises) &&
    (w.exercises as number) >= 0 &&
    (w.exercises as number) <= MAX_EXERCISES
  );
}

export interface MonthTotals {
  days: number;
  minutes: number;
  exercises: number;
}

export function monthTotals(entries: Entries, today: DateKey): MonthTotals {
  const month = monthKey(today);
  const totals: MonthTotals = { days: 0, minutes: 0, exercises: 0 };
  for (const [date, w] of Object.entries(entries)) {
    if (!isValidDateKey(date) || monthKey(date) !== month) continue;
    totals.days += 1;
    totals.minutes += w.minutes;
    totals.exercises += w.exercises;
  }
  return totals;
}

/** 0 = nothing logged, 1 = 1–30, 2 = 31–60, 3 = 61–90, 4 = 91+ minutes. */
export function levelFor(minutes: number | undefined): 0 | 1 | 2 | 3 | 4 {
  if (!minutes || minutes < 1) return 0;
  if (minutes <= 30) return 1;
  if (minutes <= 60) return 2;
  if (minutes <= 90) return 3;
  return 4;
}
