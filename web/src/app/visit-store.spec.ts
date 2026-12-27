import { TestBed } from '@angular/core/testing';
import type { ChartNote, Finding, Preparation, PrepareEvent } from '../../../api/src/contract';
import { Api } from './api';
import { VisitStore } from './visit-store';

const finding = (id: string, kind: Finding['kind']): Finding => ({ id, rule: id, kind, title: id, text: `Text of ${id}`, sources: ['R1'] });
const statement = (id: string) => ({ id, text: `Text of ${id}`, sources: ['R1'] });
const preparation: Preparation = {
  patientId: 'james', createdAt: '2027-01-04T08:00:00Z', model: 'none', steps: ['Read', 'Wrote'], facts: [], removed: [],
  brief: { attention: [finding('F1', 'safety'), finding('F2', 'overdue')], summary: [statement('S1')], changes: [], questions: [statement('Q1')], message: statement('M1') },
};

class FakeApi {
  saved: ChartNote['lines'] = [];
  events: PrepareEvent[] = [{ type: 'step', text: 'Read' }, { type: 'preparation', preparation, left: 4 }];
  getPatients = async () => ['maria', 'james'].map((id) => ({ id, name: `${id} Test`, sex: 'male', birthDate: '1955-08-30', age: 71, time: '09:40', reason: '' }));
  getStatus = async () => ({ available: true, left: 5 });
  getRules = async () => [];
  getRecord = async () => [];
  getNotes = async () => [];
  getRecording = async () => undefined;
  async *prepare() { yield* this.events; }
  saveNote = async (patientId: string, lines: ChartNote['lines']) => { this.saved = lines; return { id: 'N1', patientId, savedAt: '', lines }; };
}

describe('VisitStore', () => {
  let store: VisitStore, api: FakeApi;

  beforeEach(async () => {
    api = new FakeApi();
    TestBed.configureTestingModule({ providers: [{ provide: Api, useValue: api }] });
    store = TestBed.inject(VisitStore);
    await store.start('james');
    await store.prepare();
  });

  it('opens the patient from the address, or the first one', async () => {
    expect(store.selected()).toBe('james');
    await store.start('nobody');
    expect(store.selected()).toBe('maria');
  });

  it('starts with every line undecided', () => {
    expect(store.visit().state).toBe('ready');
    expect(store.progress()).toEqual({ total: 5, approved: 0, open: 5, openSafety: 1 });
    expect(store.status().left).toBe(4);
  });

  it('saves approved lines only, and says which ones were edited', async () => {
    store.decide('attention-F1', 'approved');
    store.decide('summary-S1', 'removed');
    store.rewrite('questions-Q1', '  My own question?  ');
    await store.save();
    expect(api.saved).toEqual([
      { group: 'attention', text: 'Text of F1', sources: ['R1'], edited: false },
      { group: 'questions', text: 'My own question?', sources: ['R1'], edited: true },
    ]);
    expect(store.visit().notes).toHaveLength(1);
  });

  it('does not bring back removed lines when the rest is approved', () => {
    store.decide('summary-S1', 'removed');
    store.approveRest();
    expect(store.progress()).toEqual({ total: 5, approved: 4, open: 0, openSafety: 0 });
  });

  it('takes an emptied line as the original one', () => {
    store.rewrite('questions-Q1', '   ');
    expect(store.visit().lines.find(({ key }) => key === 'questions-Q1')?.text).toBe('Text of Q1');
  });

  it('says so when the connection breaks off without a result', async () => {
    api.events = [{ type: 'step', text: 'Read' }];
    await store.prepare();
    expect(store.visit()).toMatchObject({ state: 'stopped', problem: 'The connection was lost. Please try again.' });
  });

  it('says so when a record cannot be loaded', async () => {
    api.getRecord = async () => { throw new Error('Not reachable.'); };
    await store.select('maria');
    expect(store.problem()).toBe('Not reachable.');
  });

  it('explains why the agent stopped', async () => {
    api.events = [{ type: 'used-up', text: 'Back tomorrow.' }];
    await store.prepare();
    expect(store.visit()).toMatchObject({ state: 'stopped', problem: 'Back tomorrow.' });
  });
});
