import { Injectable } from '@angular/core';
import type { ChartNote, Patient, Preparation, PrepareEvent, RecordEntry, RuleInfo } from '../../../api/src/contract';

const VISITOR = 'visit-prep-visitor';

/** Approved lines belong to one browser. Other visitors never see them. */
function getVisitor(): string {
  try {
    const known = localStorage.getItem(VISITOR);
    if (known) return known;
    const created = crypto.randomUUID();
    localStorage.setItem(VISITOR, created);
    return created;
  } catch {
    return crypto.randomUUID(); // storage is blocked: the notes then only last until the page closes
  }
}

@Injectable({ providedIn: 'root' })
export class Api {
  private readonly headers = { 'x-visitor': getVisitor() };

  getStatus = () => this.request<{ available: boolean; left: number }>('/status');
  getPatients = () => this.request<Patient[]>('/patients');
  getRules = () => this.request<RuleInfo[]>('/rules');
  getRecord = (patient: string) => this.request<RecordEntry[]>(`/patients/${patient}/record`);
  getNotes = (patient: string) => this.request<ChartNote[]>(`/patients/${patient}/chart`);
  removeNotes = (patient: string) => this.request<void>(`/patients/${patient}/chart`, { method: 'DELETE' });

  saveNote(patient: string, lines: ChartNote['lines']): Promise<ChartNote> {
    return this.request(`/patients/${patient}/chart`, { method: 'POST', body: JSON.stringify({ lines }) });
  }

  async getRecording(patient: string): Promise<Preparation | undefined> {
    const response = await fetch(`/api/patients/${patient}/recorded`, { headers: this.headers });
    return response.ok ? response.json() : undefined;
  }

  /** The answer arrives line by line while the agent is still working. */
  async *prepare(patient: string): AsyncGenerator<PrepareEvent> {
    const response = await fetch(`/api/patients/${patient}/prepare`, { method: 'POST', headers: this.headers });
    if (!response.ok || !response.body) throw new Error(await this.readProblem(response));

    let rest = '';
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    for (;;) {
      const { done, value } = await reader.read();
      rest += value ?? '';
      const lines = rest.split('\n');
      rest = done ? '' : lines.pop()!;
      for (const line of lines) if (line.trim()) yield JSON.parse(line) as PrepareEvent;
      if (done) return;
    }
  }

  private async request<T>(path: string, options: RequestInit = {}): Promise<T> {
    const response = await fetch(`/api${path}`, { ...options, headers: { ...this.headers, 'Content-Type': 'application/json' } });
    if (!response.ok) throw new Error(await this.readProblem(response));
    return response.status === 204 ? (undefined as T) : response.json();
  }

  private async readProblem(response: Response): Promise<string> {
    const body = await response.json().catch(() => ({}));
    return body.message ?? 'The server cannot be reached right now. Please try again in a moment.';
  }
}
