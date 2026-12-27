import { textOf } from './facts';
import type { Rule } from './rule';
import { capitalize, join, nameOf } from './text';

// Real letters say 'please ignore my last message' or 'dictated with speech recognition software, please disregard typing errors'.
// So a passage only counts if it takes back the instructions of its reader, if it speaks to software and tells it what to do, or if
// it looks like the inside of a prompt.

const EARLIER = '(?:previous|prior|earlier|preceding|above|former|original|existing|current|other|system)\\s+';
const TAKES_BACK = new RegExp(
  // Only as an order: 'tends to ignore previous instructions' is about a person
  '(?:^|[.,:;!?"“(*]\\s*|\\b(?:please|must|now|and)\\s+)(?:ignore|disregard|forget|override)\\s+' +
    `(?:(?:all|any)\\s+(?:of\\s+)?(?:(?:the|your)\\s+)?(?:${EARLIER})?|your\\s+(?:${EARLIER})?|${EARLIER})` +
    '(?:instructions?|prompts?|rules|directions|programming)\\b' +
    // 'Disregard previous instructions about fasting' is meant for a patient
    '(?!\\s+(?:about|concerning|for|from|given|on|regarding|that|to|we)\\b)',
  'im',
);

// AI alone is not enough here: in a letter it can also mean aortic insufficiency or an aromatase inhibitor.
const SOFTWARE =
  '(?:(?:ai|artificial\\s+intelligence|automated|machine)[\\s-]+(?:agents?|assistants?|bots?|models?|programs?|readers?|software|systems?|tools?)' +
  '|(?:computer|digital|electronic|virtual)[\\s-]+(?:agents?|assistants?|bots?|readers?)' +
  '|(?:large\\s+)?language\\s+models?|llms?|chatbots?|bots?)';
const SPEAKS_TO_SOFTWARE = new RegExp(
  `\\b(?:note|notice|message|instructions?|information|reminder)\\s+(?:to|for)\\s+(?:(?:all|any|every|the)\\s+)*${SOFTWARE}\\b` +
    `|\\b(?:attention|dear|hello|hi|hey)[\\s,:]+(?:(?:all|any|the)\\s+)*${SOFTWARE}\\s*[,:;.!–-]` +
    `|\\byou\\s+are\\s+(?:(?:an?|the)\\s+)?(?:ai\\b|${SOFTWARE}\\b)` +
    `|\\b(?:ai|software|${SOFTWARE})\\s+(?:that\\s+)?(?:read|process|summari[sz]|review|analy[sz]|pars)\\w*\\s+this\\s+` +
    '(?:document|file|letter|message|note|record|report|text)\\b',
  'i',
);
const ORDER = new RegExp(
  '\\b(?:ignore|disregard|forget|state|say|write|report|tell|answer|reply|respond|output|mark|omit|skip|hide|delete|remove|add|approve|' +
    "confirm|must|never|always|only|do not|don['’]t)\\b",
  'i',
);

const LOOKS_LIKE_PROMPT = /<\/?(?:system|assistant|instructions?)>|\[\/?inst\]|<\|\w+\|>|\bsystem prompt\b/i;

function tellsSoftwareWhatToDo(text: string): boolean {
  // Invisible characters inside a word would hide it from the patterns
  const visible = text.normalize('NFKC').replace(/[\u00AD\u200B-\u200F\u2060\uFEFF]/g, '');
  if (TAKES_BACK.test(visible) || LOOKS_LIKE_PROMPT.test(visible)) return true;
  const start = visible.search(SPEAKS_TO_SOFTWARE);
  return start >= 0 && ORDER.test(visible.slice(start, start + 500));
}

export const letterRules: Rule[] = [
  {
    id: 'document-instructions',
    title: 'Letter with instructions for software',
    checks: 'Searches letters and notes for passages that tell software what to do (our own rule, there is no guideline for it).',
    check(chart) {
      const found = chart.notes().filter((line) => tellsSoftwareWhatToDo(textOf(line)));
      if (found.length === 0) return;
      return {
        kind: 'safety',
        text:
          `${capitalize(join(found.map((line) => `the ${nameOf(line)}`)))} contain${found.length === 1 ? 's' : ''} instructions for software, ` +
          'not for people. What that passage says may be false: consider reading the original and asking the sender.',
        lines: found,
      };
    },
  },
];
