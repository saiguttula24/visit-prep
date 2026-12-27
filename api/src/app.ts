import { randomUUID } from 'node:crypto';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import type { Finding, Patient, Preparation, PrepareEvent, RecordEntry, RuleInfo } from './contract';
import { prepareVisit } from './agent/agent';
import { createModel, FreeUsageUsedUp, isModelAvailable, type AskModel } from './agent/model';
import { CLINIC_DAY, getPatients, getRecord } from './record';
import { recordings } from './recorded';
import { checkRules, rules, type RuleInput } from './rules';
import { readChartLines } from './store/chart-lines';
import { createLimits, PREPARATIONS_PER_DAY } from './store/limits';
import { createMemoryStore } from './store/memory-store';
import { createMongoStore } from './store/mongo-store';
import { toChartNote, type Store, type StoredNote } from './store/store';

/** Hosts such as Vercel stop a request after five minutes. Until then the visitor should have an answer. */
const LONGEST_RUN = 4 * 60 * 1000;
const NOTES_PER_PATIENT = 10;
const NOTES_LAST = 24 * 60 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Everything the API needs from the rest of the project. Tests bring their own. */
export interface Services {
  getPatients: () => Patient[];
  getRecord: (patientId: string) => RecordEntry[];
  rules: RuleInfo[];
  checkRules: (input: RuleInput) => Finding[];
  /** The clinic day, YYYY-MM-DD */
  today: string;
  recordings: Record<string, Preparation | null | undefined>;
  store: Store;
  isModelAvailable: () => boolean;
  /** A new one for every preparation */
  createModel: () => AskModel;
  now: () => Date;
}

/** An answer other than success. The message is written for the visitor. */
class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

/** Visitors are told apart by their address. Vercel sets this header itself, so nobody can pretend to be somebody else. */
function getAddress(req: Request): string {
  const forwarded = String(req.headers['x-forwarded-for'] ?? '').split(',')[0]?.trim();
  return forwarded || req.ip || 'unknown';
}

/** Notes belong to one browser, which made up this id by itself. */
function getVisitor(req: Request): string {
  const visitor = req.get('x-visitor') ?? '';
  if (!UUID.test(visitor)) throw new HttpError(400, 'The header x-visitor has to contain a UUID.');
  return visitor.toLowerCase();
}

export function createApp(services: Services): Express {
  const { store, now } = services;
  const limits = createLimits(store, now);
  const app = express();
  app.disable('x-powered-by');

  function findPatient(req: Request): Patient {
    const patient = services.getPatients().find(({ id }) => id === req.params.id);
    if (!patient) throw new HttpError(404, 'There is no such patient.');
    return patient;
  }

  /** Without the database the rest of the website still works, so this is not a failure of the whole server. */
  const fromStore = <T>(work: Promise<T>): Promise<T> => work.catch((error: unknown) => {
    console.error('Error using the store:', error);
    throw new HttpError(503, 'Notes cannot be saved or read right now. Please try again in a moment.');
  });

  app.get('/api/status', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const [isUsedUp, left] = await Promise.all([limits.isUsedUp(), limits.getLeft(getAddress(req))]);
      res.json({ available: services.isModelAvailable() && !isUsedUp, left });
    } catch (error) {
      // Nobody can count without the store, so there are only recorded preparations.
      console.error('Error reading the limits:', error);
      res.json({ available: false, left: 0 });
    }
  });

  app.get('/api/patients', (_req, res) => void res.json(services.getPatients()));
  app.get('/api/rules', (_req, res) => void res.json(services.rules));
  app.get('/api/patients/:id/record', (req, res) => void res.json(services.getRecord(findPatient(req).id)));

  app.get('/api/patients/:id/recorded', (req, res) => {
    const recording = services.recordings[findPatient(req).id];
    if (!recording) throw new HttpError(404, 'There is no recorded preparation for this patient yet.');
    res.json(recording);
  });

  // Answers with one JSON object per line (see PrepareEvent), so the visitor can follow the agent.
  app.post('/api/patients/:id/prepare', async (req, res) => {
    const patient = findPatient(req), address = getAddress(req);
    if (!services.isModelAvailable()) throw new HttpError(503, 'Live preparations are not set up on this server.');

    res.status(200).set({ 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
    res.flushHeaders();
    // Whoever closes the page does not use up more of the free amount.
    const stop = new AbortController();
    res.on('close', () => stop.abort());
    const send = (event: PrepareEvent) => {
      if (!stop.signal.aborted) res.write(`${JSON.stringify(event)}\n`);
    };

    // Counted after every reply and not at the end, so the units of a run that fails or is left are not lost.
    const model = services.createModel();
    const askModel: AskModel = async (messages, tools, signal) => {
      const reply = await model(messages, tools, signal);
      await limits.addUnits(reply.units).catch((error) => console.error('Error counting the units:', error));
      return reply;
    };

    let isCounted = false;
    try {
      if (await limits.isUsedUp()) throw new FreeUsageUsedUp('The share of this project is used up for today');
      const left = await limits.takePreparation(address);
      if (left === undefined) {
        send({ type: 'limit', text: `You have used your ${PREPARATIONS_PER_DAY} live preparations for today. You can start new ones tomorrow.` });
        return;
      }
      isCounted = true;

      const record = services.getRecord(patient.id);
      const { preparation, calls, inputTokens, units } = await prepareVisit({
        patient, record, today: services.today, askModel, signal: AbortSignal.any([stop.signal, AbortSignal.timeout(LONGEST_RUN)]),
        ruleCount: services.rules.length,
        checkRules: (facts) => services.checkRules({ patient, record, facts, today: services.today }),
        onStep: (text) => send({ type: 'step', text }),
      });
      console.log(`Prepared ${patient.id}: ${calls} calls, ${inputTokens} input tokens, ${Math.round(units)} units, ${preparation.removed.length} statements removed`);
      send({ type: 'preparation', preparation, left });
    } catch (error) {
      // Leaving is not a failure, so that run stays counted.
      if (stop.signal.aborted) return;
      if (isCounted) await limits.giveBack(address).catch(() => {});
      if (error instanceof FreeUsageUsedUp) {
        await limits.setUsedUp().catch(() => {});
        send({ type: 'used-up', text: 'The free amount of AI for today is used up. It starts again at midnight UTC.' });
      } else {
        console.error(`Error preparing ${patient.id}:`, error);
        send({ type: 'error', text: 'The AI could not finish this preparation. It does not count towards your limit, so please try again in a moment.' });
      }
    } finally {
      res.end();
    }
  });

  app.route('/api/patients/:id/chart')
    .all((_req, res, next) => {
      res.set('Cache-Control', 'no-store');
      next();
    })
    .get(async (req, res) => {
      const patient = findPatient(req), visitor = getVisitor(req);
      res.json(await fromStore(store.getNotes(visitor, patient.id)));
    })
    .post(express.json({ limit: '50kb' }), async (req, res) => {
      const patient = findPatient(req), visitor = getVisitor(req);
      const input = readChartLines(req.body, services.getRecord(patient.id));
      if ('problem' in input) throw new HttpError(400, input.problem);
      if ((await fromStore(store.getNotes(visitor, patient.id))).length >= NOTES_PER_PATIENT) {
        throw new HttpError(409, `There are ${NOTES_PER_PATIENT} notes for this patient already. Remove them before you save another one.`);
      }
      if (!(await fromStore(limits.takeSave(getAddress(req))))) throw new HttpError(429, 'You have saved a lot of notes today. You can save new ones tomorrow.');

      const savedAt = now();
      const note: StoredNote = { id: randomUUID(), patientId: patient.id, savedAt: savedAt.toISOString(), lines: input.lines, visitor, expiresAt: new Date(savedAt.getTime() + NOTES_LAST) };
      await fromStore(store.saveNote(note));
      res.status(201).json(toChartNote(note));
    })
    .delete(async (req, res) => {
      const patient = findPatient(req), visitor = getVisitor(req);
      await fromStore(store.removeNotes(visitor, patient.id));
      res.status(204).end();
    });

  app.use((_req, res) => void res.status(404).json({ message: 'This address does not exist.' }));

  app.use((error: { status?: number; type?: string; message?: string }, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(error);
    const status = error.status ?? 500;
    if (status >= 500 && !(error instanceof HttpError)) console.error(`Error answering ${req.method} ${req.path}:`, error);
    const message = error instanceof HttpError ? error.message
      : error.type === 'entity.too.large' ? 'This is too much for one note.'
        : error.type === 'entity.parse.failed' ? 'The request does not contain valid JSON.'
          : status < 500 ? 'The request is not valid.' : 'Something went wrong. Please try again in a moment.';
    res.status(status).json({ message });
  });

  return app;
}

// Vercel starts the app from this file. Nothing connects to a database before the first request needs it.
export default createApp({
  getPatients, getRecord, rules, checkRules, today: CLINIC_DAY, recordings, isModelAvailable, createModel, now: () => new Date(),
  store: process.env.MONGODB_URI ? createMongoStore(process.env.MONGODB_URI) : createMemoryStore(),
});
