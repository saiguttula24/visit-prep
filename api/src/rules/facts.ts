import type { Fact, FactName, RecordEntry } from '../contract';
import { addMonths } from './dates';
import { namesOf, readMedicines } from './medicines';

/** A fact with the line that really says it */
export interface ProvenFact {
  fact: FactName;
  line: RecordEntry;
  /** Generic name, for the two medicine facts */
  medicine?: string;
}

// How notes and letters say it. The patterns must match whole words, or 'phone number' would mean 'numb'.
const PREGNANT = 'pregnan\\w*|expecting a (?:baby|child)';
const NUMB_OR_TINGLING = 'numb(?:ness)?|tingl\\w*|prickl\\w*|burning|pins and needles|paresthesias?';
const TIRED = 'tired\\w*|fatigued?|exhaust(?:ed|ion|ing)|worn out|(?:no|low|little) energy|letharg\\w*';

const NOT = "no|not|never|denies|denied|\\w+n['’]t";
const NOT_THERE = `${NOT}|without|negative|prevent\\w*`;
// 'Without' is missing on purpose: who 'cannot sleep without ibuprofen' takes it. So does who 'did not stop' it.
const NOT_TAKEN = `${NOT}|instead of|allergic to|(?<!\\b(?:not|never)\\s|n['’]t\\s)(?:avoid|stop)\\w*`;
// Small words that keep a denial going, as in 'not planning a pregnancy' or 'avoid painkillers such as ibuprofen'.
// Every other word ends it: 'did not improve with ibuprofen' still means that somebody takes ibuprofen.
const GOES_ON =
  'a|an|the|any|all|more|other|her|his|their|to|of|for|or|and|like|such|as|be|been|become|get|yet|longer|currently|want|plans|planning|' +
  'trying|take|taking|taken|took|use|used|using|home|pain(?= (?:or|and|med))|painkillers?|nsaids?|medicines?|medications?';

export const isFreeText = ({ section }: RecordEntry) => section === 'visits' || section === 'documents';

export const textOf = ({ title, text, note = '' }: RecordEntry) => [title, text, note].join('\n');

/**
 * Drops every fact that its source does not support, because an AI can misread a note or make something up.
 * The source must be a note or letter of this record that says it, in whatever words.
 */
export function prove(facts: Fact[], record: RecordEntry[], today: string): ProvenFact[] {
  return facts.flatMap(({ fact, value = '', source }): ProvenFact[] => {
    const line = record.find((entry) => entry.id === source && isFreeText(entry));
    if (!line) return [];
    switch (fact) {
      case 'takes-medicine':
      case 'planned-medicine':
        return readMedicines(value)
          .filter((medicine) => says(line, namesOf(medicine).join('|'), NOT_TAKEN))
          .map((medicine) => ({ fact, line, medicine }));
      case 'pregnant':
        // After ten months a pregnancy is over, so an old note says nothing about today
        return says(line, PREGNANT, NOT_THERE) && addMonths(line.date, 10) >= today ? [{ fact, line }] : [];
      case 'numb-or-tingling-feet':
        return says(line, NUMB_OR_TINGLING, NOT_THERE) && /\b(?:feet|foot|toes?|soles?)\b/i.test(textOf(line)) ? [{ fact, line }] : [];
      case 'tiredness':
        return says(line, TIRED, NOT_THERE) ? [{ fact, line }] : [];
      default:
        return [];
    }
  });
}

/** Cuts out what the line denies, then looks whether the thing is still mentioned */
function says(line: RecordEntry, thing: string, not: string): boolean {
  const before = `\\b(?:${not})(?:[\\s,]+(?:${GOES_ON}|${thing}))*[\\s,]+(?:${thing})\\b`;
  const after =
    `\\b(?:${thing})\\s+` +
    '(?:(?:was|were|is|has been)\\s+stopped|(?:is\\s+)?not planned|tests?\\s+(?:(?:was|were|is|came back)\\s+)?negative)\\b';
  const rest = textOf(line).replace(new RegExp(`${before}|${after}`, 'gi'), ' ');
  return new RegExp(`\\b(?:${thing})\\b`, 'i').test(rest);
}
