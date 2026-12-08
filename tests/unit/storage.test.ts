import { describe, expect, it } from 'vitest';
import { STORAGE_KEY, buildBackup, loadEntries, parseBackup, saveEntries } from '../../src/storage';

class MemoryStorage implements Storage {
  map = new Map<string, string>();
  failWrites = false;
  get length() {
    return this.map.size;
  }
  clear() {
    throw new Error('clear() must never be called');
  }
  getItem(k: string) {
    return this.map.has(k) ? this.map.get(k)! : null;
  }
  key(i: number) {
    return [...this.map.keys()][i] ?? null;
  }
  removeItem(k: string) {
    this.map.delete(k);
  }
  setItem(k: string, v: string) {
    if (this.failWrites) throw new DOMException('full', 'QuotaExceededError');
    this.map.set(k, v);
  }
}

describe('local storage', () => {
  it('uses an app-specific versioned key and leaves other keys alone', () => {
    const s = new MemoryStorage();
    s.setItem('other-app', 'keep me');
    expect(saveEntries({ '2026-12-08': { minutes: 45, exercises: 6 } }, s)).toEqual({ ok: true });
    expect(STORAGE_KEY).toMatch(/^gym-tracker:.*v1$/);
    expect(s.getItem('other-app')).toBe('keep me');
    expect([...s.map.keys()].sort()).toEqual([STORAGE_KEY, 'other-app'].sort());
    expect(loadEntries(s)).toEqual({ status: 'ok', entries: { '2026-12-08': { minutes: 45, exercises: 6 } } });
  });

  it('reports a failed save instead of pretending it worked', () => {
    const s = new MemoryStorage();
    s.failWrites = true;
    const r = saveEntries({ '2026-12-08': { minutes: 45, exercises: 6 } }, s);
    expect(r.ok).toBe(false);
    expect(s.getItem(STORAGE_KEY)).toBeNull();
  });

  it('flags corrupt data rather than silently discarding it', () => {
    const s = new MemoryStorage();
    s.setItem(STORAGE_KEY, '{not json');
    expect(loadEntries(s).status).toBe('corrupt');
    s.setItem(STORAGE_KEY, JSON.stringify({ version: 1, entries: { '2026-12-08': { minutes: 0, exercises: 1 } } }));
    expect(loadEntries(s).status).toBe('corrupt');
    expect(s.getItem(STORAGE_KEY)).toContain('minutes'); // untouched
  });

  it('treats a missing key as an empty tracker', () => {
    expect(loadEntries(new MemoryStorage())).toEqual({ status: 'ok', entries: {} });
  });
});

describe('backup import/export', () => {
  const today = '2026-12-08';
  const entries = {
    '2026-12-08': { minutes: 45, exercises: 6 },
    '2026-11-30': { minutes: 95, exercises: 0 },
  };

  it('round-trips', () => {
    const text = JSON.stringify(buildBackup(entries));
    expect(parseBackup(text, today)).toEqual({ ok: true, entries, count: 2 });
  });

  const wrap = (list: unknown) => JSON.stringify({ app: 'gym-tracker', version: 1, exportedAt: '', entries: list });
  const bad: Array<[string, string]> = [
    ['invalid JSON', '{"app":'],
    ['not an object', '[]'],
    ['other app', JSON.stringify({ app: 'something-else', version: 1, entries: [] })],
    ['future version', JSON.stringify({ app: 'gym-tracker', version: 2, entries: [] })],
    ['entries not array', JSON.stringify({ app: 'gym-tracker', version: 1, entries: {} })],
    ['impossible date', wrap([{ date: '2026-02-30', minutes: 30, exercises: 1 }])],
    ['ISO timestamp', wrap([{ date: '2026-12-08T00:00:00Z', minutes: 30, exercises: 1 }])],
    ['zero minutes', wrap([{ date: '2026-12-01', minutes: 0, exercises: 1 }])],
    ['fractional minutes', wrap([{ date: '2026-12-01', minutes: 30.5, exercises: 1 }])],
    ['string minutes', wrap([{ date: '2026-12-01', minutes: '30', exercises: 1 }])],
    ['negative exercises', wrap([{ date: '2026-12-01', minutes: 30, exercises: -1 }])],
    ['future date', wrap([{ date: '2026-12-09', minutes: 30, exercises: 1 }])],
    [
      'duplicate date',
      wrap([
        { date: '2026-12-01', minutes: 30, exercises: 1 },
        { date: '2026-12-01', minutes: 40, exercises: 2 },
      ]),
    ],
  ];
  it.each(bad)('rejects the whole file: %s', (_name, text) => {
    const r = parseBackup(text, today);
    expect(r.ok).toBe(false);
  });

  it('rejects a file where only one entry out of many is bad', () => {
    const list = [
      { date: '2026-12-01', minutes: 30, exercises: 1 },
      { date: '2026-12-02', minutes: 30, exercises: 1 },
      { date: '2026-12-03', minutes: -4, exercises: 1 },
    ];
    expect(parseBackup(wrap(list), today).ok).toBe(false);
  });
});
