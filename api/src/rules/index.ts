import type { Finding, RuleInfo } from '../contract';
import { bloodRules } from './blood-rules';
import { Chart, type RuleInput } from './chart';
import { diabetesRules } from './diabetes-rules';
import { letterRules } from './letter-rules';
import { lungRules } from './lung-rules';
import { medicineRules } from './medicine-rules';
import { preventionRules } from './prevention-rules';
import type { Rule } from './rule';

export type { RuleInput } from './chart';

// Plain code decides what needs attention. The AI only hands over facts from notes and letters, and facts.ts checks them first.
// This is the order on the website, and also the order of the findings that are equally urgent.
const all: Rule[] = [...medicineRules, ...letterRules, ...bloodRules, ...lungRules, ...diabetesRules, ...preventionRules];

export const rules: RuleInfo[] = all.map(({ check, ...info }) => info);

const urgency: Finding['kind'][] = ['safety', 'watch', 'overdue'];

/** All findings for this patient, most urgent first: safety, then watch, then overdue. */
export function checkRules(input: RuleInput): Finding[] {
  const chart = new Chart(input);
  return all
    .flatMap((rule) => {
      const hit = rule.check(chart);
      return hit ? [{ rule, hit }] : [];
    })
    .sort((a, b) => urgency.indexOf(a.hit.kind) - urgency.indexOf(b.hit.kind))
    .map(({ rule, hit }, index) => ({
      id: `F${index + 1}`,
      rule: rule.id,
      kind: hit.kind,
      title: hit.title ?? rule.title,
      text: hit.text,
      sources: [...new Set(hit.lines.flatMap((line) => line?.id ?? []))],
      question: hit.question,
      guideline: hit.guideline ?? rule.guideline,
    }));
}
