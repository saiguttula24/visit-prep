import type { Chart } from './chart';
import { addMonths, inWords, monthOf } from './dates';
import { guidelines } from './guidelines';
import type { Rule } from './rule';

/** Both screenings apply to people who still smoke and to people who have quit. */
const smokingOf = (chart: Chart) => chart.latest('smoking-current', 'smoking-former');

/** The conditions from the CDC list that these records have a code for */
const pneumococcalRisks = { asthma: 'asthma', copd: 'COPD', 'type-2-diabetes': 'diabetes', 'smoking-current': 'smoking' };

export const preventionRules: Rule[] = [
  {
    id: 'lung-cancer-screening',
    title: 'Lung cancer screening due',
    checks: 'Checks for a yearly low-dose lung CT from 50 to 80 in people with 20 pack-years who smoke or quit within the past 15 years.',
    guideline: guidelines.lungCancer,
    check(chart) {
      const smoking = smokingOf(chart);
      if (!smoking || chart.age < 50 || chart.age > 80 || (smoking.value ?? 0) < 20) return;
      const hasQuit = smoking.code === 'smoking-former';
      if (hasQuit && addMonths(smoking.date, 15 * 12) < chart.today) return;
      const scan = chart.latest('lung-ct');
      if (scan && addMonths(scan.date, 12) >= chart.today) return;
      return {
        kind: 'overdue',
        text:
          `Age ${chart.age}, ${smoking.value} pack-years, ${hasQuit ? `quit in ${monthOf(smoking.date)}` : 'still smoking'}, and ` +
          `${scan ? `the last lung CT was on ${inWords(scan.date)}` : 'no lung CT on record'}. ` +
          'A low-dose CT is recommended every year until 15 years after quitting: worth discussing.',
        question: `Have you had a CT scan of your lungs somewhere else${scan ? ` since ${monthOf(scan.date)}` : ''}?`,
        lines: [smoking, scan],
      };
    },
  },
  {
    id: 'aortic-aneurysm-screening',
    title: 'Aortic aneurysm screening due',
    checks: 'Checks that men from 65 to 75 who have ever smoked had one ultrasound of the aorta.',
    guideline: guidelines.aorta,
    check(chart) {
      const smoking = smokingOf(chart);
      if (!smoking || chart.sex !== 'male' || chart.age < 65 || chart.age > 75 || chart.latest('aorta-ultrasound')) return;
      return {
        kind: 'overdue',
        text:
          `A man of ${chart.age} who has smoked, with no ultrasound of the aorta on record. ` +
          'One screening between 65 and 75 is recommended: worth discussing.',
        question: 'Have you ever had an ultrasound of your aorta, the large artery in the belly?',
        lines: [smoking],
      };
    },
  },
  {
    id: 'colorectal-screening',
    title: 'Colorectal cancer screening due',
    checks: 'Checks for colorectal cancer screening from 45 to 75: a colonoscopy counts for 10 years.',
    guideline: guidelines.colon,
    check(chart) {
      const last = chart.latest('colonoscopy');
      if (chart.age < 45 || chart.age > 75 || (last && addMonths(last.date, 10 * 12) >= chart.today)) return;
      return {
        kind: 'overdue',
        text:
          (last
            ? `The last colonoscopy was on ${inWords(last.date)}, more than 10 years ago. `
            : `No colorectal cancer screening is on record at age ${chart.age}. `) + 'Screening is recommended from 45 to 75: worth discussing.',
        question: `Have you been screened for bowel cancer${last ? ` since ${monthOf(last.date)}` : ''}, for example with a colonoscopy or a stool test?`,
        lines: [last],
      };
    },
  },
  {
    id: 'pneumococcal-vaccine',
    title: 'Pneumococcal vaccine missing',
    checks: 'Checks for a pneumococcal vaccine from 50 on, and from 19 on with asthma, COPD, diabetes or smoking.',
    guideline: guidelines.pneumococcal,
    check(chart) {
      if (chart.age < 19 || chart.latest('pneumococcal-vaccine')) return;
      const [risk] = Object.entries(pneumococcalRisks).flatMap(([code, name]) => {
        const line = chart.problem(code);
        return line ? { line, name } : [];
      });
      const isOlder = chart.age >= 50;
      if (!isOlder && !risk) return;
      return {
        kind: 'overdue',
        text:
          `No pneumococcal vaccine is on record at age ${chart.age}. It is recommended ` +
          (isOlder ? `for everybody from 50 on${risk ? `, and ${risk.name} adds to the risk` : ''}` : `from 19 on for people with ${risk?.name}`) +
          ': worth discussing.',
        question: 'Have you had a vaccine against pneumonia somewhere else?',
        lines: [risk?.line],
        guideline: isOlder ? guidelines.pneumococcal : guidelines.pneumococcalByRisk,
      };
    },
  },
];
