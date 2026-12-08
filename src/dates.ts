// All workout dates are local calendar days stored as "YYYY-MM-DD".
// Never route these through toISOString(): that converts to UTC and can
// shift the day for anyone not on UTC.

export type DateKey = string;

const DATE_KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function toDateKey(d: Date): DateKey {
  const y = d.getFullYear();
  const m = d.getMonth() + 1;
  const day = d.getDate();
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Parses a key into a local Date at noon (noon keeps DST transitions from moving the day). */
export function parseDateKey(key: DateKey): Date {
  const m = DATE_KEY_RE.exec(key);
  if (!m) throw new Error(`Invalid date key: ${key}`);
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12);
}

/** True only for a well-formed key that names a real calendar date (rejects 2026-02-30). */
export function isValidDateKey(value: unknown): value is DateKey {
  if (typeof value !== 'string') return false;
  const m = DATE_KEY_RE.exec(value);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (y < 1900 || y > 9999 || mo < 1 || mo > 12 || d < 1) return false;
  return d <= daysInMonth(y, mo);
}

export function daysInMonth(year: number, month1: number): number {
  return new Date(year, month1, 0).getDate();
}

export function addDays(key: DateKey, n: number): DateKey {
  const d = parseDateKey(key);
  return toDateKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 12));
}

/** Monday = 0 ... Sunday = 6 */
export function mondayIndex(key: DateKey): number {
  return (parseDateKey(key).getDay() + 6) % 7;
}

export function startOfWeek(key: DateKey): DateKey {
  return addDays(key, -mondayIndex(key));
}

/** "YYYY-MM" for grouping by month. */
export function monthKey(key: DateKey): string {
  return key.slice(0, 7);
}

export function todayKey(now: Date = new Date()): DateKey {
  return toDateKey(now);
}

const longFmt = new Intl.DateTimeFormat(undefined, {
  weekday: 'long',
  month: 'long',
  day: 'numeric',
  year: 'numeric',
});
const mediumFmt = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
});
const rangeShortFmt = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const weekdayNarrowFmt = new Intl.DateTimeFormat(undefined, { weekday: 'narrow' });
const rangeFmt = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
const monthShortFmt = new Intl.DateTimeFormat(undefined, { month: 'short' });
const monthLongFmt = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' });

export const formatLong = (key: DateKey): string => longFmt.format(parseDateKey(key));
export const formatMedium = (key: DateKey): string => mediumFmt.format(parseDateKey(key));
export const formatMonthShort = (key: DateKey): string => monthShortFmt.format(parseDateKey(key));
export const formatMonthLong = (key: DateKey): string => monthLongFmt.format(parseDateKey(key));

/** "Dec 7 – 13, 2026" (locale-aware). */
export const formatRange = (from: DateKey, to: DateKey): string =>
  rangeFmt.formatRange(parseDateKey(from), parseDateKey(to));

/** "Dec 7 – 13" (no year). */
export const formatRangeShort = (from: DateKey, to: DateKey): string =>
  rangeShortFmt.formatRange(parseDateKey(from), parseDateKey(to));

/** "M", "T", "W"… */
export const formatWeekdayNarrow = (key: DateKey): string => weekdayNarrowFmt.format(parseDateKey(key));
