import type { Fact, FactName, Patient, RecordEntry } from '../contract';
import { addDays, addMonths, ageOn } from './dates';
import { isFreeText, prove, textOf, type ProvenFact } from './facts';
import { isIn, type MedicineGroup } from './medicines';

export interface RuleInput {
  patient: Patient;
  record: RecordEntry[];
  /** What the AI read in notes and letters. Facts with an unknown source do not count. */
  facts: Fact[];
  /** The clinic day, YYYY-MM-DD */
  today: string;
}

/** A result with a number */
export type Measured = RecordEntry & { value: number };

export interface Medicine {
  /** Generic name in lower case */
  name: string;
  line: RecordEntry;
  /** Only the medicine list is certain. A note or letter can tell what else somebody takes, or what is planned. */
  from: 'list' | 'note' | 'plan';
}

const amounts: Record<string, number> = { a: 1, one: 1, two: 2, three: 3, four: 4, six: 6, twelve: 12 };

/** Lines from the same day stay in the order of the record */
const newestFirst = (a: RecordEntry, b: RecordEntry) => (a.date === b.date ? 0 : a.date < b.date ? 1 : -1);

/** The record, ready for the questions that the rules ask */
export class Chart {
  readonly today: string;
  readonly age: number;
  readonly sex: Patient['sex'];
  /** Newest first */
  private readonly lines: RecordEntry[];
  private readonly facts: ProvenFact[];

  constructor({ patient, record, facts, today }: RuleInput) {
    this.today = today;
    this.age = ageOn(today, patient.birthDate);
    this.sex = patient.sex;
    // What has a date after today is planned and has not happened yet
    this.lines = record.filter(({ date }) => date <= today).sort(newestFirst);
    this.facts = prove(facts, this.lines, today);
  }

  /** All lines with one of these codes, newest first */
  all(...codes: string[]): RecordEntry[] {
    return this.lines.filter(({ code }) => code !== undefined && codes.includes(code));
  }

  latest(...codes: string[]): RecordEntry | undefined {
    return this.all(...codes)[0];
  }

  /** Results that have a number, newest first */
  measured(code: string): Measured[] {
    return this.all(code).filter((line): line is Measured => line.value !== undefined);
  }

  /** Refills of all medicines from this group, newest first */
  refills(group: MedicineGroup): RecordEntry[] {
    return this.lines.filter(({ code = '' }) => code.endsWith('-refill') && isIn(group, code));
  }

  isInPastYear({ date }: RecordEntry): boolean {
    return date >= addMonths(this.today, -12);
  }

  /** A problem that the patient still has */
  problem(code: string): RecordEntry | undefined {
    return this.all(code).find(({ status }) => status !== 'resolved');
  }

  /** Without allergies that a test has ruled out since */
  allergies(): RecordEntry[] {
    return this.lines.filter(({ section, code, status }) => section === 'allergies' && code !== 'no-known-allergies' && status !== 'resolved');
  }

  notes(): RecordEntry[] {
    return this.lines.filter(isFreeText);
  }

  /** The newest line that proves this fact */
  fact(name: FactName): RecordEntry | undefined {
    return this.facts.filter(({ fact }) => fact === name).map(({ line }) => line).sort(newestFirst)[0];
  }

  /** What the patient takes or is about to take, each medicine once. The list counts more than a note. */
  medicines(group?: MedicineGroup): Medicine[] {
    const listed = this.lines.flatMap((line): Medicine[] => {
      const { section, code = '', status = 'active' } = line;
      return section === 'medicines' && status === 'active' && code && !code.endsWith('-refill') ? [{ name: code, line, from: 'list' }] : [];
    });
    const read = (name: FactName, from: Medicine['from']) =>
      this.facts.flatMap(({ fact, line, medicine }): Medicine[] => (fact === name && medicine ? [{ name: medicine, line, from }] : []));
    return [...listed, ...read('takes-medicine', 'note'), ...read('planned-medicine', 'plan')]
      .filter(({ name }, index, all) => all.findIndex((other) => other.name === name) === index)
      .filter(({ name }) => !group || isIn(group, name));
  }

  /** 'Plan: repeat kidney tests in 3 months' in a note leads to the day three months after that visit */
  plannedRepeat(test: RegExp, since: string): { date: string; line: RecordEntry } | undefined {
    for (const line of this.notes()) {
      if (line.date < since) break;
      for (const sentence of textOf(line).toLowerCase().split(/[.\n]/)) {
        const [, count = '', unit] = /\bin (\w+) (day|week|month)s?\b/.exec(sentence) ?? [];
        const amount = Number(count) || amounts[count];
        if (!amount || !test.test(sentence) || !/\b(?:repeat|recheck|again)\b/.test(sentence)) continue;
        return { line, date: unit === 'month' ? addMonths(line.date, amount) : addDays(line.date, unit === 'week' ? amount * 7 : amount) };
      }
    }
    return undefined;
  }
}
