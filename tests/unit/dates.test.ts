import { describe, expect, it } from 'vitest';
import { addDays, isValidDateKey, mondayIndex, parseDateKey, startOfWeek, toDateKey } from '../../src/dates';

describe('local date keys', () => {
  it('uses the local calendar day, not UTC', () => {
    // 23:30 local on Dec 8 is already Dec 9 in UTC for any zone west of UTC,
    // and 00:30 local is still Dec 7 in UTC for zones east of UTC.
    expect(toDateKey(new Date(2026, 11, 8, 23, 30))).toBe('2026-12-08');
    expect(toDateKey(new Date(2026, 11, 8, 0, 30))).toBe('2026-12-08');
  });

  it('round-trips through parse', () => {
    for (const k of ['2026-01-01', '2026-03-08', '2026-11-01', '2028-02-29', '2026-12-31']) {
      expect(toDateKey(parseDateKey(k))).toBe(k);
    }
  });

  it('adds days across month, year and DST boundaries', () => {
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01');
    expect(addDays('2026-12-01', -1)).toBe('2026-11-30');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-07', 1)).toBe('2026-03-08'); // US DST start
    expect(addDays('2026-03-08', 1)).toBe('2026-03-09');
    expect(addDays('2026-10-31', 1)).toBe('2026-11-01'); // US DST end
    expect(addDays('2026-11-01', 1)).toBe('2026-11-02');
    expect(addDays('2026-03-28', 2)).toBe('2026-03-30'); // EU DST start
    let k = '2026-01-01';
    for (let i = 0; i < 365; i++) k = addDays(k, 1);
    expect(k).toBe('2027-01-01');
  });

  it('weeks start on Monday (Sunday-to-Monday boundary)', () => {
    expect(mondayIndex('2026-12-06')).toBe(6); // Sunday
    expect(mondayIndex('2026-12-07')).toBe(0); // Monday
    expect(startOfWeek('2026-12-06')).toBe('2026-11-30');
    expect(startOfWeek('2026-12-07')).toBe('2026-12-07');
    expect(startOfWeek('2026-12-08')).toBe('2026-12-07');
  });

  it('validates real calendar dates only', () => {
    expect(isValidDateKey('2026-12-08')).toBe(true);
    expect(isValidDateKey('2028-02-29')).toBe(true);
    expect(isValidDateKey('2026-02-29')).toBe(false);
    expect(isValidDateKey('2026-02-30')).toBe(false);
    expect(isValidDateKey('2026-13-01')).toBe(false);
    expect(isValidDateKey('2026-1-1')).toBe(false);
    expect(isValidDateKey('2026-12-08T00:00:00Z')).toBe(false);
    expect(isValidDateKey(20261208)).toBe(false);
  });
});
