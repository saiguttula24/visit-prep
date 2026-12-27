// Calculates with whole days in UTC, so no time zone can move a date to the day before.

export type TimeUnit = 'minute' | 'hour' | 'day' | 'week' | 'month' | 'year';

/** What a text says about a date. "December 18" has no year, "May 2026" has no day. */
export interface DateParts {
  year?: number;
  month?: number;
  day?: number;
}

/** First and last day that a date can mean, counted in days since 1970 */
export interface Span {
  from: number;
  to: number;
}

export const DAYS_IN: Record<TimeUnit, number> = { minute: 1 / 1440, hour: 1 / 24, day: 1, week: 7, month: 30.44, year: 365.25 };

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const count = (year: number, month: number, day: number) => Date.UTC(year, month - 1, day) / 86_400_000;

export const toDay = (date: string) => Date.parse(`${date.slice(0, 10)}T00:00:00Z`) / 86_400_000;

export function toParts(day: number): Required<DateParts> {
  const date = new Date(day * 86_400_000);
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
}

/** "May 28, 2026" */
export function describeDay(day: number): string {
  const parts = toParts(day);
  return `${MONTH_NAMES[parts.month - 1]} ${parts.day}, ${parts.year}`;
}

/** "Monday, January 4, 2027" */
export function describeWeekday(day: number): string {
  const weekday = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][new Date(day * 86_400_000).getUTCDay()];
  return `${weekday}, ${describeDay(day)}`;
}

function toExactSpan(year: number, month?: number, day?: number): Span {
  if (!month) return { from: count(year, 1, 1), to: count(year, 12, 31) };
  if (!day) return { from: count(year, month, 1), to: count(year, month + 1, 1) - 1 };
  return { from: count(year, month, day), to: count(year, month, day) };
}

/** Without a year, the closest one counts: "January 8" in a letter from December 18 is three weeks later, not eleven months earlier. */
export function toSpan({ year, month, day }: DateParts, near: number): Span {
  if (year) return toExactSpan(year, month, day);
  const distance = ({ from, to }: Span) => Math.max(from - near, near - to, 0);
  const thisYear = toParts(near).year;
  return [thisYear - 1, thisYear, thisYear + 1]
    .map((candidate) => toExactSpan(candidate, month, day))
    .reduce((best, span) => (distance(span) < distance(best) ? span : best));
}

/** "In 3 months" from May 28 is August 28 */
export function addTime(day: number, amount: number, unit: TimeUnit): number {
  const months = unit === 'month' ? amount : unit === 'year' ? amount * 12 : undefined;
  if (months === undefined || !Number.isInteger(months)) return day + Math.round(amount * DAYS_IN[unit]);
  const { year, month, day: dayOfMonth } = toParts(day);
  const lastDay = toParts(count(year, month + months + 1, 1) - 1).day;
  return count(year, month + months, Math.min(dayOfMonth, lastDay));
}

export function getAge(birthDate: string, day: number): number {
  const birth = toParts(toDay(birthDate)), now = toParts(day);
  const hadBirthday = now.month > birth.month || (now.month === birth.month && now.day >= birth.day);
  return now.year - birth.year - (hadBirthday ? 0 : 1);
}
