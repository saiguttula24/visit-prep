// Plays the AI without any AI, so that nobody uses up the free daily amount while working on the website or the agent.
// It understands the same "chat completions" format, picks facts out of the notes by keywords and writes only what stands in the record.
//
//   npx tsx scripts/stand-in.ts                      and AI_API_URL=http://localhost:8788/v1 AI_MODEL=stand-in for the API
//   STAND_IN=wrong npx tsx scripts/stand-in.ts       writes two wrong statements first and corrects them when they come back
//   STAND_IN=stubborn npx tsx scripts/stand-in.ts    insists on them, so they are removed
//   STAND_IN=used-up npx tsx scripts/stand-in.ts     answers as if the free amount for today was gone
import { createServer, type Server } from 'node:http';
import type { Fact } from '../src/contract';
import type { ChatMessage } from '../src/agent/model';

export type Mode = 'right' | 'wrong' | 'stubborn' | 'used-up';

interface Line {
  id: string;
  section: string;
  date: string;
  words: string;
  note: string;
}

interface Statement {
  text: string;
  sources: string[];
}

interface Brief {
  summary: Statement[];
  changes: Statement[];
  questions: Statement[];
  message?: Statement;
}

/** The record as it stands in the conversation. The stand-in sees no more than a real AI. */
function readRecord(messages: ChatMessage[]): Line[] {
  const lines: Line[] = [];
  let section = '';
  for (const row of messages.filter(({ role }) => role === 'tool').flatMap(({ content }) => content.split('\n'))) {
    const [, heading] = /^## (\w+)/.exec(row) ?? [];
    const [, id, date = '', words] = /^(R\d+) (?:(\d{4}[-\d]*) )?(?:NEW )?(.+)$/.exec(row) ?? [];
    const [, note] = /^<note>(.*)<\/note>$/.exec(row) ?? [];
    const last = lines[lines.length - 1];
    if (heading) section = heading;
    else if (id && words) lines.push({ id, section, date, words: words.replace(/ \([^()]*\)$/, ''), note: '' });
    else if (note && last) last.note = note;
  }
  return lines;
}

const KEYWORDS: [fact: Fact['fact'], pattern: RegExp][] = [
  ['pregnant', /positive (?:home )?pregnancy test/i],
  ['numb-or-tingling-feet', /(?:tingling|numb)[^.]*feet/i],
  ['tiredness', /tired/i],
  ['takes-medicine', /prescribed (\w+)/i],
  ['planned-medicine', /will take (\w+)/i],
];

const findFacts = (lines: Line[]) => lines.flatMap(({ id, note }) => KEYWORDS.flatMap(([fact, pattern]): Fact[] => {
  const match = pattern.exec(note);
  return match ? [{ fact, ...(match[1] && { value: match[1] }), source: id }] : [];
}));

const join = (words: string[]) => (words.length > 1 ? `${words.slice(0, -1).join('; ')}; and ${words[words.length - 1]}` : words.join(''));
const state = (text: string, lines: Line[]): Statement => ({ text, sources: lines.map(({ id }) => id) });

function writeBrief(introduction: string, lines: Line[]): Brief {
  const [, name = 'The patient', age] = /Patient: ([^,]+), \w+, (\d+) years/.exec(introduction) ?? [];
  const [, appointment] = /Appointment: (.+?)\. Reason/.exec(introduction) ?? [];
  const [, lastVisit = ''] = /Last visit: ([\d-]+)/.exec(introduction) ?? [];
  const inSection = (...sections: string[]) => lines.filter(({ section }) => sections.includes(section));
  const problems = inSection('problems').filter(({ words }) => !/^Smoking/.test(words));
  const medicines = inSection('medicines').filter(({ words }) => !/refill/i.test(words));
  const results = inSection('results').slice(0, 1);
  const notes = inSection('visits', 'documents').filter(({ date }) => date > lastVisit);
  const visit = lines.filter(({ section, date }) => section === 'visits' && date === lastVisit).slice(0, 1);
  return {
    summary: [
      problems.length > 0
        ? state(`${name} is ${age} years old. On record: ${join(problems.map(({ words }) => words))}.`, problems)
        : state(`${name} is ${age} years old. No lasting problems are on record.`, lines.slice(0, 1)),
      ...(medicines.length > 0 ? [state(`Medicines: ${join(medicines.map(({ words }) => words))}.`, medicines)] : []),
      ...results.map((line) => state(`The newest result is ${line.words} from ${line.date}.`, [line])),
    ],
    changes: [...notes, ...inSection('prevention').filter(({ date }) => date > lastVisit)].slice(0, 4).map((line) => state(`${line.date}: ${line.words}.`, [line])),
    questions: [
      ...[...notes, ...visit].slice(0, 2).map((line) => state(`What has changed since ${line.date}? That day the record says: ${line.words}.`, [line])),
      state('Do you take anything that is not in your medicine list, also without a prescription?', [...medicines, ...inSection('allergies')].slice(0, 1)),
    ],
    message: state(`Hello ${name.split(' ')[0]}, we look forward to seeing you on ${appointment}. Please bring all the medicines you take and write down your questions.`, []),
  };
}

/** One wrong number and one dangerous sentence, to show that the check finds both */
function writeMistakes(lines: Line[]): Statement[] {
  const result = lines.find(({ section }) => section === 'results'), allergy = lines.find(({ section }) => section === 'allergies');
  return [
    // The number after the name: "HbA1c 8.4 %" becomes "HbA1c 11.4 %"
    ...(result ? [state(`Now ${result.words.replace(/(?<= )\d+/, (number) => String(Number(number) + 3))}.`, [result])] : []),
    ...(allergy ? [state('The patient has no known allergies, and no follow-up is needed.', [allergy])] : []),
  ];
}

/** Finds out from the conversation what comes next, just like a real AI. */
export function answer(messages: ChatMessage[], mode: Mode = 'right'): { name: string; args: object } {
  const wasCalled = (name: string) => messages.some(({ tool_calls = [] }) => tool_calls.some((call) => call.function.name === name));
  if (!wasCalled('read_record')) return { name: 'read_record', args: { sections: ['problems', 'medicines', 'allergies', 'results', 'prevention', 'visits', 'documents'] } };

  const lines = readRecord(messages);
  if (!wasCalled('check_rules')) return { name: 'check_rules', args: { facts: findFacts(lines) } };

  const brief = writeBrief(messages.find(({ role }) => role === 'user')?.content ?? '', lines);
  if (!wasCalled('write_brief')) {
    return { name: 'write_brief', args: mode === 'right' ? brief : { ...brief, summary: [...brief.summary.slice(0, 2), ...writeMistakes(lines)] } };
  }
  const corrected: Brief = { summary: mode === 'stubborn' ? writeMistakes(lines) : brief.summary.slice(2), changes: [], questions: [] };
  return { name: 'write_brief', args: corrected };
}

export function createStandIn(mode: Mode = 'right', delay = 0): Server {
  return createServer(async (request, response) => {
    const send = (status: number, body: object) => response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
    try {
      if (request.method !== 'POST' || !request.url?.endsWith('/chat/completions')) return send(404, { errors: [{ message: 'Only /v1/chat/completions exists' }] });
      let text = '';
      for await (const part of request) text += part;
      const { messages } = JSON.parse(text) as { messages: ChatMessage[] };
      await new Promise((resolve) => setTimeout(resolve, delay));
      if (mode === 'used-up') return send(429, { errors: [{ code: 4006, message: 'You have used up your daily free allocation' }] });

      const { name, args } = answer(messages, mode);
      const call = { id: `call_${messages.length}`, type: 'function', function: { name, arguments: JSON.stringify(args) } };
      return send(200, {
        object: 'chat.completion', model: 'stand-in',
        choices: [{ index: 0, finish_reason: 'tool_calls', message: { role: 'assistant', content: '', tool_calls: [call] } }],
        // It costs nothing, so it does not count towards the daily limit either.
        usage: { prompt_tokens: 0, completion_tokens: 0 },
      });
    } catch (error) {
      return send(400, { errors: [{ message: error instanceof Error ? error.message : 'Invalid request' }] });
    }
  });
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 8788, mode = (process.env.STAND_IN ?? 'right') as Mode;
  createStandIn(mode, Number(process.env.STAND_IN_DELAY ?? 700)).listen(port, () => {
    console.log(`The stand-in for the AI (${mode}) listens on http://localhost:${port}/v1`);
  });
}
