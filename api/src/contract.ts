// What the API and the website share, and what the parts of the API expect from each other.
// The website imports only types from here.

export type Section = 'problems' | 'medicines' | 'allergies' | 'results' | 'prevention' | 'visits' | 'documents';

/** One line of a patient's record. The website shows it, the AI reads it, and every statement points to such lines. */
export interface RecordEntry {
  /** 'R1', 'R2' and so on: sections in the order above, newest first within a section. Never changes for a patient. */
  id: string;
  section: Section;
  /** YYYY-MM-DD */
  date: string;
  /** What it is: 'HbA1c', 'Metformin 1000 mg', 'Phone call' */
  title: string;
  /** The value or a short description: '8.4 %', 'twice a day', 'Moved the appointment' */
  text: string;
  /** Full text of a visit, phone call or letter */
  note?: string;
  /** What the rules look for, for example 'hba1c', 'lisinopril' or 'penicillin'. The list is in docs/patients.md. */
  code?: string;
  value?: number;
  unit?: string;
  /** 'below 7', 'above 60' */
  range?: string;
  flag?: 'high' | 'low';
  status?: 'active' | 'resolved' | 'stopped';
  /** The FHIR resource behind this line: 'Observation/maria-hba1c-2026-05-28' */
  resource: string;
}

export interface Patient {
  id: string;
  name: string;
  sex: 'female' | 'male';
  birthDate: string;
  /** On the clinic day */
  age: number;
  /** Appointment, '09:00' */
  time: string;
  reason: string;
}

/** What only free text says. The AI reads the notes and letters, then hands these facts to the rules. */
export type FactName = 'pregnant' | 'numb-or-tingling-feet' | 'tiredness' | 'takes-medicine' | 'planned-medicine';

export interface Fact {
  fact: FactName;
  /** Name of the medicine, for the two medicine facts */
  value?: string;
  /** The record line that says it */
  source: string;
  /** The AI missed it, but the keyword search found it */
  wasMissed?: boolean;
}

/** Found by a rule, not by the AI. */
export interface Finding {
  id: string;
  rule: string;
  /** safety: could cause harm. overdue: a check that should have happened. watch: something is getting worse. */
  kind: 'safety' | 'overdue' | 'watch';
  title: string;
  /** One or two sentences with the facts from this record */
  text: string;
  sources: string[];
  /** What to ask the patient about it, in everyday words */
  question?: string;
  guideline?: Guideline;
}

export interface Guideline {
  name: string;
  url: string;
}

export interface RuleInfo {
  id: string;
  title: string;
  /** What it checks, in one sentence */
  checks: string;
  guideline?: Guideline;
}

export interface Statement {
  id: string;
  text: string;
  sources: string[];
}

export interface Brief {
  /** Who this is and how things stand */
  summary: Statement[];
  /** What happened since the last visit */
  changes: Statement[];
  /** From the rules, most urgent first */
  attention: Finding[];
  /** What to ask the patient: first the questions of the rules, then those of the AI */
  questions: Statement[];
  /** Draft of a message to the patient */
  message: Statement;
}

export interface Preparation {
  patientId: string;
  createdAt: string;
  model: string;
  /** What the agent did, in the order it did it */
  steps: string[];
  facts: Fact[];
  brief: Brief;
  /** Statements that the check threw out because the record does not support them */
  removed: { text: string; reason: string }[];
}

/** POST /api/patients/:id/prepare answers with one of these per line (NDJSON). */
export type PrepareEvent =
  | { type: 'step'; text: string }
  | { type: 'preparation'; preparation: Preparation; left: number }
  | { type: 'limit' | 'used-up' | 'error'; text: string };

export type LineGroup = 'summary' | 'changes' | 'attention' | 'questions' | 'message';

/** What a person approved. Only this is ever saved. */
export interface ChartNote {
  id: string;
  patientId: string;
  savedAt: string;
  lines: { group: LineGroup; text: string; sources: string[]; edited: boolean }[];
}
