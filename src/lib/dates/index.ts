/**
 * Date helpers for Asia/Kolkata (doc 03 `lib/dates`). India has no daylight saving, so IST is a
 * fixed UTC+05:30 offset. Instants are ISO-8601 strings with an offset or "Z"; calendar dates are
 * "YYYY-MM-DD" strings. All arithmetic uses UTC getters, so results never depend on the machine's
 * time zone or ICU data.
 */
export const IST_OFFSET_MINUTES = 330;
export const DAY_MS = 86_400_000;

const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH = /^(\d{4})-(\d{2})$/;
const MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

export function isInstant(value: string): boolean {
  return INSTANT.test(value) && !Number.isNaN(Date.parse(value));
}

export function isDate(value: string): boolean {
  const m = DATE.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
}

export function isMonth(value: string): boolean {
  const m = MONTH.exec(value);
  return !!m && Number(m[2]) >= 1 && Number(m[2]) <= 12;
}

/** Milliseconds since the epoch for an ISO instant. Throws on anything that is not an instant. */
export function parseInstant(iso: string): number {
  if (!isInstant(iso)) throw new Error(`Not an ISO instant: ${iso}`);
  return Date.parse(iso);
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function dateFromUtc(d: Date): string {
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

function utcMs(date: string): number {
  if (!isDate(date)) throw new Error(`Not a calendar date: ${date}`);
  const m = DATE.exec(date)!;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

/** The IST calendar date on which an instant falls. */
export function istDate(iso: string): string {
  return dateFromUtc(new Date(parseInstant(iso) + IST_OFFSET_MINUTES * 60_000));
}

export function addDays(date: string, days: number): string {
  return dateFromUtc(new Date(utcMs(date) + days * DAY_MS));
}

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  return Math.round((utcMs(to) - utcMs(from)) / DAY_MS);
}

/** Elapsed time between two instants in whole days (floored; never negative for past times). */
export function ageInDays(observedAt: string, now: string): number {
  return Math.floor((parseInstant(now) - parseInstant(observedAt)) / DAY_MS);
}

/** "2026-12-10" -> "2026-12" */
export function monthOf(date: string): string {
  if (!isDate(date)) throw new Error(`Not a calendar date: ${date}`);
  return date.slice(0, 7);
}

export function addMonths(month: string, delta: number): string {
  const m = MONTH.exec(month);
  if (!m || !isMonth(month)) throw new Error(`Not a month: ${month}`);
  const index = Number(m[1]) * 12 + (Number(m[2]) - 1) + delta;
  return `${Math.floor(index / 12)}-${pad((index % 12) + 1)}`;
}

/** The last `count` months ending at (and including) the IST month of `now`, oldest first. */
export function lastMonths(now: string, count: number): string[] {
  const current = monthOf(istDate(now));
  return Array.from({ length: count }, (_, i) => addMonths(current, i - (count - 1)));
}

export function monthLabel(month: string): string {
  const m = MONTH.exec(month);
  if (!m || !isMonth(month)) throw new Error(`Not a month: ${month}`);
  return `${MONTH_NAMES[Number(m[2]) - 1]} ${m[1]}`;
}

/** "2026-12-10" -> "10 Dec 2026" */
export function formatDate(date: string): string {
  const m = DATE.exec(date);
  if (!m || !isDate(date)) throw new Error(`Not a calendar date: ${date}`);
  return `${Number(m[3])} ${MONTH_NAMES[Number(m[2]) - 1]} ${m[1]}`;
}

/** "2026-12-02T10:00:00+05:30" -> "2 Dec 2026, 10:00 am IST" */
export function formatInstantIST(iso: string): string {
  const shifted = new Date(parseInstant(iso) + IST_OFFSET_MINUTES * 60_000);
  const hours = shifted.getUTCHours();
  const h12 = hours % 12 === 0 ? 12 : hours % 12;
  const suffix = hours < 12 ? "am" : "pm";
  return `${formatDate(dateFromUtc(shifted))}, ${h12}:${pad(shifted.getUTCMinutes())} ${suffix} IST`;
}
