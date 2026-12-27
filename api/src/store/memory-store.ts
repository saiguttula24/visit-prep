import { toChartNote, type Store, type StoredNote } from './store';

/** For development and tests. Everything is gone when the process ends. */
export function createMemoryStore(now: () => Date = () => new Date()): Store {
  const counters = new Map<string, { count: number; expiresAt: Date }>();
  let notes: StoredNote[] = [];

  const removeExpired = () => {
    const time = now();
    for (const [key, { expiresAt }] of counters) if (expiresAt <= time) counters.delete(key);
    notes = notes.filter(({ expiresAt }) => expiresAt > time);
  };

  return {
    async add(counter, amount, expiresAt) {
      removeExpired();
      const count = (counters.get(counter)?.count ?? 0) + amount;
      counters.set(counter, { count, expiresAt: counters.get(counter)?.expiresAt ?? expiresAt });
      return count;
    },
    async read(counter) {
      removeExpired();
      return counters.get(counter)?.count ?? 0;
    },
    async saveNote(note) {
      removeExpired();
      notes.unshift(structuredClone(note));
    },
    async getNotes(visitor, patientId) {
      removeExpired();
      return notes.filter((note) => note.visitor === visitor && note.patientId === patientId).map((note) => structuredClone(toChartNote(note)));
    },
    async removeNotes(visitor, patientId) {
      notes = notes.filter((note) => note.visitor !== visitor || note.patientId !== patientId);
    },
  };
}
