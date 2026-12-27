import { MongoClient, type Collection } from 'mongodb';
import { toChartNote, type Store, type StoredNote } from './store';

interface Counter {
  _id: string;
  count: number;
  expiresAt: Date;
}

type NoteDocument = Omit<StoredNote, 'id'> & { _id: string };

/** Loads something once and keeps it. A failed attempt is forgotten, so the next request tries again. */
export function remember<T>(load: () => Promise<T>): () => Promise<T> {
  let result: Promise<T> | undefined;
  return () => (result ??= load().catch((error: unknown) => {
    result = undefined;
    throw error;
  }));
}

/** Hosts often give an address without a database name, and MongoDB would then call the database "test". */
export const getDatabaseName = (uri: string) => (/^mongodb(?:\+srv)?:\/\/[^/]+\/[^?]/.test(uri) ? undefined : 'VisitPrep');

export function createMongoStore(uri: string): Store {
  // All requests share one connection. Once connected, the driver recovers from a lost one by itself.
  const connect = remember(async () => {
    const client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000, maxPoolSize: 5 });
    try {
      await client.connect();
      const database = client.db(getDatabaseName(uri));
      const counters: Collection<Counter> = database.collection('Counters');
      const notes: Collection<NoteDocument> = database.collection('ChartNotes');
      // MongoDB removes by itself what has expired
      await Promise.all([
        counters.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
        notes.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
        notes.createIndex({ visitor: 1, patientId: 1, savedAt: -1 }),
      ]);
      return { counters, notes };
    } catch (error) {
      await client.close().catch(() => {});
      throw error;
    }
  });

  return {
    async add(counter, amount, expiresAt) {
      const { counters } = await connect();
      const result = await counters.findOneAndUpdate({ _id: counter }, { $inc: { count: amount }, $setOnInsert: { expiresAt } }, { upsert: true, returnDocument: 'after' });
      return result?.count ?? amount;
    },
    async read(counter) {
      const { counters } = await connect();
      return (await counters.findOne({ _id: counter }))?.count ?? 0;
    },
    async saveNote({ id, ...note }) {
      const { notes } = await connect();
      await notes.insertOne({ _id: id, ...note });
    },
    async getNotes(visitor, patientId) {
      const { notes } = await connect();
      // MongoDB only cleans up once a minute, so the time counts here as well
      const found = await notes.find({ visitor, patientId, expiresAt: { $gt: new Date() } }).sort({ savedAt: -1 }).toArray();
      return found.map(({ _id, ...note }) => toChartNote({ id: _id, ...note }));
    },
    async removeNotes(visitor, patientId) {
      const { notes } = await connect();
      await notes.deleteMany({ visitor, patientId });
    },
  };
}
