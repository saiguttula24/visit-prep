import type { Patient, RecordEntry } from '../contract';
import { normalize, readClaims, type Claim, type ClaimOf } from './claims';
import { addTime, DAYS_IN, describeWeekday, getAge, toDay, toSpan, type Span } from './days';

// Decides whether a claim of a statement stands in the lines of the record that the statement names. Equal numbers are not
// enough: 8.4 mg is not 8.4 %, "above 140" fits 142, "3 months ago" is counted from the clinic day, and 84.6 kg may be "85 kg".

/** A line of the record with everything a statement can take from it */
export interface Line {
  entry: RecordEntry;
  claims: Claim[];
  /** The normal range: "below 7" */
  range: Claim[];
  /** Its own date and the dates in its text */
  days: Span[];
  /** "Repeat in 3 months" and "for about a month" name a day as well */
  derived: Span[];
}

export interface Statement {
  text: string;
  claims: Claim[];
  /** The lines it names */
  lines: Line[];
}

/** What a statement may say without naming a line */
export interface Known {
  patient: Patient;
  record: RecordEntry[];
  /** The clinic day, YYYY-MM-DD */
  today: string;
}

const oneDay = (day: number): Span => ({ from: day, to: day });

/** The date of the last visit before the clinic day. Phone calls do not count. */
export const findLastVisit = (record: RecordEntry[]): string | undefined => record.filter(({ code }) => code === 'visit').map(({ date }) => date).sort().pop();

/** What came after the last visit. Refills are left to the rules, because one inhaler after the other is no news. */
export function findNews(record: RecordEntry[]): RecordEntry[] {
  const lastVisit = findLastVisit(record);
  return lastVisit ? record.filter(({ date, code = '' }) => date > lastVisit && !code.endsWith('-refill')) : [];
}

export function readLine(entry: RecordEntry): Line {
  const { date, title, text, value, unit = '', range = '', code, note } = entry;
  const claims = readClaims(normalize([title, text, value === undefined ? '' : `${value} ${unit}`, code, note].filter(Boolean).join(' ; ')), date);
  const day = toDay(date);
  return {
    entry, claims, range: readClaims(normalize(range), date),
    days: [oneDay(day), ...claims.filter((claim) => claim.kind === 'date').map((claim) => toSpan(claim, day))],
    derived: claims.filter((claim) => claim.kind === 'duration').filter(({ unit }) => DAYS_IN[unit] >= 1)
      .flatMap(({ amount, unit, isAgo }) => (isAgo ? [-amount] : [-amount, amount]).map((distance) => oneDay(addTime(day, distance, unit)))),
  };
}

const pick = <Kind extends Claim['kind']>(lines: Line[], kind: Kind) =>
  lines.flatMap(({ claims, range }) => [...claims, ...range]).filter((claim): claim is ClaimOf<Kind> => claim.kind === kind);

/** Without `known` only the lines count. */
export function isSupported(claim: Claim, text: string, lines: Line[], known?: Known): boolean {
  switch (claim.kind) {
    case 'date': {
      const spans = lines.flatMap(({ days, derived }) => [...days, ...derived]);
      if (known) spans.push(oneDay(toDay(known.patient.birthDate)));
      // "January 4" is the appointment. "In 2027" alone would allow events that have not happened yet.
      if (known && claim.day) spans.push(oneDay(toDay(known.today)));
      // "Since the last visit on May 28" and "the May visit" only say from when on somebody counts
      const before = text.slice(0, claim.start);
      const isAboutVisit = /\bvisit\b[^.;,]{0,12}$/i.test(before) || /^ visit\b/i.test(text.slice(claim.end));
      const lastVisit = known && isAboutVisit ? findLastVisit(known.record) : undefined;
      if (lastVisit) spans.push(oneDay(toDay(lastVisit)));
      const [weekday = ''] = /^(?:Sun|Mon|Tues|Wednes|Thurs|Fri|Satur)day/.exec(claim.words) ?? [];
      return spans.some((span) => {
        const claimed = toSpan(claim, span.from);
        return span.from >= claimed.from && span.to <= claimed.to && describeWeekday(span.from).startsWith(weekday);
      });
    }
    case 'time':
      return [...readClaims(known?.patient.time ?? '', '1970-01-01'), ...pick(lines, 'time')].some((other) => other.kind === 'time' && other.minutes === claim.minutes);
    case 'age':
      return known?.patient.age === claim.years
        || pick(lines, 'age').some(({ years }) => years === claim.years)
        || pick(lines, 'number').some(({ value }) => value === claim.years)
        // "Diagnosed at age 51"
        || (!!known && /^a/i.test(claim.words) && lines.some(({ entry }) => getAge(known.patient.birthDate, toDay(entry.date)) === claim.years));
    case 'decade':
      return [known?.patient.age ?? 0, ...readValues(lines).map(({ value }) => value)].some((value) => value >= claim.value && value < claim.value + 10);
    case 'grade':
      // Part of a name such as "type 2 diabetes", which a statement may use without naming the line of the diagnosis
      return pick(known ? known.record.map(readLine) : lines, 'grade').some(({ name }) => name.startsWith(claim.name));
    case 'frequency':
      return pick(lines, 'frequency').some(({ times, per }) => isClose(times / DAYS_IN[per], claim.times / DAYS_IN[claim.per], 0.02));
    case 'medicine':
      return pick(lines, 'medicine').some(({ name }) => name === claim.name);
    case 'result':
      // Everybody may talk about the blood pressure. The name only matters next to a value.
      return !!known || pick(lines, 'result').some(({ name }) => name === claim.name);
    case 'duration':
      return isDurationSupported(claim, text, lines, known);
    case 'pair':
      return pick(lines, 'pair').some((other) => isPairSupported(claim, other, text));
    case 'number':
      return isNumberSupported(claim, text, lines);
  }
}

const isClose = (a: number, b: number, tolerance: number) => Math.abs(a - b) <= tolerance * Math.abs(b) + 1e-9;

const MORE = /(?:\b(?:above|over|more than|greater than|higher than|longer than|exceed(?:s|ed|ing)?|at least)|[>≥])\s*$/i;
const LESS = /(?:\b(?:below|under|less than|lower than|fewer than|at most|up to|within)|[<≤])\s*$/i;
const ROUGH = /(?:\b(?:about|around|approximately|roughly|nearly|almost|just under|close to)|[~≈])\s*$/i;
/** "A target of below 8 %" says something about the target, not about the value. */
const TARGET = /\b(?:target|goal|limit|normal|range)\b[^.;,]{0,15}$/i;
export const NEGATIVE = /\b(?:no|not|never|none|without)\b|n't\b/i;

/** A duration is right if a line says it, or if it lies between two days that the lines name, today included. */
function isDurationSupported({ amount, unit, isAgo, words, start, end }: ClaimOf<'duration'>, text: string, lines: Line[], known?: Known): boolean {
  const before = text.slice(0, start);
  // "A month" is usually part of a phrase and not a claim
  if (/^an? /i.test(words) && !isAgo && !/^ (?:earlier|later|before|after)\b/.test(text.slice(end))) return true;
  const isSaid = pick(lines, 'duration').some((other) => (other.isAgo || !isAgo)
    && (other.unit === unit ? other.amount === amount : isClose((other.amount * DAYS_IN[other.unit]) / DAYS_IN[unit], amount, 0.05)));
  if (isSaid || !known) return isSaid;

  const today = toDay(known.today);
  // A whole year is too vague to count from
  const toEnds = (spans: Span[]) => spans.filter(({ from, to }) => to - from <= 31).flatMap(({ from, to }) => [from, to]);
  const days = toEnds(lines.flatMap((line) => line.days)), derived = toEnds(lines.flatMap((line) => line.derived));
  const toUnits = (distance: number) => Math.abs(distance) / DAYS_IN[unit];
  const isAlmost = /\b(?:nearly|almost|just under|close to)\s*$/i.test(before);
  const fits = (from: number, to: number) => {
    const distance = toUnits(to - from);
    if (LESS.test(before)) return distance <= amount;
    // "Fell over 12 months" means "during", so a few days less are fine there.
    if (MORE.test(before)) return distance >= amount || (unit !== 'year' && Math.abs(distance - amount) <= 0.5);
    // "Two years ago" for 2.9 years is common, "three years ago" only with "almost"
    return amount === Math.floor(distance) || Math.abs(amount - distance) <= 0.5 || (isAlmost && amount === Math.ceil(distance));
  };

  if (/\b(?:last|past|previous)\s*$/i.test(before) || /^(?:the )?(?:last|past|previous)/i.test(words)) {
    // "Two flare-ups in the last 12 months" or "no eye exam in the last 2 years"
    const isInside = (day: number) => toUnits(today - day) <= amount;
    return NEGATIVE.test(text) ? lines.some(({ entry }) => !isInside(toDay(entry.date))) : [...days, ...derived].some(isInside);
  }
  const isBetween = days.some((from) => days.some((to) => fits(from, to)));
  // "The procedure is in four days" looks ahead, "rose in two years" looks back
  if (/\bin(?: about| around)?\s*$/i.test(before)) return isBetween || days.some((day) => day > today && fits(today, day));
  // "For about a month" in a call from October has become four months by now
  const isStillGoing = isAgo || /\bfor(?: about| around| over| more than| almost| nearly| at least)?\s*$/i.test(before);
  return (!isAgo && isBetween) || (isStillGoing ? [...days, ...derived] : days).some((day) => fits(day, today));
}

interface Value {
  value: number;
  unit?: string;
}

/** All values in these lines, both numbers of a blood pressure included */
const readValues = (lines: Line[]): Value[] =>
  [...pick(lines, 'number'), ...pick(lines, 'pair').flatMap(({ values, unit }) => values.map((value) => ({ value, unit })))];

const MILLIGRAMS: Record<string, number> = { mcg: 0.001, mg: 1, g: 1000 };
export const isWeightOfMedicine = (unit = '') => unit in MILLIGRAMS;

/** The value in another unit, for example 2 g as 2000 mg. Undefined if the units do not fit. */
function convert({ value, unit }: Value, wanted: string | undefined): number | undefined {
  if (!unit || !wanted || unit === wanted) return value;
  const from = MILLIGRAMS[unit], to = MILLIGRAMS[wanted];
  return from && to ? (value * from) / to : undefined;
}

function isPairSupported({ values: [upper, lower], unit, start }: ClaimOf<'pair'>, other: ClaimOf<'pair'>, text: string): boolean {
  if (convert({ value: 1, unit: other.unit }, unit) !== 1) return false;
  const before = text.slice(0, start), [otherUpper, otherLower] = other.values;
  if (otherUpper === upper && otherLower === lower) return true;
  if (TARGET.test(before)) return false;
  return (MORE.test(before) && (otherUpper > upper || otherLower > lower)) || (LESS.test(before) && otherUpper < upper && otherLower < lower);
}

function isNumberSupported(claim: ClaimOf<'number'>, text: string, lines: Line[]): boolean {
  const { value, decimals, unit, start, end } = claim;
  const before = text.slice(0, start), after = text.slice(end);
  const isRough = ROUGH.test(before);
  const isRounded = (exact: number) => Math.abs(exact - value) <= 0.5 * 10 ** -decimals + 1e-9;
  const isSome = (values: Value[], fits: (exact: number) => boolean) => values.map((other) => convert(other, unit)).some((exact) => exact !== undefined && fits(exact));

  if (isSome(readValues(lines), (exact) => isClose(exact, value, 0))) return true;
  // The limits of a normal range are not results, so only measured values can be rounded or compared
  const measured = readValues(lines.map((line) => ({ ...line, range: [] })));
  if (isSome(measured, (exact) => isRounded(exact) && isClose(value, exact, isRough ? 0.1 : 0.02))) return true;
  if (isRough && value % 5 === 0 && isSome(measured, (exact) => isClose(value, exact, 0.1))) return true;
  // "Above 140" for 142. It has to be near, or 142 would also prove "a potassium above 5.5".
  const isMore = MORE.test(before), isLess = LESS.test(before);
  if ((isMore || isLess) && !TARGET.test(before) && isSome(measured, (exact) => isClose(value, exact, 0.3) && (isMore ? exact > value : exact < value))) return true;
  return isCount(claim, after, lines) || isDifference(claim, before, after, lines, isRounded);
}

/** "Two flare-ups" is right if the statement names two such lines. */
function isCount({ value, decimals, unit }: ClaimOf<'number'>, after: string, lines: Line[]): boolean {
  if (unit || decimals > 0 || value < 2 || !/^ [a-z]/i.test(after)) return false;
  const sizes = new Map<string, number>();
  for (const { entry: { section, code } } of lines) {
    for (const group of [section === 'documents' ? 'visits' : section, `code ${code}`]) sizes.set(group, (sizes.get(group) ?? 0) + 1);
  }
  return [...sizes.values()].includes(value);
}

const CHANGE = /\b(?:by|gain(?:ed)?|los[te]|up|down|rose|risen|fell|fallen|dropped|(?:in|de)creased|declined|(?:gain|loss|rise|increase|drop|fall|decrease|decline|difference|change) of|points?,? or|points? \()(?: about| around| almost| nearly| over)?\s*$|(?:\+|\([+-]) ?$/i;

/** "Gained 2.5 kg" and "fell by 13 points" are right if two of the named results are that far apart. "By 25 %" as well. */
function isDifference({ unit }: ClaimOf<'number'>, before: string, after: string, lines: Line[], isRounded: (exact: number) => boolean): boolean {
  if (unit !== 'points' && !CHANGE.test(before) && !/^ (?:points? |units? )?(?:higher|lower|more|less|heavier|lighter)\b/i.test(after)) return false;
  return getSeries(lines).some((series) => series.some((one, index) => series.slice(index + 1).some((other) => {
    const difference = Math.abs(one.value - other.value);
    return isRounded(difference) || (unit === '%' && isRounded((difference / one.value) * 100));
  })));
}

export interface Result {
  value: number;
  entry: RecordEntry;
}

/** The results in these lines that were measured more than once, oldest first */
export function getSeries(lines: Line[]): Result[][] {
  const series = new Map<string, Result[]>();
  for (const { entry } of lines) {
    if (entry.section !== 'results' || entry.value === undefined) continue;
    const code = entry.code ?? entry.title;
    series.set(code, [...(series.get(code) ?? []), { value: entry.value, entry }]);
  }
  return [...series.values()].filter(({ length }) => length > 1).map((results) => results.sort((a, b) => a.entry.date.localeCompare(b.entry.date)));
}
