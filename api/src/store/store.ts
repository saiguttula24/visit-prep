import type { ChartNote } from '../contract';

export interface StoredNote extends ChartNote {
  /** The random id of the browser that saved it */
  visitor: string;
  expiresAt: Date;
}

/** What has to outlive a request: MongoDB keeps it, or the memory of this process if there is no database. */
export interface Store {
  /** Adds to a counter and returns the new number. The counter is gone after `expiresAt`. */
  add(counter: string, amount: number, expiresAt: Date): Promise<number>;
  /** 0 if nobody has counted yet */
  read(counter: string): Promise<number>;
  saveNote(note: StoredNote): Promise<void>;
  /** Newest first, without the ones that have expired */
  getNotes(visitor: string, patientId: string): Promise<ChartNote[]>;
  removeNotes(visitor: string, patientId: string): Promise<void>;
}

/** The note without what is nobody's business outside the server */
export const toChartNote = ({ id, patientId, savedAt, lines }: StoredNote): ChartNote => ({ id, patientId, savedAt, lines });
