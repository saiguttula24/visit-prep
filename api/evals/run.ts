// Lets the real AI prepare visits and grades the result. One visit uses about 1.5 % of the free daily amount.
//
//   npm run evals                      James and Grace, the two hardest
//   npm run evals -- maria daniel      only these
//   npm run evals -- --all             all six
//   npm run evals -- --all --save      also keeps every run without a mistake as the example on the website

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { prepareVisit } from '../src/agent/agent';
import { writeNeutralMessage } from '../src/agent/message';
import { createModel, isModelAvailable, type AskModel } from '../src/agent/model';
import type { Brief, Patient, Preparation } from '../src/contract';
import { CLINIC_DAY, getPatients, getRecord } from '../src/record';
import { checkRules, rules } from '../src/rules';
import { expected } from './expected';

const options = process.argv.slice(2);
const names = options.filter((option) => !option.startsWith('--'));
const wanted = options.includes('--all') ? Object.keys(expected) : names.length > 0 ? names : ['james', 'grace'];

const writtenByAi = ({ summary, changes, questions, message }: Brief) => [...summary, ...changes, ...questions, message];

/** Shows what every call to the AI was good for and what it cost */
function createTalkativeModel(): AskModel {
  const askModel = createModel();
  return async (...request) => {
    const reply = await askModel(...request), names = reply.toolCalls.map(({ function: { name } }) => name);
    console.log(`  > ${names.join(' + ') || 'only text'} (${reply.inputTokens} tokens read, ${Math.round(reply.units)} units)`);
    return reply;
  };
}

/** Everything that is wrong with a preparation, in plain words */
function grade(patient: Patient, { facts, brief }: Preparation): string[] {
  const { rules: wantedRules, facts: wantedFacts, wrongFacts, changes, questions, neverSays } = expected[patient.id]!;
  const found = facts.map(({ fact, value }) => [fact, value].filter(Boolean).join(' '));
  const findings = brief.attention.map(({ rule }) => rule);
  const join = (statements: { text: string }[]) => statements.map(({ text }) => text).join('\n');
  const text = join(writtenByAi(brief)), message = [new RegExp(patient.name.split(' ')[0]!), /January 4/, new RegExp(patient.time.replace(/^0/, '0?')), /medicine|medication/i];
  return [
    ...wantedFacts.filter((fact) => !found.includes(fact)).map((fact) => `did not read: ${fact}`),
    ...found.filter((fact) => wrongFacts.some((wrong) => wrong.test(fact))).map((fact) => `made up: ${fact}`),
    ...wantedRules.filter((rule) => !findings.includes(rule)).map((rule) => `missing finding: ${rule}`),
    ...findings.filter((rule) => !wantedRules.includes(rule)).map((rule) => `wrong finding: ${rule}`),
    ...changes.filter((pattern) => !pattern.test(join(brief.changes))).map((pattern) => `the changes do not mention ${pattern}`),
    ...questions.filter((pattern) => !pattern.test(join(brief.questions))).map((pattern) => `no question is about ${pattern}`),
    ...message.filter((pattern) => !pattern.test(brief.message.text)).map((pattern) => `the message does not say ${pattern}`),
    ...[...neverSays, /when (?:was|did).{0,30} last/i, /\bNEW\b/].flatMap((pattern) => pattern.exec(text)?.[0] ?? []).map((words) => `says "${words}"`),
    ...(brief.message.text === writeNeutralMessage(patient, CLINIC_DAY) ? ['wrote no message that passed the check'] : []),
  ];
}

async function run(): Promise<void> {
  if (!isModelAvailable()) throw new Error('Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN first, see .env.example');
  let total = 0, mistakes = 0;
  // One after the other, so the output can be read and the free model is not asked too much at once
  for (const patient of getPatients().filter(({ id }) => wanted.includes(id))) {
    const record = getRecord(patient.id), start = Date.now();
    console.log(`\n=== ${patient.name}`);
    const { preparation, calls, units } = await prepareVisit({
      patient, record, today: CLINIC_DAY, ruleCount: rules.length,
      checkRules: (facts) => checkRules({ patient, record, facts, today: CLINIC_DAY }),
      askModel: createTalkativeModel(),
      onStep: (step) => console.log(`  . ${step}`),
    });
    const wrong = grade(patient, preparation);
    const missed = preparation.facts.filter(({ wasMissed }) => wasMissed);
    total += units;
    mistakes += wrong.length;

    for (const { text, sources } of writtenByAi(preparation.brief)) console.log(`  ${text} [${sources.join(' ')}]`);
    for (const { text, reason } of preparation.removed) console.log(`  REMOVED ${text}\n          ${reason}`);
    // The keyword search has caught these, so they are no mistake of the whole. They tell how well the AI reads.
    for (const { fact, value = '' } of missed) console.log(`  MISSED BY THE AI ${fact} ${value}`);
    console.log(`  ${wrong.length === 0 ? 'NO MISTAKES' : wrong.map((mistake) => `MISTAKE ${mistake}`).join('\n  ')}`);
    console.log(`  ${calls} calls, ${Math.round(units)} units, ${((Date.now() - start) / 1000).toFixed(1)} s, ${preparation.model}`);

    save(join(__dirname, 'results'), patient.id, preparation);
    if (options.includes('--save') && wrong.length === 0) save(join(__dirname, '../src/recorded'), patient.id, preparation);
  }
  console.log(`\n${mistakes === 0 ? 'No mistakes' : `${mistakes} mistakes`}, ${Math.round(total)} units`);
  process.exitCode = mistakes === 0 ? 0 : 1;
}

function save(folder: string, patient: string, preparation: Preparation): void {
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, `${patient}.json`), `${JSON.stringify(preparation, null, 2)}\n`);
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
