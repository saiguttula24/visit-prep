import type { Finding, Guideline, RecordEntry, RuleInfo } from '../contract';
import type { Chart } from './chart';

export interface Rule extends RuleInfo {
  check(chart: Chart): Hit | undefined;
}

/** What a rule found. index.ts makes a finding out of it. */
export interface Hit {
  kind: Finding['kind'];
  /** Only where the title of the rule is too general: 'Ibuprofen with reduced kidney function' */
  title?: string;
  text: string;
  /** What the doctor can ask to decide about it. The AI only adds questions about other things. */
  question?: string;
  /** The lines that prove it, the most telling one first. No line proves that something is missing, so this can be empty. */
  lines: (RecordEntry | undefined)[];
  /** Only where another page fits this patient better */
  guideline?: Guideline;
}
