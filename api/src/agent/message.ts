import type { Patient } from '../contract';
import { findProblems, type CheckContext, type Draft } from './check';
import { normalize } from './claims';
import { describeWeekday, toDay } from './days';
import { MEDICINE } from './medicines';

// The message goes to the patient, who reads it alone at home. So it has to do more than agree with the record: it gives no
// advice about medicines and leaves news about test results to the doctor.

const CHANGE = 'stop|start|begin|quit|discontinue|pause|skip|hold|increase|decrease|reduce|lower|raise|double|halve|change|switch|adjust|resume|restart|taper|avoid';
// A medicine, but not the list or the package that somebody should bring
const THING = `(?:medicines?|medications?|tablets?|pills?|doses?|dosages?|inhalers?|drugs?|pain ?killers?|antibiotics?|${MEDICINE})(?! (?:lists?|bottles?|packages?|box(?:es)?|names?)\\b)`;
// Advice is an order ("Please stop ...") or a recommendation ("you should start ..."). "If you started a new medicine" is a question.
const ASKS = "(?:^|[.!?:;,] ?|\\b(?:please|and|then|also|instead|but|so|or|not|don't|never|should|must|can|could|may|might|will|would|(?:need|have|want|like|going|plan|try|sure|remember|important|best|better) to|(?:want|ask|advise|like) you to|recommend|suggest)(?: (?:also|just|simply|immediately|now|please))? )";
// "Start a list of your medicines" is no advice about a medicine.
const UP_TO = "(?: (?!lists?\\b|notes?\\b|questions?\\b|writing\\b|bringing\\b|talking\\b)[\\w'-]+){0,4} ";

const ADVICE = [
  new RegExp(`${ASKS}(?:stop (?:it|them)\\b|(?:${CHANGE})(?: (?:taking|using) (?:it|them|this|that)\\b|${UP_TO}${THING}\\b))`, 'i'),
  new RegExp(`\\b(?:recommend|suggest|advise|consider|try) (?:stopp|start|paus|skipp|increas|decreas|reduc|chang|switch|adjust|avoid|tak)ing${UP_TO}${THING}\\b`, 'i'),
  // Not even "keep taking": for some patients exactly that is dangerous.
  new RegExp(`\\b(?:keep|continue)(?: on)? (?:taking|using|to take|to use|with)${UP_TO}(?:${THING}|it|them)\\b`, 'i'),
  new RegExp(`${ASKS}take (?!.*\\b(?:with you|along|to (?:the|your|our) (?:visit|appointment|clinic|office))\\b)(?:(?:your|the|all|any|both|more|less|another|\\d+|one|two)${UP_TO})?${THING}\\b`, 'i'),
];

const RESULT = /\b(?:results?|tests?|blood (?:sugar|pressure|count)|hba1c|a1c|egfr|kidneys?|hemoglobin|cholesterol|ldl|potassium|oxygen|lungs?|lung function|fev1|weight|values?|levels?|numbers|x-ray|scan)\b/i;
const JUDGMENT = /\b(?:(?:gone|went|going|is|are|was|were|been) (?:up|down)|rose|risen|rising|fell|fallen|falling|dropp(?:ed|ing)|declin(?:ed|ing)|increas(?:ed|ing)|decreas(?:ed|ing)|wors(?:e|ened|ening)|abnormal|elevated|poor|bad|too (?:high|low)|(?:higher|lower) than|(?:is|are|was|were|looks?|seems?|still|very|quite|slightly|bit) (?:high|low|reduced)|out of range|above|below|outside)\b/i;
const ALARM = /\b(?:alarming|worrying|worrisome|concerning|danger(?:ous|ously)?|serious(?:ly)?|severe(?:ly)?|critical(?:ly)?|life-threatening|fatal|bad news|unfortunately|(?:kidney|heart) failure|failing|cancer|stroke|heart attack|birth defects?|harm(?:s|ful|ed)?|damaged?|risks?|risky|urgent(?:ly)?(?! care)|overdose)\b/i;
/** The names of these conditions are no news. */
const CONDITION = /\bhigh (?:blood pressure|cholesterol|blood sugar)\b/gi;

/** Why this message cannot go to the patient. Empty if it can. It may do without sources, but then without facts as well. */
export function findMessageProblems(draft: Draft, context: CheckContext): string[] {
  const text = normalize(draft.text);
  const problems = findProblems(draft, context, false);
  const advice = ADVICE.map((pattern) => pattern.exec(text)?.[0]).find(Boolean);
  if (advice) problems.push(`Gives advice about medicines (“${advice.replace(/^\W+/, '')}”). That is up to the doctor.`);

  const alarming = text.replace(CONDITION, 'condition').split(/(?<=[.!?]) /)
    // "If you have severe pain, call us" is no news
    .filter((sentence) => !/\b(?:if|in case)\b/i.test(sentence))
    .find((sentence) => ALARM.test(sentence) || (RESULT.test(sentence) && JUDGMENT.test(sentence)));
  if (alarming) problems.push(`Could alarm the patient (“${alarming}”). News about health belongs in the conversation.`);
  return problems;
}

/** "Hello Maria, your appointment is on Monday, January 4 at 9:00." */
export const greet = ({ name, time }: Patient, today: string) =>
  `Hello ${name.split(' ')[0]}, your appointment is on ${describeWeekday(toDay(today)).replace(/, \d{4}$/, '')} at ${time.replace(/^0/, '')}.`;

/** For the case that the AI does not manage to write a suitable message */
export const writeNeutralMessage = (patient: Patient, today: string) =>
  `${greet(patient, today)} Please bring all the medicines you take, also the ones you buy without a prescription. If you have questions, write them down, so that we have time for them.`;
