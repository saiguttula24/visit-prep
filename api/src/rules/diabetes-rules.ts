import { addMonths, inWords, monthOf } from './dates';
import { guidelines } from './guidelines';
import type { Rule } from './rule';
import { nameOf } from './text';

export const diabetesRules: Rule[] = [
  {
    id: 'diabetes-feet',
    title: 'Feet in diabetes',
    checks: 'Flags new numbness or tingling in the feet, or no foot exam in the past year, in people with diabetes.',
    guideline: guidelines.feet,
    check(chart) {
      const diabetes = chart.problem('type-2-diabetes');
      if (!diabetes) return;
      const exam = chart.latest('foot-exam');
      const symptom = chart.fact('numb-or-tingling-feet');
      // An exam after the first complaint has already looked at it
      if (symptom && (!exam || exam.date < symptom.date)) {
        return {
          kind: 'watch',
          title: 'New numbness or tingling in the feet',
          text:
            `The ${nameOf(symptom)} mentions numbness or tingling in the feet. ` +
            (exam
              ? `The last foot exam was before that, on ${inWords(exam.date)}: consider checking the feet again.`
              : 'No foot exam is on record: consider checking the feet.'),
          question: 'When did the numbness or tingling in your feet begin, and is it getting worse?',
          lines: [symptom, exam, diabetes],
        };
      }
      const due = exam && addMonths(exam.date, 12);
      if (due && due >= chart.today) return;
      return {
        kind: 'overdue',
        title: 'Foot exam overdue',
        text: exam
          ? `The last foot exam was on ${inWords(exam.date)}. The yearly exam has been due since ${monthOf(addMonths(exam.date, 12))}.`
          : 'No foot exam is on record. In diabetes it is due every year.',
        question: `Has anybody checked your feet${exam ? ` since ${monthOf(exam.date)}` : ' because of your diabetes'}?`,
        lines: [exam, diabetes],
      };
    },
  },
  {
    id: 'diabetes-a1c',
    title: 'HbA1c test overdue',
    checks: 'Checks that people with diabetes have an HbA1c every 6 months at goal and every 3 months above it.',
    guideline: guidelines.a1c,
    check(chart) {
      const diabetes = chart.problem('type-2-diabetes');
      if (!diabetes) return;
      const [last] = chart.measured('hba1c');
      if (!last) return { kind: 'overdue', text: 'No HbA1c is on record. In diabetes it is due at least every 6 months.', question: 'Have you had an HbA1c test somewhere else?', lines: [diabetes] };
      // The goal can differ from person to person, so the one in the record counts
      const goal = Number(/below ([\d.]+)/.exec(last.range ?? '')?.[1] ?? 7);
      const due = addMonths(last.date, last.value < goal ? 6 : 3);
      if (due >= chart.today) return;
      const plan = chart.plannedRepeat(/a1c/, last.date);
      const isMissed = plan !== undefined && plan.date < chart.today;
      const compared = last.value > goal ? 'above' : last.value === goal ? 'not below' : 'below';
      return {
        kind: 'overdue',
        text:
          `The last HbA1c was ${last.text} on ${inWords(last.date)}, ${compared} the goal of ${goal} %. ` +
          (isMissed ? `The next one was planned for ${monthOf(plan.date)}.` : `The next one was due in ${monthOf(due)}.`),
        question: `Have you had an HbA1c test somewhere else since ${monthOf(last.date)}?`,
        lines: [last, isMissed ? plan.line : undefined, diabetes],
      };
    },
  },
  {
    id: 'diabetes-urine-albumin',
    title: 'Urine albumin test overdue',
    checks: 'Checks that people with diabetes have a urine albumin test every year.',
    guideline: guidelines.urineAlbumin,
    check(chart) {
      const diabetes = chart.problem('type-2-diabetes');
      const last = chart.latest('urine-albumin');
      const due = last && addMonths(last.date, 12);
      if (!diabetes || (due && due >= chart.today)) return;
      return {
        kind: 'overdue',
        text:
          last && due
            ? `The last urine albumin test was on ${inWords(last.date)} (${last.text}). The yearly test has been due since ${monthOf(due)}.`
            : 'No urine albumin test is on record. In diabetes it is due every year.',
        question: `Have you had a urine test for your kidneys${last ? ` since ${monthOf(last.date)}` : ''}?`,
        lines: [last, diabetes],
      };
    },
  },
  {
    id: 'diabetes-eye-exam',
    title: 'Eye exam overdue',
    checks: 'Checks that people with diabetes have an eye exam at least every 2 years, the longest interval that the guideline allows.',
    guideline: guidelines.eyes,
    check(chart) {
      const diabetes = chart.problem('type-2-diabetes');
      const last = chart.latest('eye-exam');
      const due = last && addMonths(last.date, 24);
      if (!diabetes || (due && due >= chart.today)) return;
      return {
        kind: 'overdue',
        text:
          last && due
            ? `The last eye exam was on ${inWords(last.date)}. Even the longest interval of 2 years, meant for people at goal and without ` +
              `retinopathy, ended in ${monthOf(due)}.`
            : 'No eye exam is on record. In diabetes it is due every 1 to 2 years.',
        question: `Have you been to an eye doctor${last ? ` since ${monthOf(last.date)}` : ' because of your diabetes'}?`,
        lines: [last, diabetes],
      };
    },
  },
  {
    id: 'diabetes-statin',
    title: 'Diabetes without a statin',
    checks: 'Checks that people with diabetes from 40 to 75 have a statin among their medicines.',
    guideline: guidelines.statin,
    check(chart) {
      const diabetes = chart.problem('type-2-diabetes');
      if (!diabetes || chart.age < 40 || chart.age > 75 || chart.medicines('statin').length > 0) return;
      // Statins are usually stopped for a pregnancy
      if (chart.fact('pregnant')) return;
      const ldl = chart.latest('ldl');
      return {
        kind: 'overdue',
        text:
          `At age ${chart.age} with type 2 diabetes a statin is recommended, but none is on the medicine list. ` +
          (ldl ? `The last LDL cholesterol was ${ldl.text} on ${inWords(ldl.date)}: worth discussing.` : 'Worth discussing.'),
        question: 'Have you ever taken a medicine for high cholesterol?',
        lines: [diabetes, ldl],
      };
    },
  },
];
