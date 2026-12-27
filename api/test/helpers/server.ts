import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createApp, type Services } from '../../src/app';
import type { PrepareEvent } from '../../src/contract';
import { createMemoryStore } from '../../src/store/memory-store';
import { checkRules, getPatients, getRecord, play, rules, TODAY, type ToolUse } from './sample';

/** Waits for a server that was told to listen on a free port and returns its address. */
export async function listen(server: Server): Promise<string> {
  if (!server.listening) await new Promise<void>((resolve) => server.once('listening', resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

/** Starts the API with the sample patients, an AI that plays back replies, and a clock that a test can move. */
export async function startApi({ replies = [], ...services }: Partial<Services> & { replies?: (ToolUse[] | string | Error)[] } = {}) {
  const clock = { time: new Date('2026-12-27T10:00:00Z') };
  const now = () => new Date(clock.time);
  const store = createMemoryStore(now);
  const { askModel, requests } = play(replies);
  let calls = 0;
  const app = createApp({
    getPatients, getRecord, rules, checkRules, today: TODAY, recordings: {}, store, now,
    isModelAvailable: () => true,
    // Every preparation starts with the first reply again
    createModel: () => {
      const { askModel: fresh } = play(replies);
      return async (...request) => {
        calls++;
        return fresh(...request);
      };
    },
    ...services,
  });
  const server = app.listen(0, '127.0.0.1');
  const url = await listen(server);
  return {
    url, clock, store, askModel, requests,
    countCalls: () => calls,
    close: () => new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    }),
  };
}

export async function readEvents(response: Response): Promise<PrepareEvent[]> {
  return (await response.text()).split('\n').filter(Boolean).map((line) => JSON.parse(line) as PrepareEvent);
}
