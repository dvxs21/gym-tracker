import { describe, expect, it } from 'vitest';
import { WEEKS, buildLayout, moveKey } from '../../src/heatmap';

describe('heatmap layout', () => {
  it('has 52 Monday-start columns ending with the current week (today = Sunday)', () => {
    const l = buildLayout('2026-12-06');
    expect(l.weeks).toHaveLength(WEEKS);
    for (const w of l.weeks) expect(w).toHaveLength(7);
    expect(l.lastWeekStart).toBe('2026-11-30');
    const last = l.weeks[WEEKS - 1]!;
    expect(last[0]).toBe('2026-11-30');
    expect(last[6]).toBe('2026-12-06'); // Sunday is the last row of the current column
    expect(l.start).toBe('2025-12-08');
  });

  it('starts a new column on Monday', () => {
    const l = buildLayout('2026-12-07');
    const last = l.weeks[WEEKS - 1]!;
    const prev = l.weeks[WEEKS - 2]!;
    expect(last[0]).toBe('2026-12-07');
    expect(prev[6]).toBe('2026-12-06');
    expect(l.start).toBe('2025-12-15');
  });

  it('days are contiguous across all columns', () => {
    const flat = buildLayout('2026-03-09').weeks.flat();
    expect(new Set(flat).size).toBe(364);
    expect(flat).toEqual([...flat].sort());
  });

  it('labels months without collisions', () => {
    const { monthLabels } = buildLayout('2026-12-08');
    expect(monthLabels.length).toBeGreaterThanOrEqual(11);
    for (let i = 1; i < monthLabels.length; i++) {
      expect(monthLabels[i]!.col - monthLabels[i - 1]!.col).toBeGreaterThanOrEqual(3);
    }
  });
});

describe('heatmap keyboard movement', () => {
  const start = '2025-12-22';
  const today = '2026-12-08';
  it('moves by day and week and clamps to the visible past', () => {
    expect(moveKey('ArrowUp', '2026-12-07', start, today)).toBe('2026-12-06');
    expect(moveKey('ArrowDown', '2026-12-06', start, today)).toBe('2026-12-07');
    expect(moveKey('ArrowLeft', '2026-12-08', start, today)).toBe('2026-12-01');
    expect(moveKey('ArrowRight', '2026-12-01', start, today)).toBe('2026-12-08');
    expect(moveKey('ArrowRight', '2026-12-05', start, today)).toBe(today); // no future days
    expect(moveKey('ArrowDown', today, start, today)).toBe(today);
    expect(moveKey('ArrowLeft', '2025-12-25', start, today)).toBe(start);
    expect(moveKey('Home', '2026-12-03', start, today)).toBe('2026-11-30');
    expect(moveKey('End', '2026-12-01', start, today)).toBe('2026-12-06');
    expect(moveKey('End', '2026-12-07', start, today)).toBe(today);
    expect(moveKey('Home', today, start, today, { ctrl: true })).toBe(start);
    expect(moveKey('End', start, start, today, { ctrl: true })).toBe(today);
    expect(moveKey('a', today, start, today)).toBeNull();
  });
});
