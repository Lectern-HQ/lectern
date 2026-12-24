/** Sizes, folders, lengths, days and shares in the user's words. */

/** A size in kB, MB or GB. */
export function formatBytes(bytes: number): string {
  if (bytes >= 1e10) return `${Math.round(bytes / 1e9)} GB`;
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  if (bytes >= 1e6) return `${Math.round(bytes / 1e6)} MB`;
  return `${Math.round(bytes / 1e3)} kB`;
}

/** `~/Documents/Lectern` as `Documents/Lectern`. */
export function shownFolder(folder: string): string {
  return folder.replace(/^~[\\/]/, "");
}

/** How far a download is: `212 MB of 466 MB`, or `212 MB` while its size is unknown. */
export function downloaded(done: number, total: number | null): string {
  return total ? `${formatBytes(done)} of ${formatBytes(total)}` : formatBytes(done);
}

/** A length of time as the design writes it: `38 s` under a minute, then `52 min`, `1h 45min`
 *  or `2h 02min`. */
export function formatDuration(seconds: number): string {
  const whole = Math.round(seconds);
  if (whole < 60) return `${whole} s`;
  const minutes = Math.round(seconds / 60);
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours}h ${String(minutes % 60).padStart(2, "0")}min` : `${minutes} min`;
}

/** The months in full; a short day writes their first three letters. */
const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** The year, month's name and day of `2026-10-13`. */
function partsOf(day: string): { year: number; month: string; date: number } {
  const [year, month, date] = day.split("-").map(Number);
  return { year, month: MONTHS[month - 1] ?? "", date };
}

/** `2026-10-13` as `13 Oct 2026`, or as `13 October 2026` with `fullMonth`, as the design
 *  writes a plan's dates. */
export function formatDay(day: string, fullMonth = false): string {
  const { year, month, date } = partsOf(day);
  return `${date} ${fullMonth ? month : month.slice(0, 3)} ${year}`;
}

/** `2026-10-13` as `13 Oct`, where the year is plain from the rest of the list. */
export function formatDayOfYear(day: string): string {
  const { month, date } = partsOf(day);
  return `${date} ${month.slice(0, 3)}`;
}

/** This computer's day, as Rust writes a transcript's: `2026-10-13`. */
export function today(now = new Date()): string {
  const [month, date] = [now.getMonth() + 1, now.getDate()].map((part) => String(part).padStart(2, "0"));
  return `${now.getFullYear()}-${month}-${date}`;
}

/** `2026-10-13` as `October 2026`. */
export function formatMonth(day: string): string {
  const { year, month } = partsOf(day);
  return `${month} ${year}`;
}

/** The minutes left, as the design writes them after a share or a size: `about 2 min left`. */
export function timeLeft(minutes: number): string {
  return `about ${minutes} min left`;
}

/** `share` (0 to 1) as a whole percentage, never under 0 or over 100. */
export function percentOf(share: number): number {
  return Math.round(Math.min(Math.max(share, 0), 1) * 100);
}
