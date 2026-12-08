import { type DateKey, isValidDateKey } from './dates';
import { type Entries, type Workout, isValidWorkout } from './model';

/** App-specific, versioned key. This app only ever touches this key. */
export const STORAGE_KEY = 'gym-tracker:workouts:v1';
export const SCHEMA_VERSION = 1;
export const BACKUP_APP_ID = 'gym-tracker';

interface StoredShape {
  version: typeof SCHEMA_VERSION;
  entries: Entries;
}

export type LoadResult =
  | { status: 'ok'; entries: Entries }
  | { status: 'unavailable'; error: string }
  | { status: 'corrupt'; error: string };

export type SaveResult = { ok: true } | { ok: false; error: string };

function getStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadEntries(storage: Storage | null = getStorage()): LoadResult {
  if (!storage) return { status: 'unavailable', error: 'Browser storage is unavailable, so workouts cannot be saved.' };
  let raw: string | null;
  try {
    raw = storage.getItem(STORAGE_KEY);
  } catch {
    return { status: 'unavailable', error: 'Browser storage is unavailable, so workouts cannot be saved.' };
  }
  if (raw === null) return { status: 'ok', entries: {} };

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { status: 'corrupt', error: 'Saved workouts could not be read (invalid JSON).' };
  }
  if (typeof parsed !== 'object' || parsed === null || (parsed as StoredShape).version !== SCHEMA_VERSION) {
    return { status: 'corrupt', error: 'Saved workouts are in an unrecognized format.' };
  }
  const entries = (parsed as StoredShape).entries;
  if (typeof entries !== 'object' || entries === null || Array.isArray(entries)) {
    return { status: 'corrupt', error: 'Saved workouts are in an unrecognized format.' };
  }
  const clean: Entries = {};
  for (const [date, w] of Object.entries(entries)) {
    if (!isValidDateKey(date) || !isValidWorkout(w)) {
      return { status: 'corrupt', error: `Saved workouts contain an invalid entry (${date}).` };
    }
    clean[date] = { minutes: w.minutes, exercises: w.exercises };
  }
  return { status: 'ok', entries: clean };
}

export function saveEntries(entries: Entries, storage: Storage | null = getStorage()): SaveResult {
  if (!storage) return { ok: false, error: 'Browser storage is unavailable. Nothing was saved.' };
  const payload: StoredShape = { version: SCHEMA_VERSION, entries: sortEntries(entries) };
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(payload));
    return { ok: true };
  } catch (e) {
    const quota = e instanceof DOMException && (e.name === 'QuotaExceededError' || e.code === 22);
    return {
      ok: false,
      error: quota
        ? 'Browser storage is full. Nothing was saved.'
        : 'Your browser blocked saving. Nothing was saved.',
    };
  }
}

function sortEntries(entries: Entries): Entries {
  const out: Entries = {};
  for (const k of Object.keys(entries).sort()) out[k] = entries[k] as Workout;
  return out;
}

// ---------- Backup export / import ----------

export interface BackupFile {
  app: typeof BACKUP_APP_ID;
  version: typeof SCHEMA_VERSION;
  exportedAt: string;
  entries: Array<{ date: DateKey; minutes: number; exercises: number }>;
}

export function buildBackup(entries: Entries, now: Date = new Date()): BackupFile {
  return {
    app: BACKUP_APP_ID,
    version: SCHEMA_VERSION,
    exportedAt: now.toISOString(),
    entries: Object.keys(entries)
      .sort()
      .map((date) => ({ date, minutes: entries[date]!.minutes, exercises: entries[date]!.exercises })),
  };
}

export type ImportResult = { ok: true; entries: Entries; count: number } | { ok: false; error: string };

const MAX_REPORTED_ERRORS = 3;

/**
 * Validates an entire backup before anything is applied. Any problem rejects
 * the whole file; callers must leave current data untouched on failure.
 */
export function parseBackup(text: string, today: DateKey): ImportResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: "This file isn't valid JSON." };
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    return { ok: false, error: "This file isn't a Gym Tracker backup." };
  }
  const d = data as Record<string, unknown>;
  if (d.app !== BACKUP_APP_ID) return { ok: false, error: "This file isn't a Gym Tracker backup." };
  if (d.version !== SCHEMA_VERSION) {
    return { ok: false, error: `Unsupported backup version (${String(d.version)}). Expected ${SCHEMA_VERSION}.` };
  }
  if (!Array.isArray(d.entries)) return { ok: false, error: 'Backup is missing its list of entries.' };

  const problems: string[] = [];
  const entries: Entries = {};
  d.entries.forEach((item: unknown, i: number) => {
    const where = `Entry ${i + 1}`;
    if (typeof item !== 'object' || item === null) {
      problems.push(`${where} is not an object.`);
      return;
    }
    const e = item as Record<string, unknown>;
    if (!isValidDateKey(e.date)) {
      problems.push(`${where} has an invalid date (${JSON.stringify(e.date)}).`);
      return;
    }
    if (e.date > today) {
      problems.push(`${where} is in the future (${e.date}).`);
      return;
    }
    if (!isValidWorkout(e)) {
      problems.push(`${where} (${e.date}) needs whole-number minutes ≥ 1 and exercises ≥ 0.`);
      return;
    }
    if (entries[e.date]) {
      problems.push(`${where} duplicates ${e.date}.`);
      return;
    }
    entries[e.date] = { minutes: e.minutes as number, exercises: e.exercises as number };
  });

  if (problems.length) {
    const shown = problems.slice(0, MAX_REPORTED_ERRORS).join(' ');
    const more = problems.length > MAX_REPORTED_ERRORS ? ` (+${problems.length - MAX_REPORTED_ERRORS} more)` : '';
    return { ok: false, error: `Import cancelled. ${shown}${more}` };
  }
  return { ok: true, entries, count: Object.keys(entries).length };
}
