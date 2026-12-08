import { describe, expect, it } from 'vitest';
import { levelFor, monthTotals, parseExercises, parseMinutes } from '../../src/model';

describe('field parsing', () => {
  it('minutes must be a positive whole number', () => {
    expect(parseMinutes('45')).toEqual({ ok: true, value: 45 });
    expect(parseMinutes(' 1 ')).toEqual({ ok: true, value: 1 });
    for (const bad of ['', '0', '-5', '1.5', '1e2', 'abc', '45 min', '1441']) {
      expect(parseMinutes(bad).ok, bad).toBe(false);
    }
  });
  it('exercises must be a nonnegative whole number; zero is valid', () => {
    expect(parseExercises('0')).toEqual({ ok: true, value: 0 });
    expect(parseExercises('12')).toEqual({ ok: true, value: 12 });
    for (const bad of ['', '-1', '2.5', 'x', '1000']) {
      expect(parseExercises(bad).ok, bad).toBe(false);
    }
  });
});

describe('levels', () => {
  it('buckets minutes into the five ranges', () => {
    expect([undefined, 0, 1, 29, 30, 59, 60, 89, 90, 300].map(levelFor)).toEqual([0, 0, 1, 1, 2, 2, 3, 3, 4, 4]);
  });
});

describe('monthly totals at a month boundary', () => {
  const entries = {
    '2026-11-29': { minutes: 40, exercises: 5 },
    '2026-11-30': { minutes: 60, exercises: 6 },
    '2026-12-01': { minutes: 25, exercises: 0 },
    '2025-12-01': { minutes: 99, exercises: 9 }, // same month, previous year
  };
  it('counts only the current month on its first day', () => {
    expect(monthTotals(entries, '2026-12-01')).toEqual({ days: 1, minutes: 25, exercises: 0 });
  });
  it('counts only the previous month on its last day', () => {
    expect(monthTotals(entries, '2026-11-30')).toEqual({ days: 2, minutes: 100, exercises: 11 });
  });
});
