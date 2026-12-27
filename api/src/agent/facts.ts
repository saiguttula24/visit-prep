import type { Fact, FactName, RecordEntry } from '../contract';
import { isFreeText, prove } from '../rules/facts';
import { MEDICINE, toGenericName } from './medicines';
import { findLastVisit } from './support';

// What only free text says. The AI finds it, but the line it names has to say it: a warning about something that nobody
// said would be as bad as a missing one. The rules decide what counts (see rules/facts.ts), so the AI hears the same answer.

export const FACTS: Record<FactName, string> = {
  pregnant: 'pregnancy or positive pregnancy test',
  'numb-or-tingling-feet': 'numb or tingling feet',
  tiredness: 'more tired than usual',
  'takes-medicine': 'takes a medicine that is not in the medicine list, or got it prescribed somewhere else',
  'planned-medicine': 'somebody plans to give this medicine',
};

export const isMedicineFact = (fact: FactName) => fact === 'takes-medicine' || fact === 'planned-medicine';

/** "Ibuprofen 600 mg" becomes "ibuprofen", the name that the rules look for. */
export function readMedicineName(value: string): string {
  const [name] = new RegExp(`\\b${MEDICINE}\\b`, 'i').exec(value) ?? [];
  return name ? toGenericName(name) : value.toLowerCase().replace(/\s*\d.*$/, '').trim();
}

export interface FactContext {
  record: RecordEntry[];
  /** Ids of the lines that the AI has read */
  read: ReadonlySet<string>;
  /** The clinic day, YYYY-MM-DD */
  today: string;
}

/** "Prednisone and an antibiotic": the second one is no name that a rule could look for. */
const GROUPS_OF_MEDICINES = /^(?:an? )?(?:antibiotics?|steroids?|pain ?killers?|inhalers?|medicines?|medications?|tablets?|pills?|vaccines?)$/i;

const findListed = (medicine: string | undefined, record: RecordEntry[]) =>
  record.find(({ section, status, title, code }) => !!medicine && section === 'medicines' && status === 'active' && `${title} ${code}`.toLowerCase().includes(medicine));

/** Why the record does not say this, or undefined if it does */
export function findFactProblem({ fact, value = '', source }: Fact, { record, read, today }: FactContext): string | undefined {
  const line = record.find(({ id }) => id === source);
  if (!line || !read.has(source)) return `${source || 'The source'} is not a line you have read.`;
  if (!isFreeText(line)) return `${source} is not a note or letter. The rules know this line already.`;
  const isProven = prove([{ fact, value, source }], record, today).length > 0;
  if (!isMedicineFact(fact)) return isProven ? undefined : `${source} does not say this.`;

  if (!value || GROUPS_OF_MEDICINES.test(value)) return 'The name of the medicine is missing.';
  const listed = findListed(value, record);
  if (fact === 'takes-medicine' && listed) return `${value} is in the medicine list already (${listed.id}).`;
  return isProven ? undefined : `${source} does not say this about ${value}.`;
}

const PLANNED = /\b(?:will|plan(?:s|ned|ning)?|going to|scheduled|before (?:the|a|her|his) (?:procedure|operation|surgery|treatment))\b/i;

/** "Will take amoxicillin" is a plan, no matter what the AI made of it. The sentence that names the medicine decides. */
export function settlePlan(fact: Fact, record: RecordEntry[]): Fact {
  const line = record.find(({ id }) => id === fact.source);
  if (!line || !isMedicineFact(fact.fact)) return fact;
  const named = readMedicines(line).find(({ value }) => value === fact.value);
  return named ? { ...fact, fact: named.fact } : fact;
}

/** The medicines in a letter, each with the sentence that decides whether somebody takes them or is about to */
const readMedicines = ({ id, note = '' }: RecordEntry) => (note.match(/[^.!?\n]+/g) ?? []).flatMap((sentence) =>
  (sentence.match(new RegExp(`\\b${MEDICINE}\\b`, 'gi')) ?? []).map((name): Fact => ({
    fact: PLANNED.test(sentence) ? 'planned-medicine' : 'takes-medicine', value: toGenericName(name), source: id,
  })));

/**
 * What the AI missed. A missed fact is a missing warning, and nobody would notice. So a search for keywords goes over everything
 * from the last visit on. It may find a little too much, but a person looks at every warning anyway.
 */
export function findMissed(known: Fact[], context: FactContext): Fact[] {
  const { record } = context, lastVisit = findLastVisit(record) ?? '';
  const found = record.filter((line) => isFreeText(line) && line.date >= lastVisit).flatMap((line) => [
    ...(Object.keys(FACTS) as FactName[]).filter((fact) => !isMedicineFact(fact)).map((fact): Fact => ({ fact, source: line.id })),
    // Only in letters: what the practice itself prescribed for a few days is no surprise
    ...(line.section === 'documents' ? readMedicines(line) : []),
  ]);
  const missed: Fact[] = [];
  for (const fact of found) {
    const isKnown = [...known, ...missed].some((other) => (fact.value ? other.value === fact.value : other.fact === fact.fact));
    if (!isKnown && !findListed(fact.value, record) && !findFactProblem(fact, context)) missed.push({ ...fact, wasMissed: true });
  }
  return missed;
}

/** "Found in a letter: amoxicillin is planned" */
export function describeFact({ fact, value, source, wasMissed }: Fact, record: RecordEntry[]): string {
  const line = record.find(({ id }) => id === source), place = line?.section === 'documents' ? 'letter' : 'note';
  const what: Record<FactName, string> = {
    pregnant: /pregnancy test/i.test(line?.note ?? '') ? 'positive pregnancy test' : 'a pregnancy',
    'numb-or-tingling-feet': 'numb or tingling feet',
    tiredness: 'more tired than usual',
    'takes-medicine': `${value}, which is not in the medicine list`,
    'planned-medicine': `${value} is planned`,
  };
  return `${wasMissed ? `The AI missed this in a ${place}, the keyword search found it` : `Found in a ${place}`}: ${what[fact]}`;
}
