import type { RecordEntry } from '../contract';
import { addDays, inWords } from './dates';
import { textOf } from './facts';
import { guidelines } from './guidelines';
import { isIn } from './medicines';
import type { Rule } from './rule';
import { capitalize, join } from './text';

/** Only a flare-up with one of these is moderate or severe. A mild one just needs more of the usual inhaler. */
const TREATED = /predniso|dexamethasone|steroid|antibiotic|azithromycin|doxycycline|amoxicillin|hospital|emergency/i;

/** '2 inhalers' */
const inhalersIn = ({ text }: RecordEntry) => Number(/^\d+/.exec(text)?.[0] ?? 1);

/** '1 inhaler, lasts 30 days'. Without that text it is a month as well: 120 puffs, two puffs twice a day. */
const daysIn = ({ text }: RecordEntry) => Number(/lasts (\d+) days?/.exec(text)?.[1] ?? 30);

export const lungRules: Rule[] = [
  {
    id: 'copd-flare-ups',
    title: 'COPD flare-ups',
    checks: 'Counts COPD flare-ups in the past 12 months that needed steroids, antibiotics or hospital care: even one means high risk.',
    guideline: guidelines.copd,
    check(chart) {
      const copd = chart.problem('copd');
      // A flare-up can have more than one line for the same day
      const flareUps = chart
        .all('copd-flare-up')
        .filter((line) => chart.isInPastYear(line) && TREATED.test(textOf(line)))
        .filter(({ date }, index, all) => all.findIndex((other) => other.date === date) === index);
      if (!copd || flareUps.length === 0) return;
      const days = flareUps.map(({ date }) => inWords(date)).reverse();
      const inhalers = chart.medicines('long-acting-bronchodilator');
      const substances = inhalers.flatMap(({ name }) => name.split('-')).filter((name) => isIn('long-acting-bronchodilator', name));
      const isSingle = substances.length === 1 && inhalers[0]?.from === 'list';
      return {
        kind: 'watch',
        text:
          `${days.length} COPD flare-up${days.length > 1 ? 's' : ''} in the past 12 months needed steroids, antibiotics or hospital care: ` +
          `${join(days)}. Even one means high risk` +
          (isSingle
            ? `, and ${substances[0]} is the only long-acting bronchodilator on the list: worth discussing whether that is still enough.`
            : ': worth discussing whether the inhalers are still enough.'),
        question: 'How often have you needed your rescue inhaler since the last flare-up?',
        lines: [...flareUps, copd, isSingle ? inhalers[0]?.line : undefined],
      };
    },
  },
  {
    id: 'asthma-rescue-inhaler',
    title: 'Many rescue inhalers',
    checks: 'Counts the rescue inhalers of the past 12 months in asthma: three or more go with a higher risk of severe attacks.',
    guideline: guidelines.rescueInhaler,
    check(chart) {
      const refills = chart.refills('rescue-inhaler').filter((line) => chart.isInPastYear(line));
      const [last] = refills;
      const inhalers = refills.reduce((sum, refill) => sum + inhalersIn(refill), 0);
      if (!chart.problem('asthma') || !last || inhalers < 3) return;
      return {
        kind: 'watch',
        text:
          `${inhalers} ${last.code?.replace('-refill', '')} inhalers were dispensed in the past 12 months, the last on ${inWords(last.date)}. ` +
          'From three a year on, the risk of severe attacks is higher: worth discussing how well the asthma is controlled.',
        question: `How often do you use the ${last.code?.replace('-refill', '')} inhaler, and does asthma wake you up at night?`,
        lines: refills,
      };
    },
  },
  {
    id: 'asthma-controller-gap',
    title: 'Controller inhaler not refilled',
    checks: 'Flags the daily asthma inhaler when its supply has run out and no new refill is on record.',
    guideline: guidelines.controllerInhaler,
    check(chart) {
      if (!chart.problem('asthma')) return;
      for (const { name, line } of chart.medicines('controller-inhaler')) {
        const refills = chart.all(`${name}-refill`);
        const [last] = refills;
        // Without a single refill the record just does not show the pharmacy
        if (!last) continue;
        // Oldest first: an early refill waits until the inhaler before it is empty
        const emptyOn = refills.reduceRight((end, refill) => addDays(refill.date > end ? refill.date : end, daysIn(refill)), '');
        if (emptyOn >= chart.today) continue;
        return {
          kind: 'watch',
          text:
            `${capitalize(name)} was last dispensed on ${inWords(last.date)}, and the supply lasted until about ${inWords(emptyOn)}. ` +
            'Check whether it is still being used.',
          question: `Are you still using the ${name} inhaler? If not, what made you stop?`,
          lines: [last, line],
        };
      }
      return undefined;
    },
  },
];
