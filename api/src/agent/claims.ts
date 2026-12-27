import { toDay, toParts, type DateParts, type TimeUnit } from './days';
import { MEDICINE, toGenericName } from './medicines';

// Reads from a text everything that can be compared with the record: dates, durations, doses, values and medicines.
// Statements and record lines go through the same code, so "twice daily" and "2 times a day" become the same claim.

type Reading =
  | ({ kind: 'date' } & DateParts)
  | { kind: 'time'; minutes: number }
  | { kind: 'age'; years: number }
  /** "for two weeks", "3 months ago", "a five-day course" */
  | { kind: 'duration'; amount: number; unit: TimeUnit; isAgo: boolean }
  | { kind: 'frequency'; times: number; per: TimeUnit }
  /** "type 2" or "stage 3": part of a name */
  | { kind: 'grade'; name: string }
  /** "142/86" */
  | { kind: 'pair'; values: [number, number]; unit?: string }
  | { kind: 'number'; value: number; decimals: number; unit?: string }
  /** "in the 140s" */
  | { kind: 'decade'; value: number }
  | { kind: 'medicine'; name: string }
  /** What was measured. The name is the code of the record: "hba1c" or "blood-pressure". */
  | { kind: 'result'; name: string };

export type Claim = Reading & { words: string; start: number; end: number };
export type ClaimOf<Kind extends Claim['kind']> = Extract<Claim, { kind: Kind }>;

const SMALL = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const TENS = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
// "One" is missing on purpose: in "one of them" and "the last one" it is not a number.
const NUMBER_WORD = `(?:${TENS.join('|')})(?:[- ](?:${SMALL.slice(1, 10).join('|')}))?|${SMALL.slice(2).reverse().join('|')}`;
const NUMBER = `\\d+(?:\\.\\d+)?|${NUMBER_WORD}`;

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const LONG_MONTH = 'Jan(?:uary)?|Feb(?:ruary)?|Apr(?:il)?|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?';
const MONTH = `(${LONG_MONTH}|Mar(?:ch)?|May)\\.?`;
// "March" and "May" can also start a sentence. Alone they only count as months after one of these words.
const BEFORE_MONTH = 'in since of from to until by during before after through between and early mid late last next this the'
  .split(' ').map((word) => `[${word.charAt(0).toUpperCase()}${word.charAt(0)}]${word.slice(1)}`).join('|');
const DAY = '(?<![\\d.,/])(\\d{1,2})(?:st|nd|rd|th)?';
const YEAR = '((?:19|20)\\d{2})';
const WEEKDAY = '(?:\\b(?:Sun|Mon|Tues|Wednes|Thurs|Fri|Satur)day,? )?';
const PER = '(day|daily|night|nightly|week|weekly|month|monthly|year|yearly)';

// The longer spelling comes first, so "mg/dL" is not read as "mg"
const UNITS: [name: string, spelling: string][] = [
  ['%', '%|percent\\b|per cent\\b'],
  ['points', '(?:percentage )?points?\\b'],
  ['mg/dl', 'mg ?/ ?dl\\b'],
  ['mg/g', 'mg ?/ ?g\\b'],
  ['g/dl', 'g ?/ ?dl\\b'],
  ['mmol/l', 'mmol ?/ ?l\\b'],
  ['ml/min', 'ml ?/ ?min(?:ute)?\\b(?: ?/ ?1\\.73 ?m ?2)?'],
  ['mmhg', 'mm ?hg\\b'],
  ['bpm', '(?:bpm|beats (?:per|a) minute|beats ?/ ?min(?:ute)?|/ ?min)\\b'],
  ['pack-years', 'pack[- ]?years?\\b'],
  ['mcg', '(?:mcg|ug|μg|micrograms?)(?![\\w/])'],
  ['mg', '(?:mg|milligrams?)(?![\\w/])'],
  ['kg', '(?:kg|kilograms?|kilos?)(?![\\w/])'],
  ['lb', '(?:lbs?|pounds?)(?![\\w/])'],
  ['g', '(?:g|grams?)(?![\\w/])'],
];
const RESULTS: [code: string, spelling: string][] = [
  ['hba1c', '(?:hemoglobin |hb)?a1c'],
  ['urine-albumin', 'urine[- ]albumin(?:/creatinine ratio)?|albumin/creatinine ratio'],
  ['egfr', 'egfr'],
  ['ldl', 'ldl(?: cholesterol)?'],
  ['hemoglobin', 'hemoglobin'],
  ['potassium', 'potassium'],
  ['blood-pressure', 'blood[- ]pressure|bp'],
  ['weight', 'weight'],
  ['fev1', 'fev1'],
  ['oxygen-saturation', 'oxygen[- ]saturation|spo2'],
  ['heart-rate', 'heart[- ]rate|pulse(?! ox)'],
];
const UNIT = `(?:[ -]?(${UNITS.map(([, spelling]) => spelling).join('|')}))?`;

function toNumber(word: string): number {
  const digits = Number(word.replace(/,/g, ''));
  if (word && !Number.isNaN(digits)) return digits;
  const [first = '', second = ''] = word.toLowerCase().split(/[- ]/);
  if (['a', 'an', 'once'].includes(first)) return 1;
  if (first === 'twice') return 2;
  const tens = TENS.indexOf(first);
  return tens >= 0 ? (tens + 2) * 10 + Math.max(SMALL.indexOf(second), 0) : SMALL.indexOf(first);
}

const toMonth = (name: string) => MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1;
const findName = (names: [name: string, spelling: string][], words: string) => names.find(([, spelling]) => new RegExp(`^(?:${spelling})$`, 'i').test(words))?.[0];
const toUnit = (spelling: string) => (spelling ? findName(UNITS, spelling) : undefined);

function toTimeUnit(word: string): TimeUnit {
  const start = word.toLowerCase();
  if (start.startsWith('mi')) return 'minute';
  if (start.startsWith('h')) return 'hour';
  if (start.startsWith('w')) return 'week';
  if (start.startsWith('mo')) return 'month';
  return start.startsWith('y') ? 'year' : 'day';
}

const readDate = (year: string, month = 0, day = ''): Reading => ({
  kind: 'date', year: year ? Number(year.length === 2 ? `20${year}` : year) : undefined, month: month || undefined, day: Number(day) || undefined,
});

const readPair = (upper: string, lower: string, unit = ''): Reading => ({ kind: 'pair', values: [Number(upper), Number(lower)], unit: toUnit(unit) });

type Reader = [pattern: RegExp, read: (parts: string[], writtenOn: number) => Reading | null];

const find = (pattern: string, flags = 'gi') => new RegExp(pattern, flags);

// In this order. What one reader has taken is gone for the next ones, so the "28" in "May 28" is not a number any more.
// Null means: looks like a claim, but says nothing about the patient.
const READERS: Reader[] = [
  [find('\\b(?:a )?(?:pain )?scale (?:of|from) \\d+ ?(?:to|-) ?\\d+\\b'), () => null],
  [find('\\b(?:call|dial) \\d{3}\\b'), () => null],

  // The names of the months need a capital letter, because "may" is usually no month
  [find('\\b(\\d{4})-(\\d{2})-(\\d{2})\\b'), ([year = '', month, day]) => readDate(year, Number(month), day)],
  [find(`${WEEKDAY}\\b${MONTH} ${DAY},? ${YEAR}\\b`, 'g'), ([month = '', day, year = '']) => readDate(year, toMonth(month), day)],
  [find(`${WEEKDAY}${DAY}(?: of)? ${MONTH},? ${YEAR}\\b`, 'g'), ([day, month = '', year = '']) => readDate(year, toMonth(month), day)],
  [find('\\b(\\d{1,2})/(\\d{1,2})/(\\d{4}|\\d{2})\\b'), ([month, day, year = '']) => readDate(year, Number(month), day)],
  [find(`\\b${YEAR}-(0[1-9]|1[0-2])\\b(?!-)`), ([year = '', month]) => readDate(year, Number(month))],
  [find(`\\b${MONTH},?(?: of)? ${YEAR}\\b`, 'g'), ([month = '', year = '']) => readDate(year, toMonth(month))],
  [find(`${WEEKDAY}\\b${MONTH} ${DAY}\\b(?![./]\\d| ?%)`, 'g'), ([month = '', day]) => readDate('', toMonth(month), day)],
  [find(`${WEEKDAY}${DAY}(?: of)? ${MONTH}(?!\\w)`, 'g'), ([day, month = '']) => readDate('', toMonth(month), day)],
  [find(`\\b(${LONG_MONTH})\\b`, 'g'), ([month = '']) => readDate('', toMonth(month))],
  [find(`(?<=\\b(?:${BEFORE_MONTH})[ -])(March|May)\\b`, 'g'), ([month = '']) => readDate('', toMonth(month))],
  [find(`(?<![\\d.,/])${YEAR}(?!\\d|[.,]\\d| ?(?:mg|mcg|g|kg|ml|units|iu|steps|calories|kcal|%)(?!\\w))`), ([year = '']) => readDate(year)],
  [find('\\byesterday\\b'), (_, writtenOn) => ({ kind: 'date', ...toParts(writtenOn - 1) })],
  [find('(?<!\\bthe )\\b(last|previous|this|current) (month|year)\\b'), ([which = '', unit = ''], writtenOn) => readCalendar(which, unit, writtenOn)],

  [find('\\b(\\d{1,2}):(\\d{2})(?: ?([ap])\\.?m\\b\\.?)?'), ([hour, minute, half = '']) => readTime(Number(hour), Number(minute), half)],
  [find('\\b(\\d{1,2}) ?([ap])\\.?m\\b\\.?'), ([hour, half = '']) => readTime(Number(hour), 0, half)],

  // "7-8 weeks" and "2 to 3 times a week": the second number stands for both
  [find(`\\b(?:${NUMBER}) ?(?:-|to|or) ?(?=(?:${NUMBER})[- ]?(?:times|x|(?:minute|hour|day|week|month|year)s?)\\b)`), () => null],

  [find(`\\b(${NUMBER})[- ]?(?:years?|yrs?)[- ]?old\\b`), ([years = '']) => ({ kind: 'age', years: toNumber(years) })],
  [find(`\\b(${NUMBER}) years of age\\b`), ([years = '']) => ({ kind: 'age', years: toNumber(years) })],
  [find('\\b(\\d{1,3}) ?(?:y/o\\b|yo\\b|y\\.o\\.)'), ([years = '']) => ({ kind: 'age', years: toNumber(years) })],
  [find(`\\b(?:aged?|at the age of|age of):? (${NUMBER})\\b(?! ?(?:days|weeks|months))`), ([years = '']) => ({ kind: 'age', years: toNumber(years) })],
  // "Maria Alvarez, 58, has ...", "Maria Alvarez (58)" or "Maria is 58 and ..."
  [find('(?<=\\b[A-Z][a-z]+(?:, | \\()|\\b(?:[A-Z][a-z]+|she|he|patient) is )(\\d{1,3})(?!\\.\\d)(?=[,);.]? (?:and|with)\\b|[,).;]|$)', 'g'), ([years = '']) => ({ kind: 'age', years: toNumber(years) })],

  [find(`\\b(once|twice|(?:${NUMBER})[- ]?(?:times|x))[- ]?(?:a |per |each |every |/ ?)?${PER}\\b`), ([times = '', per = '']) => readFrequency(times.replace(/[- ]?(?:times|x)$/i, ''), per)],
  [find(`\\b(${NUMBER}) ?(?:/ ?|per |a |each )${PER}\\b(?! (?:ago|earlier|before|later|after))`), ([times = '', per = '']) => readFrequency(times, per)],
  [find('\\bevery (\\d+) hours\\b'), ([hours]) => ({ kind: 'frequency', times: 24 / Number(hours), per: 'day' })],
  [find('\\b(?:(q\\.?d)|(b\\.?i\\.?d)|(t\\.?i\\.?d)|(q\\.?i\\.?d))\\b\\.?'), (parts) => ({ kind: 'frequency', times: parts.findIndex(Boolean) + 1, per: 'day' })],
  // "1000 mg daily" is one dose a day. "Takes it daily" alone says nothing about how often.
  [find('(?<=\\d ?(?:mg|mcg|g|puffs?|tablets?|units) )(?:daily|(?:a|per|every|each) day|nightly|every (?:night|morning|evening)|at bedtime)\\b'), () => ({ kind: 'frequency', times: 1, per: 'day' })],

  [find('\\bthe (?:last|past) (week|month|year)\\b|\\b(?:last|past|previous) (week)\\b'), (parts) => ({ kind: 'duration', amount: 1, unit: toTimeUnit(parts.find(Boolean) ?? ''), isAgo: true })],
  [
    find(`\\b(${NUMBER}|one|an?)( and a half)?[- ](?:(?:full|whole|more|straight|consecutive) )?(min(?:ute)?|h(?:ou)?r|day|w(?:ee)?k|mo(?:nth)?|y(?:ea)?r)s?\\b( ago\\b)?`),
    ([amount = '', half, unit = '', ago]) => ({ kind: 'duration', amount: toNumber(amount) + (half ? 0.5 : 0), unit: toTimeUnit(unit), isAgo: !!ago }),
  ],

  [find('\\b(type|stage|grade|class|phase)[ -]?(\\d[ab]?|i{1,3}|iv|v)\\b'), ([what = '', which = '']) => ({ kind: 'grade', name: `${what} ${which}`.toLowerCase() })],

  [find(`(?<![\\w./-])(\\d+(?:\\.\\d+)?) ?/ ?(\\d+(?:\\.\\d+)?)${UNIT}`), ([upper = '', lower = '', unit]) => readPair(upper, lower, unit)],
  [find(`(?<![\\w.])(\\d{2,3}) over (\\d{2,3})\\b${UNIT}`), ([upper = '', lower = '', unit]) => readPair(upper, lower, unit)],

  [find('\\b(\\d{1,2}0)s\\b'), ([value]) => ({ kind: 'decade', value: Number(value) })],
  [find('\\b\\d+(?:st|nd|rd|th)\\b'), () => null],
  // Not the digits in names such as HbA1c, FEV1 or COVID-19
  [
    find(`(?<![\\w.]|[a-z]-)(\\d{1,3}(?:,\\d{3})+|\\d+)(\\.\\d+)?${UNIT}`),
    ([whole = '', decimals = '', unit = '']) => ({ kind: 'number', value: toNumber(whole + decimals), decimals: Math.max(decimals.length - 1, 0), unit: toUnit(unit) }),
  ],
  [find(`\\b(${NUMBER_WORD}|twice)\\b${UNIT}`), ([word = '', unit = '']) => ({ kind: 'number', value: toNumber(word), decimals: 0, unit: toUnit(unit) })],

  [find(`\\b(${MEDICINE})\\b`), ([name = '']) => ({ kind: 'medicine', name: toGenericName(name) })],
  [find(`\\b(${RESULTS.map(([, spelling]) => spelling).join('|')})\\b`), ([name = '']) => ({ kind: 'result', name: findName(RESULTS, name) ?? '' })],
];

function readCalendar(which: string, unit: string, writtenOn: number): Reading {
  const { year, month } = toParts(writtenOn);
  const isLast = /last|previous/i.test(which);
  if (toTimeUnit(unit) === 'year') return { kind: 'date', year: year - (isLast ? 1 : 0) };
  return isLast && month === 1 ? { kind: 'date', year: year - 1, month: 12 } : { kind: 'date', year, month: month - (isLast ? 1 : 0) };
}

function readTime(hour: number, minute: number, half: string): Reading {
  const isAfternoon = half.toLowerCase() === 'p';
  return { kind: 'time', minutes: ((half ? hour % 12 : hour) + (isAfternoon ? 12 : 0)) * 60 + minute };
}

const readFrequency = (times: string, per: string): Reading => ({ kind: 'frequency', times: toNumber(times), per: toTimeUnit(per.startsWith('n') ? 'day' : per) });

/** One spelling for special characters: "HbA₁c", "7.1–8.4" and non-breaking spaces */
export function normalize(text: string): string {
  return text.normalize('NFKC').replace(/[\u2010-\u2015\u2212]/g, '-').replace(/[\u2018\u2019]/g, "'").replace(/[\u201c-\u201e]/g, '"').replace(/\s+/g, ' ').trim();
}

/** All claims in the order of the text, which has to be normalized. The day is needed for words such as "last year". */
export function readClaims(text: string, writtenOn: string): Claim[] {
  const claims: Claim[] = [];
  const day = toDay(writtenOn);
  let rest = text;
  for (const [pattern, read] of READERS) {
    for (const match of rest.matchAll(pattern)) {
      const words = match[0], start = match.index, end = start + words.length;
      const reading = read(match.slice(1), day);
      if (reading) claims.push({ ...reading, words: words.trim(), start, end });
      // Something that is neither a word nor a space, so the words on both sides do not become neighbors
      rest = rest.slice(0, start) + '\u0001'.repeat(words.length) + rest.slice(end);
    }
  }
  return claims.sort((a, b) => a.start - b.start);
}
