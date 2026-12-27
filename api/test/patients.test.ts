import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { findProblems } from '../src/agent/check';
import { findMessageProblems } from '../src/agent/message';
import type { Fact } from '../src/contract';
import { CLINIC_DAY, getPatients, getRecord } from '../src/record';
import { recordings } from '../src/recorded';
import { checkRules, rules } from '../src/rules';
import { expected } from '../evals/expected';

/** 'takes-medicine ibuprofen' in the list of expected facts becomes the fact with the line that says it */
function readFacts(patient: string): Fact[] {
  const words: Record<string, RegExp> = { 'numb-or-tingling-feet': /tingling/, pregnant: /positive home pregnancy test/, tiredness: /tired/ };
  return (expected[patient]?.facts ?? []).map((name) => {
    const [fact, value] = name.split(' ') as [Fact['fact'], string?];
    const line = getRecord(patient).find(({ section, note = '' }) => (section === 'documents' || !value) && (value ? note.includes(value) : words[fact]?.test(note)));
    assert.ok(line, `nothing in the record of ${patient} says ${name}`);
    return { fact, value, source: line.id };
  });
}

describe('the six patients', () => {
  for (const patient of getPatients()) {
    it(`have exactly the hidden problems of docs/patients.md: ${patient.id}`, () => {
      const findings = checkRules({ patient, record: getRecord(patient.id), facts: readFacts(patient.id), today: CLINIC_DAY });
      assert.deepEqual(findings.map(({ rule }) => rule).sort(), [...(expected[patient.id]?.rules ?? [])].sort());
      const ids = new Set(getRecord(patient.id).map(({ id }) => id));
      for (const { sources } of findings) for (const source of sources) assert.ok(ids.has(source));
    });
  }

  it('lose the problems that only free text mentions when the AI reads nothing', () => {
    const james = getPatients().find(({ id }) => id === 'james')!;
    const found = checkRules({ patient: james, record: getRecord('james'), facts: [], today: CLINIC_DAY }).map(({ rule }) => rule);
    assert.deepEqual(found, ['kidney-function-falling', 'hemoglobin-falling']);
  });

  it('need every rule at least once', () => {
    const used = new Set(Object.values(expected).flatMap((patient) => patient.rules));
    assert.deepEqual(rules.map(({ id }) => id).filter((id) => !used.has(id)), []);
  });
});

// Visitors see these when the free amount of the AI is used up. After a change of a rule or a record: npm run evals -- --all --save
describe('the recorded preparations', () => {
  for (const patient of getPatients()) {
    it(`fit the rules and the record of today: ${patient.id}`, () => {
      const recording = recordings[patient.id], record = getRecord(patient.id);
      assert.ok(recording, 'nothing recorded yet');
      const { facts, brief: { attention, summary, changes, questions, message } } = recording;
      const findings = checkRules({ patient, record, facts, today: CLINIC_DAY });
      assert.deepEqual(attention, JSON.parse(JSON.stringify(findings)));

      const context = { patient, record, today: CLINIC_DAY, facts, findings, read: new Set(record.map(({ id }) => id)) };
      for (const statement of [...summary, ...changes]) assert.deepEqual(findProblems(statement, context), [], statement.text);
      for (const question of questions) assert.deepEqual(findProblems(question, context, question.sources.length > 0), [], question.text);
      assert.deepEqual(findMessageProblems(message, context), []);
    });
  }
});
