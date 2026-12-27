import type { RecordEntry } from '../contract';
import type { Medicine } from './chart';
import { inWords } from './dates';

const listFormat = new Intl.ListFormat('en-US');

/** 'a', 'a and b', 'a, b, and c' */
export const join = (parts: string[]) => listFormat.format(parts);

export const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const kinds: Record<string, string> = {
  'copd-flare-up': 'urgent care visit on',
  letter: 'letter of',
  'phone-call': 'phone call on',
  'urgent-care': 'urgent care visit on',
  visit: 'visit on',
};

/** 'letter of December 19, 2026' */
export const nameOf = ({ code = '', date }: RecordEntry) => `${kinds[code] ?? 'note of'} ${inWords(date)}`;

/** 'Letter from a dental office' comes from 'the dental office' */
export function senderOf({ title }: RecordEntry): string | undefined {
  const [, sender] = /^Letter from (?:an? |the )?(.+)$/.exec(title) ?? [];
  return sender && `the ${sender}`;
}

/** 'apixaban and ibuprofen (letter of December 19, 2026)': says where a medicine comes from if it is not on the list */
export function describe(medicines: Medicine[]): string {
  return join(
    medicines.map(({ name, line, from }) => (from === 'list' ? name : `${name} (${from === 'plan' ? 'planned, ' : ''}${nameOf(line)})`)),
  );
}
