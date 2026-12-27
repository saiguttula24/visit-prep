import type { RecordEntry } from '../../../api/src/contract';
import { explainIds, findPassage, formatStart, keepUnits, nameSource, nameSources } from './format';

const entry = (changes: Partial<RecordEntry>): RecordEntry => ({ id: 'R1', section: 'results', date: '2026-07-15', title: 'eGFR', text: '39 mL/min', resource: 'Observation/x', ...changes });

describe('findPassage', () => {
  const note = 'Confirms the appointment on January 4. Says the knee still hurts. Mentions that he has been more tired than usual for about two weeks. Blood pressure 138.5 at home. No other complaints.';

  it('finds the sentence a statement is about', () => {
    expect(findPassage(note, 'He has been more tired than usual for two weeks.')[1].trim()).toBe('Mentions that he has been more tired than usual for about two weeks.');
  });

  it('does not end a sentence inside a number', () => {
    expect(findPassage(note, 'His blood pressure at home was 138.5.')[1].trim()).toBe('Blood pressure 138.5 at home.');
  });

  it('never loses or repeats a part of the note', () => {
    for (const statement of ['tired', 'the knee hurts', 'nothing in common', '']) expect(findPassage(note, statement).join('')).toBe(note);
  });

  it('marks nothing when no word matches', () => {
    expect(findPassage(note, 'Colonoscopy overdue')).toEqual([note, '', '']);
  });
});

describe('nameSource', () => {
  it('adds the date only where it tells sources apart', () => {
    expect(nameSource(entry({}))).toBe('eGFR, Jul 15, 2026');
    expect(nameSource(entry({ section: 'medicines', title: 'Apixaban 5 mg' }))).toBe('Apixaban 5 mg');
    expect(nameSource(entry({ section: 'medicines', title: 'Refill of albuterol' }))).toBe('Refill of albuterol, Jul 15, 2026');
  });
});

it('names several values of the same test only once', () => {
  const names = nameSources([entry({}), entry({ id: 'R2', date: '2026-01-20' }), entry({ id: 'R3', title: 'Hemoglobin' })]);
  expect(names.map(({ name }) => name)).toEqual(['eGFR, Jul 15, 2026', 'Jan 20, 2026', 'Hemoglobin, Jul 15, 2026']);
  expect(names[1].label).toBe('eGFR, Jan 20, 2026');
});

it('explains why a statement was left out without the ids of lines', () => {
  const entries = new Map([['R12', entry({ id: 'R12' })]]);
  expect(explainIds('“9.3 %” is not in R9 (HbA1c 8.4 %, May 28, 2026), but in R12.', entries)).toBe('“9.3 %” is not in “HbA1c 8.4 %, May 28, 2026”, but in “eGFR, Jul 15, 2026”.');
  expect(explainIds('R77 does not exist in this record.', entries)).toBe('R77 does not exist in this record.');
});

it('keeps a number and its unit on one line', () => {
  expect(keepUnits('Metformin 1000 mg twice a day')).toBe('Metformin 1000\u00a0mg twice a day');
});

it('does not claim a month that the record does not know', () => {
  expect(formatStart('2016-01-01')).toBe('2016');
  expect(formatStart('2018-06-01')).toBe('Jun 2018');
});
