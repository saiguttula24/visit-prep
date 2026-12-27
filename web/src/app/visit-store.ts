import { computed, inject, Injectable, signal } from '@angular/core';
import type { ChartNote, Finding, LineGroup, Patient, Preparation, RecordEntry, RuleInfo } from '../../../api/src/contract';
import { Api } from './api';

export type Decision = 'open' | 'approved' | 'removed';

/** One line of the brief that a person has to decide on */
export interface Line {
  key: string;
  group: LineGroup;
  text: string;
  original: string;
  sources: string[];
  finding?: Finding;
  decision: Decision;
}

/** What the record needs to know to mark the sources of a line */
type Pointer = Pick<Line, 'key' | 'text' | 'sources'>;

export interface Visit {
  record: RecordEntry[];
  state: 'loading' | 'idle' | 'working' | 'ready' | 'stopped';
  steps: string[];
  lines: Line[];
  preparation?: Preparation;
  recording?: Preparation;
  isRecorded: boolean;
  problem?: string;
  notes: ChartNote[];
  saved?: ChartNote;
  isSaving: boolean;
}

const EMPTY: Visit = { record: [], state: 'loading', steps: [], lines: [], isRecorded: false, notes: [], isSaving: false };

/** The parts of a brief, in the order a doctor needs them */
export const getGroups = (firstName: string): { id: LineGroup; title: string }[] => [
  { id: 'attention', title: 'Needs attention' },
  { id: 'summary', title: 'In short' },
  { id: 'changes', title: 'Since the last visit' },
  { id: 'questions', title: `Ask ${firstName}` },
  { id: 'message', title: `Message to ${firstName}` },
];

function createLines({ brief }: Preparation): Line[] {
  const line = (group: LineGroup, { id, text, sources }: { id: string; text: string; sources: string[] }, finding?: Finding): Line => ({
    key: `${group}-${id}`, group, text, original: text, sources, finding, decision: 'open',
  });
  return [
    ...brief.attention.map((finding) => line('attention', finding, finding)),
    ...brief.summary.map((statement) => line('summary', statement)),
    ...brief.changes.map((statement) => line('changes', statement)),
    ...brief.questions.map((statement) => line('questions', statement)),
    line('message', brief.message),
  ];
}

@Injectable({ providedIn: 'root' })
export class VisitStore {
  private readonly api = inject(Api);
  private readonly visits = signal<Record<string, Visit>>({});

  readonly patients = signal<Patient[]>([]);
  readonly rules = signal<RuleInfo[]>([]);
  readonly status = signal<{ available: boolean; left: number }>({ available: true, left: 0 });
  readonly problem = signal('');
  readonly selected = signal('');
  /** On phones only one of the two sheets fits on the screen */
  readonly view = signal<'brief' | 'record'>('brief');
  /** The line under the pointer or with the keyboard focus */
  readonly pointed = signal<Pointer | null>(null);
  /** The line whose source somebody opened. It stays marked until they go on with something else. */
  readonly pinned = signal<Pointer | null>(null);
  /** The sources of this line are marked in the record. */
  readonly active = computed(() => this.pointed() ?? this.pinned());
  /** A source somebody asked to see. The number makes a second click on the same source count. */
  readonly shown = signal<{ entry: string; time: number } | null>(null);

  readonly patient = computed(() => this.patients().find(({ id }) => id === this.selected()));
  readonly visit = computed(() => this.visits()[this.selected()] ?? EMPTY);
  readonly entries = computed(() => new Map(this.visit().record.map((entry) => [entry.id, entry])));
  readonly canPrepare = computed(() => this.status().available && this.status().left > 0);
  readonly firstName = computed(() => this.patient()?.name.split(' ')[0] ?? '');

  readonly progress = computed(() => {
    const lines = this.visit().lines;
    const count = (decision: Decision) => lines.filter((line) => line.decision === decision).length;
    return {
      total: lines.length, approved: count('approved'), open: count('open'),
      openSafety: lines.filter((line) => line.decision === 'open' && line.finding?.kind === 'safety').length,
    };
  });

  async start(wanted: string): Promise<void> {
    try {
      const [patients, status, rules] = await Promise.all([this.api.getPatients(), this.api.getStatus(), this.api.getRules()]);
      this.patients.set(patients);
      this.status.set(status);
      this.rules.set(rules);
      await this.select(patients.some(({ id }) => id === wanted) ? wanted : patients[0]?.id ?? '');
    } catch (error) {
      this.problem.set((error as Error).message);
    }
  }

  async select(id: string): Promise<void> {
    this.release();
    this.view.set('brief');
    this.selected.set(id);
    if (this.visits()[id]) return;
    try {
      const [record, notes, recording] = await Promise.all([this.api.getRecord(id), this.api.getNotes(id).catch(() => []), this.api.getRecording(id).catch(() => undefined)]);
      this.change(id, { state: 'idle', record, notes, recording });
    } catch (error) {
      this.problem.set((error as Error).message);
    }
  }

  async prepare(): Promise<void> {
    const id = this.selected();
    if (this.visit().state === 'working') return;
    this.change(id, { state: 'working', steps: [], lines: [], preparation: undefined, problem: undefined, isRecorded: false, saved: undefined });
    try {
      for await (const event of this.api.prepare(id)) {
        if (event.type === 'step') this.change(id, { steps: [...this.visits()[id].steps, event.text] });
        else if (event.type === 'preparation') {
          this.open(id, event.preparation, false);
          this.status.update((status) => ({ ...status, left: event.left }));
        } else this.change(id, { state: 'stopped', problem: event.text });
      }
      if (this.visits()[id].state === 'working') throw new Error('The connection was lost. Please try again.');
    } catch (error) {
      this.change(id, { state: 'stopped', problem: (error as Error).message });
    }
  }

  openRecording(): void {
    const { recording } = this.visit();
    if (recording) this.open(this.selected(), recording, true);
  }

  startOver(): void {
    this.release();
    this.change(this.selected(), { state: 'idle', steps: [], lines: [], preparation: undefined, problem: undefined, saved: undefined });
  }

  decide(key: string, decision: Decision): void {
    this.pinned.set(null);
    this.changeLines((line) => (line.key === key ? { ...line, decision } : line));
  }

  /** Whoever rewrites a line has read it, so it counts as approved. */
  rewrite(key: string, text: string): void {
    this.changeLines((line) => (line.key === key ? { ...line, text: text.trim() || line.original, decision: 'approved' } : line));
  }

  approveRest(): void {
    this.changeLines((line) => (line.decision === 'open' ? { ...line, decision: 'approved' } : line));
  }

  async save(): Promise<void> {
    const id = this.selected();
    const approved = this.visit().lines.filter((line) => line.decision === 'approved');
    this.release();
    this.change(id, { isSaving: true, problem: undefined });
    try {
      const saved = await this.api.saveNote(id, approved.map(({ group, text, original, sources }) => ({ group, text, sources, edited: text !== original })));
      this.change(id, { isSaving: false, saved, notes: [saved, ...this.visits()[id].notes] });
      this.shown.set({ entry: saved.id, time: Date.now() });
    } catch (error) {
      this.change(id, { isSaving: false, problem: (error as Error).message });
    }
  }

  async removeNotes(): Promise<void> {
    const id = this.selected();
    try {
      await this.api.removeNotes(id);
      this.change(id, { saved: undefined, notes: [], problem: undefined });
    } catch (error) {
      this.change(id, { problem: (error as Error).message });
    }
  }

  /** Nothing is marked any more */
  release(): void {
    this.pointed.set(null);
    this.pinned.set(null);
  }

  showSource(line: Line, entry: string): void {
    this.pinned.set(line);
    this.view.set('record');
    this.shown.set({ entry, time: Date.now() });
  }

  private open(id: string, preparation: Preparation, isRecorded: boolean): void {
    this.change(id, { state: 'ready', preparation, isRecorded, steps: preparation.steps, lines: createLines(preparation), problem: undefined, saved: undefined });
  }

  private change(id: string, changes: Partial<Visit>): void {
    this.visits.update((visits) => ({ ...visits, [id]: { ...(visits[id] ?? EMPTY), ...changes } }));
  }

  private changeLines(edit: (line: Line) => Line): void {
    this.change(this.selected(), { lines: this.visit().lines.map(edit) });
  }
}
