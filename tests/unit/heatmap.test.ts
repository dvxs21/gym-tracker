import { describe, expect, it } from 'vitest';
import { COLS, ROWS, WEEKS, buildLayout, moveWeek } from '../../src/heatmap';

describe('week heatmap layout', () => {
  it('has 52 Monday-start weeks ending with the current week (today = Sunday)', () => {
    const l = buildLayout('2026-12-06');
    expect(l.weeks).toHaveLength(WEEKS);
    for (const w of l.weeks) expect(w).toHaveLength(7);
    expect(l.lastWeekStart).toBe('2026-11-30');
    expect(l.weeks[WEEKS - 1]).toEqual([
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
      '2026-12-06',
    ]);
    expect(l.start).toBe('2025-12-08');
  });

  it('starts a new week on Monday', () => {
    const l = buildLayout('2026-12-07');
    expect(l.weeks[WEEKS - 1]![0]).toBe('2026-12-07');
    expect(l.weeks[WEEKS - 2]![6]).toBe('2026-12-06');
    expect(l.start).toBe('2025-12-15');
  });

  it('days are contiguous across all weeks', () => {
    const flat = buildLayout('2026-03-09').weeks.flat();
    expect(new Set(flat).size).toBe(364);
    expect(flat).toEqual([...flat].sort());
  });

  it('wraps into 4 rows of 13 with non-colliding month labels in each row', () => {
    expect(ROWS * COLS).toBe(WEEKS);
    const { rowLabels } = buildLayout('2026-12-08');
    expect(rowLabels).toHaveLength(ROWS);
    for (const labels of rowLabels) {
      expect(labels.length).toBeGreaterThanOrEqual(2);
      for (const l of labels) expect(l.col).toBeLessThan(COLS);
      for (let i = 1; i < labels.length; i++) expect(labels[i]!.col - labels[i - 1]!.col).toBeGreaterThanOrEqual(3);
    }
  });
});

describe('week keyboard movement', () => {
  it('moves across, between rows, and clamps to the grid', () => {
    expect(moveWeek('ArrowLeft', 51)).toBe(50);
    expect(moveWeek('ArrowRight', 51)).toBe(51);
    expect(moveWeek('ArrowRight', 12)).toBe(13); // wraps to next row
    expect(moveWeek('ArrowUp', 51)).toBe(38);
    expect(moveWeek('ArrowUp', 5)).toBe(0);
    expect(moveWeek('ArrowDown', 40)).toBe(51);
    expect(moveWeek('Home', 44)).toBe(39);
    expect(moveWeek('End', 40)).toBe(51);
    expect(moveWeek('Home', 51, { ctrl: true })).toBe(0);
    expect(moveWeek('End', 0, { ctrl: true })).toBe(51);
    expect(moveWeek('x', 3)).toBeNull();
  });
});
