import type { Measured } from './chart';
import { addMonths, inWords, monthOf } from './dates';
import { guidelines } from './guidelines';
import type { Rule } from './rule';
import { describe, nameOf } from './text';

/** The last value, the highest one of the two years before, and what lies between. Yearly tests are rarely exactly a year apart. */
function readFall([last, ...others]: Measured[]): { last: Measured; before: Measured; lines: Measured[] } | undefined {
  if (!last) return undefined;
  const earlier = others.filter(({ date }) => date >= addMonths(last.date, -24));
  if (earlier.length === 0) return undefined;
  const before = earlier.reduce((highest, test) => (test.value > highest.value ? test : highest));
  return { last, before, lines: [last, ...earlier.filter(({ date }) => date >= before.date)] };
}

export const bloodRules: Rule[] = [
  {
    id: 'kidney-function-falling',
    title: 'Kidney function falling, repeat test late',
    checks:
      'Flags an eGFR that fell by more than 20 % within two years, in chronic kidney disease or to below 60, if the repeat test is late ' +
      'or was never planned.',
    guideline: guidelines.kidneysFalling,
    check(chart) {
      const fall = readFall(chart.measured('egfr'));
      if (!fall) return;
      const { last, before, lines } = fall;
      const isReduced = last.value < 60 || chart.problem('chronic-kidney-disease') !== undefined;
      if (!isReduced || last.value >= before.value * 0.8) return;
      const plan = chart.plannedRepeat(/kidney|egfr|creatinine/, last.date);
      // Somebody has seen the drop, and the repeat test is still ahead
      if (plan && plan.date >= chart.today) return;
      return {
        kind: 'watch',
        text:
          `eGFR fell from ${before.value} on ${inWords(before.date)} to ${last.value} on ${inWords(last.date)}, ` +
          `a drop of ${Math.round((1 - last.value / before.value) * 100)} %. ` +
          (plan ? `The repeat test planned for ${monthOf(plan.date)} is not on record.` : 'A repeat test is neither on record nor planned.'),
        question: `Have you had a blood test somewhere else since ${monthOf(last.date)}?`,
        lines: [...lines, plan?.line],
      };
    },
  },
  {
    id: 'hemoglobin-falling',
    title: 'Hemoglobin falling on a blood thinner',
    checks:
      'On a blood thinner, flags hemoglobin that fell within two years by 1 g/dL or more to below normal, or by 2 g/dL or more at any level.',
    guideline: guidelines.bloodLoss,
    check(chart) {
      const thinners = chart.medicines('blood-thinner');
      const fall = readFall(chart.measured('hemoglobin'));
      if (!fall || thinners.length === 0) return;
      const { last, before, lines } = fall;
      const lowerLimit = Number(/^(?:above )?([\d.]+)/.exec(last.range ?? '')?.[1]);
      const isLow = last.flag === 'low' || last.value < lowerLimit;
      // The labels name no smallest drop, so these two limits are ours. In one person red blood values vary by less than 3 % (Coskun 2019,
      // PMID 31503541), so a full gram to below normal is hardly chance. 2 g/dL is where the label of apixaban speaks of major bleeding.
      const drop = Math.round((before.value - last.value) * 10) / 10;
      if (drop < (isLow ? 1 : 2)) return;
      const tiredness = chart.fact('tiredness');
      const isRecent = tiredness !== undefined && tiredness.date >= before.date;
      return {
        kind: 'watch',
        text:
          `Hemoglobin fell from ${before.text} on ${inWords(before.date)} to ${last.text} on ${inWords(last.date)} ` +
          `while on the blood thinner ${describe(thinners)}. ` +
          (isRecent
            ? `The ${nameOf(tiredness)} also mentions tiredness: check whether there are signs of blood loss.`
            : 'Check whether there are signs of blood loss.'),
        question: 'Have you noticed any bleeding, black stools or unusual bruises?',
        lines: [...lines, ...thinners.map(({ line }) => line), isRecent ? tiredness : undefined],
      };
    },
  },
];
