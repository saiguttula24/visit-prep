// Dates are YYYY-MM-DD, so they can be compared like text. All math is in UTC, so that no time zone can move a day.

const formatter = (options: Intl.DateTimeFormatOptions) => {
  const format = new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' });
  return (date: string) => format.format(new Date(date));
};

/** 'May 28, 2026' */
export const inWords = formatter({ month: 'long', day: 'numeric', year: 'numeric' });

/** 'May 2026' */
export const monthOf = formatter({ month: 'long', year: 'numeric' });

export function addDays(date: string, days: number): string {
  const time = new Date(date);
  time.setUTCDate(time.getUTCDate() + days);
  return time.toISOString().slice(0, 10);
}

/** January 31 plus one month is February 28, not March 3 */
export function addMonths(date: string, months: number): string {
  const time = new Date(date);
  const day = time.getUTCDate();
  time.setUTCDate(1);
  time.setUTCMonth(time.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(time.getUTCFullYear(), time.getUTCMonth() + 1, 0)).getUTCDate();
  time.setUTCDate(Math.min(day, lastDay));
  return time.toISOString().slice(0, 10);
}

export function ageOn(day: string, birthDate: string): number {
  const years = Number(day.slice(0, 4)) - Number(birthDate.slice(0, 4));
  const birthdayStillToCome = day.slice(5) < birthDate.slice(5);
  return birthdayStillToCome ? years - 1 : years;
}
