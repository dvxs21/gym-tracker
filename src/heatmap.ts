import { type DateKey, addDays, formatMonthShort, startOfWeek } from './dates';

export const WEEKS = 52;

export interface HeatmapLayout {
  /** First day shown (a Monday). */
  start: DateKey;
  /** Monday of the current week. */
  lastWeekStart: DateKey;
  /** weeks[col][row] where row 0 = Monday. */
  weeks: DateKey[][];
  monthLabels: Array<{ col: number; label: string }>;
}

/** 52 Monday-start week columns, ending with the week that contains `today`. */
export function buildLayout(today: DateKey): HeatmapLayout {
  const lastWeekStart = startOfWeek(today);
  const start = addDays(lastWeekStart, -7 * (WEEKS - 1));
  const weeks: DateKey[][] = [];
  for (let c = 0; c < WEEKS; c++) {
    const col: DateKey[] = [];
    for (let r = 0; r < 7; r++) col.push(addDays(start, c * 7 + r));
    weeks.push(col);
  }

  // Label the column containing the 1st of each month. Skip a label that
  // would collide with the previous one (needs ~3 columns of room).
  const monthLabels: Array<{ col: number; label: string }> = [];
  weeks.forEach((col, c) => {
    const first = col.find((d) => d.endsWith('-01'));
    if (!first) return;
    const prev = monthLabels[monthLabels.length - 1];
    if (prev && c - prev.col < 3) return;
    monthLabels.push({ col: c, label: formatMonthShort(first) });
  });
  // If the first label lands far from column 0, label column 0 with its month
  // so the leftmost weeks aren't anonymous.
  const firstLabel = monthLabels[0];
  if (!firstLabel || firstLabel.col >= 3) {
    monthLabels.unshift({ col: 0, label: formatMonthShort(start) });
  }

  return { start, lastWeekStart, weeks, monthLabels };
}

/** Keyboard movement inside the grid. Returns the target date, clamped to [start, today]. */
export function moveKey(
  key: string,
  current: DateKey,
  start: DateKey,
  today: DateKey,
  mods: { shift?: boolean; ctrl?: boolean } = {},
): DateKey | null {
  const shift = !!mods.shift;
  let next: DateKey | null = null;
  if (mods.ctrl && key === 'Home') return start;
  if (mods.ctrl && key === 'End') return today;
  switch (key) {
    case 'ArrowUp':
      next = addDays(current, -1);
      break;
    case 'ArrowDown':
      next = addDays(current, 1);
      break;
    case 'ArrowLeft':
      next = addDays(current, -7);
      break;
    case 'ArrowRight':
      next = addDays(current, 7);
      break;
    case 'PageUp':
      next = addDays(current, shift ? -364 : -28);
      break;
    case 'PageDown':
      next = addDays(current, shift ? 364 : 28);
      break;
    case 'Home':
      next = startOfWeek(current);
      break;
    case 'End':
      next = addDays(startOfWeek(current), 6);
      break;
    default:
      return null;
  }
  if (next < start) next = start;
  if (next > today) next = today;
  return next;
}
