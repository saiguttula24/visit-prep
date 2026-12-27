import type { RecordEntry } from '../../../api/src/contract';

const DAY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const MONTH = new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });

export const formatDate = (date: string) => DAY.format(new Date(date));
/** Often a record only knows the year when something began. It then says January 1. */
export const formatStart = (date: string) => (date.endsWith('-01-01') ? date.slice(0, 4) : MONTH.format(new Date(date)));

/** A dose or a value never breaks between the number and its unit. */
export const keepUnits = (text: string) => text.replace(/(\d) (?=(?:mg|mcg|mL|mmHg|mmol|g\/dL|%))/g, '$1\u00a0');

/** How a source is named next to a statement */
export function nameSource({ section, title, date }: RecordEntry): string {
  const lasts = section === 'problems' || section === 'medicines' || section === 'allergies';
  return lasts && !title.startsWith('Refill') ? title : `${title}, ${formatDate(date)}`;
}

/** The sources of a line. Several values of the same test are named once: 'HbA1c, May 28, 2026', then only 'Jun 9, 2025'. */
export function nameSources(entries: RecordEntry[]): { id: string; name: string; label: string }[] {
  return entries.map((entry, index) => {
    const label = nameSource(entry), isRepeated = entry.title === entries[index - 1]?.title;
    return { id: entry.id, label, name: isRepeated ? formatDate(entry.date) : label };
  });
}

/** The check talks about lines as 'R9' or 'R9 (HbA1c 8.4 %, May 28, 2026)'. People only know their names. */
export const explainIds = (text: string, entries: ReadonlyMap<string, RecordEntry>) => text
  .replace(/\bR\d+ \(([^()]+(?:\([^()]*\)[^()]*)*)\)/g, '“$1”')
  .replace(/\bR\d+\b/g, (id) => (entries.has(id) ? `“${nameSource(entries.get(id)!)}”` : id));

/** Words that say nothing about the subject of a sentence */
const COMMON = new Set('about after also because been before being from have that their them then there they this until were what when whether which while will with your'.split(' '));

/**
 * The words of a text and how much each one says: long words more than short ones, numbers a lot.
 * 'tired' and 'tiredness' count as the same word because they begin with the same five letters.
 */
function weighWords(text: string): Map<string, number> {
  const words = text.toLowerCase().match(/[a-z]{4,}|\d+(?:\.\d+)?/g) ?? [];
  return new Map(words.filter((word) => !COMMON.has(word)).map((word) => [word.slice(0, /^\d/.test(word) ? undefined : 5), /^\d/.test(word) ? 6 : word.length]));
}

/**
 * The sentence of a note that a statement most likely refers to, so that not the whole note gets marked.
 * Returns the note in three pieces: before, the sentence, after.
 */
export function findPassage(note: string, statement: string): [string, string, string] {
  // A sentence ends before a space or a new line. '8.4 %' has a point as well, but goes on.
  const sentences = note.match(/[^.!?\n]+(?:[.!?](?!\s|$)[^.!?\n]*)*[.!?]*|\s+/g) ?? [note];
  const wanted = weighWords(statement);
  const scores = sentences.map((sentence) => [...weighWords(sentence)].reduce((sum, [word, weight]) => sum + (wanted.has(word) ? weight : 0), 0));
  const best = scores.indexOf(Math.max(...scores));
  if (!scores[best]) return [note, '', ''];
  const space = sentences[best].length - sentences[best].trimStart().length;
  return [sentences.slice(0, best).join('') + sentences[best].slice(0, space), sentences[best].slice(space), sentences.slice(best + 1).join('')];
}
