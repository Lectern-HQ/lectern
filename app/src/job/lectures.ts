/** The user's lectures as the home page lists them: by month once there are many. Plain functions. */

import type { HistoryRow } from "../api/tauri";
import { formatDay, formatDayOfYear, formatMonth } from "./units";

/** From this many lectures on, the list is cut into months and says how many there are. */
export const LONG_LIST = 13;

/** The id of the element with the title of lecture `id` in the list. */
export const lineId = (id: number) => `lecture-${id}`;

/** The lectures of one month, newest first. */
export interface MonthOfLectures {
  /** The month, for example `December 2026`. */
  month: string;
  /** Its lectures. */
  rows: HistoryRow[];
}

/** `rows`, newest first as Rust sends them, cut where the month changes. */
export function byMonth(rows: readonly HistoryRow[]): MonthOfLectures[] {
  return rows.reduce<MonthOfLectures[]>((months, row) => {
    const month = formatMonth(row.date);
    const last = months[months.length - 1];
    if (last?.month !== month) return [...months, { month, rows: [row] }];
    return [...months.slice(0, -1), { month, rows: [...last.rows, row] }];
  }, []);
}

/** How a day is written where the year is plain: `15 Dec`, and `Today` for `today`. */
export function sameYear(today: string): (day: string) => string {
  return (day) => (day === today ? "Today" : formatDayOfYear(day));
}

/** How the days of a list without months are written: as {@link sameYear} does, but `15 Dec 2025`
 *  on every other row once one is not from the year of `today`, so no day is mistaken. */
export function dayFormat(rows: readonly HistoryRow[], today: string): (day: string) => string {
  const year = today.slice(0, 5);
  if (rows.every((row) => row.date.startsWith(year))) return sameYear(today);
  return (day) => (day === today ? "Today" : formatDay(day));
}
