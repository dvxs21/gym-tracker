import { type DateKey, addDays, formatMonthShort, startOfWeek } from './dates';

export const WEEKS = 52;
export const COLS = 13;
export const ROWS = WEEKS / COLS; // 4

export interface HeatmapLayout {
  /** First day shown (a Monday). */
  start: DateKey;
  /** Monday of the current week. */
  lastWeekStart: DateKey;
  /** weeks[i] = the 7 dates (Mon..Sun) of week i, oldest first. */
  weeks: DateKey[][];
  /** Month labels per row of 13 weeks: col is the position within the row. */
  rowLabels: Array<Array<{ col: number; label: string }>>;
}

/** 52 Monday-start weeks ending with the week that contains `today`, wrapped into 4 rows of 13. */
export function buildLayout(today: DateKey): HeatmapLayout {
  const lastWeekStart = startOfWeek(today);
  const start = addDays(lastWeekStart, -7 * (WEEKS - 1));
  const weeks: DateKey[][] = [];
  for (let i = 0; i < WEEKS; i++) {
    const week: DateKey[] = [];
    for (let d = 0; d < 7; d++) week.push(addDays(start, i * 7 + d));
    weeks.push(week);
  }

  const rowLabels: HeatmapLayout['rowLabels'] = [];
  for (let r = 0; r < ROWS; r++) {
    const labels: Array<{ col: number; label: string }> = [];
    for (let c = 0; c < COLS; c++) {
      const week = weeks[r * COLS + c]!;
      const first = week.find((d) => d.endsWith('-01'));
      if (!first) continue;
      const prev = labels[labels.length - 1];
      if (prev && c - prev.col < 3) continue;
      labels.push({ col: c, label: formatMonthShort(first) });
    }
    // Each row names the month it starts in, unless a label is already close by.
    const firstLabel = labels[0];
    if (!firstLabel || firstLabel.col >= 3) {
      labels.unshift({ col: 0, label: formatMonthShort(weeks[r * COLS]![0]!) });
    }
    rowLabels.push(labels);
  }

  return { start, lastWeekStart, weeks, rowLabels };
}

/** Keyboard movement over the 4×13 grid of week indices (0 = oldest, 51 = this week). */
export function moveWeek(key: string, index: number, mods: { ctrl?: boolean } = {}): number | null {
  const row = Math.floor(index / COLS);
  let next: number;
  if (mods.ctrl && key === 'Home') next = 0;
  else if (mods.ctrl && key === 'End') next = WEEKS - 1;
  else {
    switch (key) {
      case 'ArrowLeft':
        next = index - 1;
        break;
      case 'ArrowRight':
        next = index + 1;
        break;
      case 'ArrowUp':
        next = index - COLS;
        break;
      case 'ArrowDown':
        next = index + COLS;
        break;
      case 'Home':
        next = row * COLS;
        break;
      case 'End':
        next = row * COLS + COLS - 1;
        break;
      default:
        return null;
    }
  }
  return Math.min(WEEKS - 1, Math.max(0, next));
}
