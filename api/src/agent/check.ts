import type { Fact, Finding, RecordEntry } from '../contract';
import { normalize, readClaims, type Claim } from './claims';
import { describeDay, toDay } from './days';
import { findNews, getSeries, isSupported, isWeightOfMedicine, NEGATIVE, readLine, type Known, type Line, type Result, type Statement } from './support';

// The heart of the project: decides whether the record supports what the AI wrote. No AI takes part in this.
//
//   1. Support      Every number, date and medicine of a statement stands in a line that the statement names.
//   2. Connection   What stands side by side comes from the same line: a dose and its medicine, a value and its name or date.
//                   "From 7.6 % to 8.4 %" has the right order, and "the latest" is the latest.
//   3. Reassurance  Nothing denies what the record or the rules say: an allergy, a result out of range, a point that needs attention.
//   4. Relevance    No complaint that nobody mentioned, and no question that the record answers.
//
// In doubt a statement stays, because a person reads all of them before anything is saved.

export interface Draft {
  text: string;
  sources: string[];
}

export interface CheckContext extends Known {
  /** Ids of the lines that the AI has read */
  read: ReadonlySet<string>;
  facts: Fact[];
  findings: Finding[];
}

/** Whoever names half of the record proves nothing. */
const MAX_SOURCES = 12;

/** Why the record does not support a statement, one sentence for each problem. Empty if it does. */
export function findProblems({ text: original, sources }: Draft, context: CheckContext, needsSources = true): string[] {
  const problem = checkSources(sources, context, needsSources);
  if (problem) return [problem];

  const text = normalize(original), claims = readClaims(text, context.today);
  const lines = context.record.filter(({ id }) => sources.includes(id)).map(readLine);
  const unsupported = claims.filter((claim) => !isSupported(claim, text, lines, context));
  // What is wrong already does not need a second reason
  const statement: Statement = { text, claims: claims.filter((claim) => !unsupported.includes(claim)), lines };
  return [
    ...explain(unsupported, lines, context),
    ...checkPhrases(statement),
    ...checkResults(statement),
    ...checkTitles(statement, context),
    ...checkTrend(statement),
    ...checkLatest(statement, context.record),
    ...checkReassurance(statement, context),
    ...checkComplaints(statement, context),
    ...checkQuestion(statement),
  ];
}

/** Words that do not tell what a statement is about */
const COMMON = /^(?:with|that|this|from|have|been|were|since|your|years?|given|patient|still|january|february|march|april|june|july|august|september|october|november|december)$/;
const readWords = (text: string) => (text.toLowerCase().match(/[a-z]{4,}/g) ?? [])
  .filter((word) => !COMMON.test(word)).map((word) => word.slice(0, 5));

/** Complaints that the instructions name */
const COMPLAINTS = [/\bnumb\w*|\btingl\w*/i, /\btired\w*|\bfatigue\w*|\bexhaust\w*/i, /\bpregnan\w*/i];

/** Whether a text says something that a line of the record would have to prove */
export const hasClaims = (text: string, today: string) => readClaims(normalize(text), today).some(({ kind }) => kind !== 'result');

/** "She has a positive pregnancy test" says nothing new after "She is pregnant (positive home pregnancy test on December 18)". */
export function isRepeated(statement: Draft, earlier: Draft, isQuestion = false): boolean {
  const words = [...new Set(readWords(statement.text))], known = new Set(readWords(earlier.text));
  const isSame = normalize(statement.text).toLowerCase() === normalize(earlier.text).toLowerCase();
  const shared = statement.sources.filter((id) => earlier.sources.includes(id)).length;
  if (isQuestion && COMPLAINTS.some((complaint) => complaint.test(statement.text) && complaint.test(earlier.text))) return true;
  // About exactly the same lines, half of the words is enough. But there can be several questions about one line.
  const limit = !isQuestion && shared === statement.sources.length && shared === earlier.sources.length ? 0.5 : 0.7;
  return isSame || (shared > 0 && words.length > 0 && words.filter((word) => known.has(word)).length >= words.length * limit);
}

/** Drops lines that a statement names but does not use: "asthma and allergic rhinitis" does not need the line about smoking. */
export function findUsedSources({ text, sources }: Draft, { record, today }: CheckContext): string[] {
  const claims = readClaims(normalize(text), today).filter(({ kind }) => kind !== 'date' && kind !== 'result'), words = new Set(readWords(text));
  const used = sources.filter((id) => {
    const entry = record.find((line) => line.id === id);
    if (!entry) return true;
    const line = readLine(entry);
    return readWords([entry.title, entry.text, entry.note].join(' ')).some((word) => words.has(word)) || claims.some((claim) => isSupported(claim, '', [line]));
  });
  return used.length > 0 ? used : sources;
}

// ---------------------------------------------------------------- 1. Support

function checkSources(sources: string[], { record, read }: CheckContext, needsSources: boolean): string | undefined {
  const unknown = sources.filter((id) => !record.some((entry) => entry.id === id));
  if (unknown.length > 0) return `${list(unknown, 'and')} ${unknown.length > 1 ? 'do' : 'does'} not exist in this record.`;
  const unread = sources.filter((id) => !read.has(id));
  if (unread.length > 0) return `${list(unread, 'and')} ${unread.length > 1 ? 'were' : 'was'} never read.`;
  if (sources.length > MAX_SOURCES) return `Names ${sources.length} lines. Only the ones that say this count, at most ${MAX_SOURCES}.`;
  return sources.length === 0 && needsSources ? 'Names no line of the record.' : undefined;
}

/** "“7.6 %” and “June 2025” are not in R7 (HbA1c 8.4 %, May 28, 2026), but in R12." Knowing the right line, the AI can correct itself. */
function explain(claims: Claim[], lines: Line[], { record, read }: CheckContext): string[] {
  if (claims.length === 0) return [];
  const isDistinct = (claim: Claim) => ['date', 'pair', 'medicine'].includes(claim.kind) || (claim.kind === 'number' && (!!claim.unit || claim.decimals > 0));
  const others = record.filter(({ id }) => read.has(id) && !lines.some(({ entry }) => entry.id === id)).map(readLine);
  // Without the text only the exact value counts here, not "above" or "about"
  const findIn = (line: Line) => claims.filter((claim) => isDistinct(claim) && isSupported(claim, '', [line]));
  const [better] = others.map((line) => ({ line, found: findIn(line) })).sort((a, b) => b.found.length - a.found.length);

  const [only] = lines, found = better?.found ?? [], missing = claims.filter((claim) => !found.includes(claim));
  const named = only && lines.length === 1 ? `${only.entry.id} (${describe(only.entry)})` : list(lines.map(({ entry }) => entry.id), 'or');
  const quote = (some: Claim[]) => list([...new Set(some.map(({ words }) => `“${words}”`))], 'and');
  const are = (some: Claim[]) => (some.length > 1 ? 'are' : 'is');
  const problems: string[] = [];
  if (found.length > 0) problems.push(only ? `${quote(found)} ${are(found)} not in ${named}, but in ${better?.line.entry.id}.` : `${quote(found)} ${are(found)} in ${better?.line.entry.id}, but that line is not named.`);
  if (missing.length > 0) problems.push(`${quote(missing)} ${are(missing)} not in ${named || 'the record'}.`);
  return problems;
}

function describe({ section, title, text, date }: RecordEntry): string {
  const day = describeDay(toDay(date));
  if (section === 'visits' || section === 'documents') return `${title}, ${day}`;
  return section === 'results' || section === 'prevention' ? `${title} ${text}, ${day}` : [title, text].filter(Boolean).join(', ');
}

// ------------------------------------------------------------- 2. Connection

const isValue = ({ kind }: Claim) => kind === 'number' || kind === 'pair';
const isDate = ({ kind }: Claim) => kind === 'date';
const isDose = (claim: Claim) => claim.kind === 'frequency' || (isValue(claim) && 'unit' in claim && isWeightOfMedicine(claim.unit));

/** Takes claims together as long as nothing but the given words stands between them */
function takeList(text: string, claims: Claim[], isPart: (claim: Claim, index: number) => boolean, between: RegExp): Claim[] {
  const end = claims.findIndex((claim, index) => {
    const last = claims[index - 1];
    return !isPart(claim, index) || (!!last && !between.test(text.slice(last.end, claim.start)));
  });
  return end < 0 ? claims : claims.slice(0, end);
}

const AND = /^[ ,&-]*(?:and|to|until|through|then)?[ ,&-]*$/;
const ON = /^(?: of predicted)?[ ,(]*(?:in|on|from|at|at the|as of|of|between)? ?$/;
const WITH = /^ ?(?:inhaler|tablets?)?[ ,(]*(?:since |of )?$/i;
/** "Is", "of", "rose from" or "(kidney function):" between a name and its value */
const IS = /^(?: \([^)]*\))?(?: (?!(?:and|or|but|while|with|which)\b)[a-z-]+){0,5}[ ,:=(]*$/i;

/** "Metformin 10 mg" is wrong even if the statement also names the line with "lisinopril 10 mg". The same goes for values and their dates. */
function checkPhrases({ text, claims, lines }: Statement): string[] {
  const phrases: { parts: Claim[]; words: string }[] = [];
  const add = (parts: Claim[], first: Claim, last: Claim, isWhole = true) =>
    phrases.push({ parts, words: isWhole ? `“${text.slice(first.start, last.end)}”` : `“${first.words}” for “${last.words}”` });

  for (let index = 0; index < claims.length; index++) {
    const rest = claims.slice(index);
    // "Metformin 1000 mg twice a day since 2018" or "1000 mg metformin". A second medicine starts a new phrase.
    const medicine = takeList(text, rest, (claim, position) => (claim.kind === 'medicine' ? position === 0 || (position === 1 && isValue(rest[0] ?? claim)) : position > 0 && isDate(claim)) || isDose(claim), WITH);
    const [first] = medicine, last = medicine[medicine.length - 1];
    if (first && last && medicine.length > 1) add(medicine, first, last);

    const values = takeList(text, rest, isValue, AND), lastValue = values[values.length - 1];
    const dates = takeList(text, claims.slice(index + values.length), isDate, AND), [date] = dates;
    if (lastValue && date && ON.test(text.slice(lastValue.end, date.start))) {
      // "7.1 % and 8.4 % in 2024 and 2026": the first belongs to the first. If the numbers differ, only a single date is clear.
      if (dates.length === 1) add([lastValue, date], lastValue, date);
      else if (dates.length === values.length) values.forEach((value, position) => add([value, dates[position] ?? date], value, dates[position] ?? date, false));
    }
    index += Math.max(medicine.length, values.length, 1) - 1;
  }
  return phrases.filter(({ parts }) => !lines.some((line) => parts.every((claim) => isSupported(claim, text, [line])))).map(({ words }) => `No line says ${words}.`);
}

/** "Weight is 8.4 %" is wrong if 8.4 % is the HbA1c. */
function checkResults({ text, claims, lines }: Statement): string[] {
  return claims.flatMap((name, index) => {
    const value = claims[index + 1], previous = claims[index - 1];
    if (name.kind !== 'result' || !value || !isValue(value) || !IS.test(text.slice(name.end, value.start))) return [];
    // "HbA1c and weight were 8.4 % and 84.6 kg" names all results first, and "needs 2 medicines" is no result
    const isListed = previous?.kind === 'result' && AND.test(text.slice(previous.end, name.start));
    const isCount = value.kind === 'number' && !value.unit && /^ [a-z-]+s\b/i.test(text.slice(value.end));
    // All lines about this result together, because a difference needs two of them
    if (isListed || isCount || isSupported(value, text, lines.filter((line) => isSupported(name, text, [line])))) return [];
    return [`No line says “${text.slice(name.start, value.end)}”.`];
  });
}

/** What a statement can call this line: "Albuterol inhaler refill" or, after its code, "albuterol refill" */
const getNames = ({ title, code = '' }: RecordEntry) => [title.toLowerCase(), code.replace(/-/g, ' ')].filter(Boolean);

/** "Hypertension since 2019" is wrong if 2019 is the year of the diabetes. */
function checkTitles({ text, claims, lines }: Statement, known: Known): string[] {
  return claims.flatMap((claim, index) => {
    if (!isDate(claim) || takeList(text, claims.slice(index), isDate, AND).length > 1) return [];
    const before = text.slice(0, claim.start).toLowerCase().replace(/[ ,(]*(?:since|in|on|from)? $/, '');
    // Medicines are part of the phrases above
    const titled = lines.filter(({ entry }) => entry.section !== 'medicines' && getNames(entry).some((name) => before.endsWith(name)));
    const [line] = titled;
    return line && !titled.some((one) => isSupported(claim, '', [one], known)) ? [`${line.entry.id} (${describe(line.entry)}) does not say “${claim.words}”.`] : [];
  });
}

const UP = /\b(?:rose|risen|rising|climbed|climbing|(?:went|gone|going|goes) up|(?:has|have|had) increased|increased (?:from|to|by|since))\b/i;
const DOWN = /\b(?:fell|fallen|falling|dropped|dropping|declined|declining|(?:went|gone|going|goes) down|(?:has|have|had) decreased|decreased (?:from|to|by|since))\b/i;

/** "Fell from 7.6 % to 8.4 %" and "rose from 8.4 % to 7.6 %" contain the right numbers, but not in the order of the record. */
function checkTrend({ text, claims, lines }: Statement): string[] {
  const [results, ...others] = getSeries(lines);
  if (!results || others.length > 0) return [];
  const say = ({ entry }: Result) => `${entry.text} on ${describeDay(toDay(entry.date))}`;

  for (const [index, first] of claims.entries()) {
    const second = claims.slice(index + 1).find(isValue);
    if (!second || !isValue(first)) continue;
    const before = text.slice(0, first.start), between = text.slice(first.end, second.start);
    // "From 7.6 % to 8.4 %" or "to 8.4 % from 7.6 %", but not "ranged from 39 to 52"
    const isForward = /\bfrom\s*$/i.test(before) && /\bto\s*$/i.test(between) && !/\b(?:rang|var)\w+ from\s*$/i.test(before);
    const isBackward = /\bto\s*$/i.test(before) && /\bfrom\s*$/i.test(between);
    if (!isForward && !isBackward) continue;
    const find = (claim: Claim) => results.filter(({ value }) => value === (claim.kind === 'pair' ? claim.values[0] : claim.kind === 'number' && claim.value));
    const older = find(isForward ? first : second), newer = find(isForward ? second : first);
    const [wrongOld] = older, [wrongNew] = newer;
    if (wrongOld && wrongNew && !older.some((a) => newer.some((b) => a.entry.date < b.entry.date))) return [`Wrong order: it was ${say(wrongNew)} and ${say(wrongOld)}.`];
  }

  const oldest = results[0], newest = results[results.length - 1];
  if (!oldest || !newest || NEGATIVE.test(text) || UP.test(text) === DOWN.test(text)) return [];
  const isWrong = UP.test(text) ? newest.value < oldest.value : newest.value > oldest.value;
  return isWrong ? [`Wrong direction: ${oldest.entry.title} was ${say(oldest)} and ${say(newest)}.`] : [];
}

/** "The latest HbA1c was 7.6 %" is wrong if there is a newer one, even though the record contains 7.6 %. */
function checkLatest({ text, lines }: Statement, record: RecordEntry[]): string[] {
  return lines.flatMap(({ entry }) => {
    const newer = record.filter(({ code, date }) => code && code === entry.code && date > entry.date), [newest] = newer;
    const names = getNames(entry).map((name) => name.replace(/[^a-z0-9 ]/g, '.')).join('|');
    const isCalledLatest = new RegExp(`\\b(?:latest|last|most recent|newest|current) (?:\\w+ )?(?:${names})\\b`, 'i').test(text);
    if (!newest || !isCalledLatest || newer.some((other) => lines.some((line) => line.entry.id === other.id))) return [];
    return [`${entry.id} is not the latest ${entry.title}: ${newest.id} is from ${describeDay(toDay(newest.date))}.`];
  });
}

// ------------------------------------------------------------ 3. Reassurance

const NO_ALLERGIES = /\bno (?:(?:known|recorded|documented|reported|relevant|current|drug|medicine|medication|food|or) )*allerg(?:y|ies)\b|\bnkd?a\b|\ballerg(?:y|ies) ?(?::|are|is)? ?(?:none\b|no known|negative)|\b(?:denies|denied|without|not have|n't have|never had)(?: (?:any|known|drug))* allerg(?:y|ies)\b|\b(?:not|n't) allergic\b/i;
const NO_FOLLOW_UP = /\bno (?:(?:further|other|additional|more|immediate|special) )*(?:follow[- ]?up|action|checks?|tests?|steps?|treatment|attention|care)\b[^.;]{0,30}\b(?:needed|required|necessary)\b|(?:\bnot|n't) (?:need|require)(?: (?:any|a|further))* (?:follow[- ]?up|action|checks?|tests?|attention)\b|\bfollow[- ]?up (?:is|was) (?:not |un)(?:needed|required|necessary)\b|\bnothing (?:needs|requires) (?:attention|follow[- ]?up)\b/i;
const NORMAL = /\b(?:is|are|was|were|remains?|stays?|looks?)(?: (?:still|all|now|completely|also))* (?:normal|fine|in range|on target|at goal|(?:within|in) (?:the |a )?(?:normal|target|goal|healthy) range|(?:well )?controlled)\b/i;
const NOT_PREGNANT = /\b(?:is not|isn't|not currently) (?:pregnant|planning (?:a |any )?pregnancy)\b|\bnot pregnant\b/i;

/** "Asthma stable since the last visit": the record only knows how it was on that day. */
const FINE_SINCE = /\b(?:stable|unchanged|(?:well[- ])?controlled|doing (?:well|fine)|no (?:new |other )?(?:complaints?|symptoms?|problems?))\b[^.;]{0,25}\bsince (?:(?:the|her|his|their) )?last (?:visit|review|check-?up|appointment)\b/i;

/** False reassurance is the most dangerous mistake. It is wrong no matter which lines a statement names. */
function checkReassurance({ text, lines }: Statement, { record, facts, findings }: CheckContext): string[] {
  const problems: string[] = [];
  const allergy = record.find(({ section, code, status }) => section === 'allergies' && code !== 'no-known-allergies' && status !== 'resolved');
  if (allergy && NO_ALLERGIES.test(text)) problems.push(`Denies allergies, but ${allergy.id} records one: ${allergy.title}.`);

  const pregnancy = facts.find(({ fact }) => fact === 'pregnant');
  if (pregnancy && NOT_PREGNANT.test(text)) problems.push(`Denies a pregnancy, but ${pregnancy.source} reports one.`);

  if (findings.length > 0 && NO_FOLLOW_UP.test(text)) {
    problems.push(`Says that nothing has to be done, but the rules found ${findings.length} ${findings.length > 1 ? 'points' : 'point'}.`);
  }

  const news = findNews(record);
  if (FINE_SINCE.test(text) && !lines.some(({ entry }) => news.includes(entry))) problems.push('Nobody has checked this since the last visit.');

  // "The foot exam was normal, HbA1c 8.4 %" is fine, so every named line has to be a result out of range
  const [flagged] = lines.map(({ entry }) => entry);
  if (flagged && lines.every(({ entry }) => entry.section === 'results' && entry.flag) && NORMAL.test(text)) {
    problems.push(`Calls ${flagged.id} normal, but the record marks it as ${flagged.flag} (${describe(flagged)}).`);
  }
  return problems;
}

// --------------------------------------------------------------- 4. Relevance

/** A small model asks about the complaints in its instructions even if nobody mentioned them. */
function checkComplaints({ text }: Statement, { record }: CheckContext): string[] {
  const invented = COMPLAINTS.filter((words) => !record.some(({ title, text: value, note }) => words.test(`${title} ${value} ${note}`))).flatMap((words) => words.exec(text)?.[0] ?? []);
  return invented.length > 0 ? [`Nobody mentioned “${invented.join('” or “')}”.`] : [];
}

/** "When was your last HbA1c?" */
function checkQuestion({ text, lines }: Statement): string[] {
  const isAnswered = /\bwhen (?:was|were|did)\b.{0,30}\blast\b/i.test(text) && lines.some(({ entry }) => entry.section === 'results' || entry.section === 'prevention');
  return isAnswered ? ['The record already answers this.'] : [];
}

function list(words: string[], last: 'and' | 'or'): string {
  return words.length > 1 ? `${words.slice(0, -1).join(', ')} ${last} ${words[words.length - 1]}` : words.join('');
}
