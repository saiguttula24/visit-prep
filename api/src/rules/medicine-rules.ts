import type { Medicine } from './chart';
import { inWords } from './dates';
import { guidelines } from './guidelines';
import { isIn, type MedicineGroup } from './medicines';
import type { Rule } from './rule';
import { capitalize, describe, join, nameOf, senderOf } from './text';

/** Whoever is allergic to one of these can react to all of them */
const allergyGroups: MedicineGroup[] = ['penicillin', 'sulfonamide'];

function covers(allergy: string, medicine: string): boolean {
  const isSameGroup = allergyGroups.some((group) => (group === allergy || isIn(group, allergy)) && isIn(group, medicine));
  return isSameGroup || allergy === medicine || medicine.split('-').includes(allergy);
}

/** A letter can be weeks old, so the first question is whether it still holds */
function nextStep(medicines: Medicine[]): string {
  const read = medicines.filter(({ from }) => from === 'note').map(({ name }) => name);
  if (read.length === 0) return 'Worth discussing an alternative.';
  return `Check whether the ${join(read)} ${read.length > 1 ? 'are' : 'is'} still being taken.`;
}

const namesIn = (medicines: Medicine[]) => join(medicines.map(({ name }) => name));

/** 'Are you still taking the ibuprofen from the urgent care clinic? How much, and since when?' */
function askAbout(medicines: Medicine[]): string {
  const names = namesIn(medicines), [first] = medicines, sender = first && senderOf(first.line);
  if (medicines.every(({ from }) => from === 'list')) return `How often do you take ${names}?`;
  return `Are you still taking the ${names}${sender && medicines.length === 1 ? ` from ${sender}` : ''}? How much, and since when?`;
}

export const medicineRules: Rule[] = [
  {
    id: 'allergy-medicine',
    title: 'Medicine despite an allergy',
    checks: 'Compares each recorded allergy with all current and planned medicines, including the drug class: penicillin also covers amoxicillin.',
    guideline: guidelines.allergy,
    check(chart) {
      const allergies = chart.allergies().filter(({ code = '' }) => chart.medicines().some(({ name }) => covers(code, name)));
      const medicines = chart.medicines().filter(({ name }) => allergies.some(({ code = '' }) => covers(code, name)));
      if (medicines.length === 0) return;
      const listed = allergies.map(({ title, text, date }) => {
        const year = date.slice(0, 4);
        return `${title} (${text.includes(year) ? text : `${text}, ${year}`})`;
      });
      return {
        kind: 'safety',
        title: `${capitalize(namesIn(medicines))} despite a ${join(allergies.map(({ title }) => title.toLowerCase()))} allergy`,
        text: `The allergy list says: ${join(listed)}. That includes ${describe(medicines)}: worth discussing an alternative.`,
        question: medicines.every(({ from }) => from === 'list')
          ? `How have you tolerated ${namesIn(medicines)} so far?`
          : `${medicines.map(({ line }) => senderOf(line)).find(Boolean) ? `Does ${medicines.map(({ line }) => senderOf(line)).find(Boolean)}` : `Does everybody who treats you`} know about your ${join(allergies.map(({ title }) => title.toLowerCase()))} allergy?`,
        lines: [...medicines.map(({ line }) => line), ...allergies],
      };
    },
  },
  {
    id: 'pregnancy-ace-inhibitor',
    title: 'ACE inhibitor or ARB in pregnancy',
    checks: 'Looks for an ACE inhibitor or ARB among the medicines when a note or letter mentions a pregnancy.',
    guideline: guidelines.pregnancy,
    check(chart) {
      const pregnancy = chart.fact('pregnant');
      const medicines = chart.medicines('ace-inhibitor-or-arb');
      if (!pregnancy || medicines.length === 0) return;
      return {
        kind: 'safety',
        title: `${capitalize(namesIn(medicines))} in pregnancy`,
        text:
          `The ${nameOf(pregnancy)} mentions a pregnancy. ${capitalize(describe(medicines))} can harm an unborn child, ` +
          'and the label says to stop as soon as a pregnancy is known: worth discussing an alternative.',
        question: `Are you still taking ${namesIn(medicines)}?`,
        lines: [pregnancy, ...medicines.map(({ line }) => line)],
      };
    },
  },
  {
    id: 'anticoagulant-nsaid',
    title: 'Blood thinner together with an NSAID',
    checks: 'Looks for an NSAID such as ibuprofen next to a blood thinner, on the medicine list and in notes and letters.',
    guideline: guidelines.bloodThinnerWithNsaid,
    check(chart) {
      const thinners = chart.medicines('blood-thinner');
      const nsaids = chart.medicines('nsaid');
      if (thinners.length === 0 || nsaids.length === 0) return;
      return {
        kind: 'safety',
        title: `${capitalize(namesIn(nsaids))} together with the blood thinner ${namesIn(thinners)}`,
        text: `The blood thinner ${describe(thinners)} together with ${describe(nsaids)} raises the risk of serious bleeding. ${nextStep(nsaids)}`,
        question: askAbout(nsaids),
        lines: [...nsaids, ...thinners].map(({ line }) => line),
      };
    },
  },
  {
    id: 'kidney-nsaid',
    title: 'NSAID with reduced kidney function',
    checks: 'Looks for an NSAID such as ibuprofen when the last eGFR is below 60 or chronic kidney disease is on the problem list.',
    guideline: guidelines.kidneysWithNsaid,
    check(chart) {
      const nsaids = chart.medicines('nsaid');
      const [egfr] = chart.measured('egfr');
      const disease = chart.problem('chronic-kidney-disease');
      const isReduced = egfr !== undefined && egfr.value < 60;
      if (nsaids.length === 0 || (!disease && !isReduced)) return;
      // Blood pressure medicines of this kind and an NSAID add up when the kidneys are already weak
      const partners = chart.medicines('ace-inhibitor-or-arb');
      const state = egfr ? `The last eGFR was ${egfr.value} on ${inWords(egfr.date)}` : 'Chronic kidney disease is on the problem list';
      return {
        kind: 'safety',
        title: `${capitalize(namesIn(nsaids))} with reduced kidney function`,
        text:
          `${state}, and ${describe(nsaids)} can make kidney function worse` +
          `${partners.length > 0 ? `, above all together with ${describe(partners)}` : ''}. ${nextStep(nsaids)}`,
        question: askAbout(nsaids),
        lines: [...nsaids.map(({ line }) => line), egfr, disease, ...partners.map(({ line }) => line)],
      };
    },
  },
];
