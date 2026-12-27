import type { ChartNote, LineGroup, RecordEntry } from '../contract';

const GROUPS: LineGroup[] = ['summary', 'changes', 'attention', 'questions', 'message'];
/** Something can be missing in the record, and the message can be a plain greeting. Neither has to have a source. */
const WITHOUT_SOURCES: LineGroup[] = ['attention', 'questions', 'message'];
const MAX_LINES = 40;
const MAX_LENGTH = 1000;

export type ChartLines = ChartNote['lines'];

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

/** Checks what a visitor wants to save. Returns the lines without anything else that was sent along, or what is wrong with them. */
export function readChartLines(body: unknown, record: RecordEntry[]): { lines: ChartLines } | { problem: string } {
  const sent = isObject(body) ? body.lines : undefined;
  if (!Array.isArray(sent)) return { problem: 'Send JSON with a list called "lines".' };
  if (sent.length === 0) return { problem: 'Approve at least one line before you save.' };
  if (sent.length > MAX_LINES) return { problem: `A note can have up to ${MAX_LINES} lines.` };

  const ids = new Set(record.map(({ id }) => id));
  const lines: ChartLines = [];
  for (const [index, line] of sent.entries()) {
    const reject = (problem: string) => ({ problem: `Line ${index + 1}: ${problem}` });
    if (!isObject(line)) return reject('it has to be an object.');
    const { group, text, sources, edited } = line;
    const known = GROUPS.find((name) => name === group);
    if (!known) return reject(`the group has to be one of ${GROUPS.join(', ')}.`);
    if (typeof text !== 'string' || !text.trim()) return reject('the text is missing.');
    if (text.trim().length > MAX_LENGTH) return reject(`the text can have up to ${MAX_LENGTH} characters.`);
    if (!Array.isArray(sources) || !sources.every((id): id is string => typeof id === 'string' && ids.has(id))) return reject('the sources have to be lines of this record.');
    if (sources.length === 0 && !WITHOUT_SOURCES.includes(known)) return reject('it needs at least one source.');
    if (typeof edited !== 'boolean') return reject('"edited" has to be true or false.');
    lines.push({ group: known, text: text.trim(), sources: [...new Set(sources)], edited });
  }
  return { lines };
}
