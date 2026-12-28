import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { after, afterEach, before, beforeEach, describe, mock, test } from 'node:test';
import { createStandIn, type Mode } from '../scripts/stand-in';
import { createModel, FreeUsageUsedUp, isModelAvailable, type ChatMessage } from '../src/agent/model';
import type { ChartNote, Patient, Preparation, PrepareEvent, RecordEntry } from '../src/contract';
import { createLimits } from '../src/store/limits';
import { createMemoryStore } from '../src/store/memory-store';
import { getDatabaseName, remember } from '../src/store/mongo-store';
import type { Store } from '../src/store/store';
import { checkFacts, goodBrief, readAll, rules, say, write, type ToolUse } from './helpers/sample';
import { listen, readEvents, startApi } from './helpers/server';

type Api = Awaited<ReturnType<typeof startApi>>;

const goodRun: ToolUse[][] = [[readAll], [checkFacts({ fact: 'numb-or-tingling-feet', source: 'R20' })], [write()]];
const VISITOR = '3b241101-e2bb-4255-8caf-4136c566a962';
const OTHER_VISITOR = '9f1b7c1e-5a7d-4b7e-8b1e-2f8f4f0f9a11';

let api: Api;
const start = async (options: Parameters<typeof startApi>[0] = {}) => (api = await startApi({ replies: goodRun, ...options }));
const get = (path: string, headers: Record<string, string> = {}) => fetch(`${api.url}${path}`, { headers });
const prepare = (id = 'nora', address = '203.0.113.7') => fetch(`${api.url}/api/patients/${id}/prepare`, { method: 'POST', headers: { 'x-forwarded-for': address } });
const getStatus = async (address = '203.0.113.7') => (await get('/api/status', { 'x-forwarded-for': address })).json();
const readMessage = async (response: Response) => ((await response.json()) as { message: string }).message;
const last = (events: PrepareEvent[]) => events[events.length - 1];

let log: ReturnType<typeof mock.method>, errors: ReturnType<typeof mock.method>;
beforeEach(() => {
  log = mock.method(console, 'log', () => {});
  errors = mock.method(console, 'error', () => {});
});
afterEach(async () => {
  await api?.close();
  mock.restoreAll();
});

describe('reading', () => {
  test('patients, records and rules', async () => {
    await start();
    assert.deepEqual((await (await get('/api/patients')).json() as Patient[]).map(({ id }) => id), ['nora', 'mia', 'leo']);
    const record = await (await get('/api/patients/nora/record')).json() as RecordEntry[];
    assert.equal(record.length, 22);
    assert.equal(record[8]?.id, 'R9');
    assert.deepEqual(await (await get('/api/rules')).json(), rules);
  });

  test('a recorded preparation, once there is one', async () => {
    const recording = { patientId: 'nora', steps: ['Reading'] } as unknown as Preparation;
    await start({ recordings: { nora: recording, mia: null } });
    assert.deepEqual(await (await get('/api/patients/nora/recorded')).json(), recording);
    for (const id of ['mia', 'leo']) {
      const response = await get(`/api/patients/${id}/recorded`);
      assert.equal(response.status, 404);
      assert.match(await readMessage(response), /no recorded preparation/);
    }
  });

  test('unknown patients and addresses are answered with a message', async () => {
    await start();
    for (const path of ['/api/patients/nobody/record', '/api/patients/constructor/record', '/api/patients/nobody/recorded', '/api/patients/nobody/chart', '/api/something', '/']) {
      const response = await get(path);
      assert.equal(response.status, 404, path);
      assert.equal(typeof await readMessage(response), 'string', path);
    }
    assert.equal((await prepare('nobody')).status, 404);
    assert.equal((await get('/api/patients/%E0%A4%A/record')).status, 400);
  });

  test('an unexpected error shows no details', async () => {
    await start({ getRecord: () => { throw new Error('secret path /home/me'); } });
    const response = await get('/api/patients/nora/record');
    assert.equal(response.status, 500);
    assert.deepEqual(await response.json(), { message: 'Something went wrong. Please try again in a moment.' });
    assert.equal(response.headers.get('x-powered-by'), null);
    assert.equal(response.headers.get('access-control-allow-origin'), null);
    assert.equal(errors.mock.callCount(), 1);
  });
});

describe('preparing', () => {
  test('sends one JSON object per line: the steps, then the preparation', async () => {
    await start();
    const response = await prepare();
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type') ?? '', /^application\/x-ndjson/);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const events = await readEvents(response), end = last(events);
    assert.ok(events.slice(0, -1).every(({ type }) => type === 'step'));
    assert.ok(end?.type === 'preparation');
    assert.equal(end.left, 4);
    assert.equal(end.preparation.patientId, 'nora');
    assert.deepEqual(end.preparation.steps, events.flatMap((event) => (event.type === 'step' ? [event.text] : [])));
    assert.equal(end.preparation.brief.attention[0]?.rule, 'feet');
    assert.equal(log.mock.callCount(), 1);
  });

  test('steps arrive while the AI is still working', async () => {
    let finish = () => {};
    const isAllowed = new Promise<void>((resolve) => (finish = resolve));
    await start({ createModel: () => async () => {
      await isAllowed;
      throw new Error('The rest does not matter');
    } });
    const reader = (await prepare()).body?.getReader();
    const { value } = await reader?.read() ?? {};
    assert.deepEqual(JSON.parse(new TextDecoder().decode(value)), { type: 'step', text: 'Opening the record of Nora Berg' });
    finish();
    assert.match(new TextDecoder().decode((await reader?.read())?.value), /"type":"error"/);
  });

  test('five times a day for each visitor', async () => {
    await start();
    for (const left of [4, 3, 2, 1, 0]) {
      const end = last(await readEvents(await prepare()));
      assert.ok(end?.type === 'preparation');
      assert.equal(end.left, left);
    }
    const calls = api.countCalls();
    for (let attempt = 0; attempt < 3; attempt++) {
      const events = await readEvents(await prepare());
      assert.deepEqual(events.map(({ type }) => type), ['limit']);
    }
    assert.equal(api.countCalls(), calls, 'the AI is not asked any more');
    assert.deepEqual(await getStatus(), { available: true, left: 0 });

    assert.equal(last(await readEvents(await prepare('leo', '203.0.113.8')))?.type, 'preparation', 'somebody else');
    api.clock.time = new Date('2026-12-28T00:00:01Z');
    assert.deepEqual(await getStatus(), { available: true, left: 5 });
    assert.equal(last(await readEvents(await prepare()))?.type, 'preparation', 'the next day');
  });

  test('a run that fails does not count, but its units do', async () => {
    const { AI_UNITS_PER_DAY } = process.env;
    process.env.AI_UNITS_PER_DAY = '15';
    try {
      await start({ replies: [[readAll], [checkFacts()], new Error('500: secret details')] });
      const end = last(await readEvents(await prepare()));
      assert.ok(end?.type === 'error');
      assert.doesNotMatch(end.text, /secret/);
      // Two replies of 10 units each are more than 15
      assert.deepEqual(await getStatus(), { available: false, left: 5 });
      assert.deepEqual((await readEvents(await prepare('leo', '203.0.113.9'))).map(({ type }) => type), ['used-up'], 'the units are shared by everybody');
    } finally {
      if (AI_UNITS_PER_DAY === undefined) delete process.env.AI_UNITS_PER_DAY;
      else process.env.AI_UNITS_PER_DAY = AI_UNITS_PER_DAY;
    }
  });

  test('ends for everybody for an hour when the provider says that the free amount is gone', async () => {
    await start({ replies: [new FreeUsageUsedUp('used up')] });
    const end = last(await readEvents(await prepare()));
    assert.ok(end?.type === 'used-up');
    assert.match(end.text, /midnight UTC/);
    assert.deepEqual(await getStatus(), { available: false, left: 5 });
    assert.deepEqual((await readEvents(await prepare())).map(({ type }) => type), ['used-up']);
    assert.equal(api.countCalls(), 1);
    const refused = api.clock.time.getTime(), minute = 60_000;
    api.clock.time = new Date(refused + 59 * minute);
    assert.deepEqual(await getStatus(), { available: false, left: 5 });
    api.clock.time = new Date(refused + 61 * minute);
    assert.deepEqual(await getStatus(), { available: true, left: 5 });
  });

  test('stops when the visitor leaves, and the run stays counted', async () => {
    let left = () => {};
    const hasLeft = new Promise<void>((resolve) => (left = resolve));
    let calls = 0;
    await start({ createModel: () => (_messages, _tools, signal) => {
      calls++;
      return new Promise((_resolve, reject) => signal?.addEventListener('abort', () => {
        left();
        reject(signal.reason);
      }));
    } });
    const visitor = new AbortController();
    const response = await fetch(`${api.url}/api/patients/nora/prepare`, { method: 'POST', headers: { 'x-forwarded-for': '203.0.113.7' }, signal: visitor.signal });
    await response.body?.getReader().read();
    visitor.abort();
    await hasLeft;
    assert.equal(calls, 1);
    assert.deepEqual(await getStatus(), { available: true, left: 4 });
    assert.equal(errors.mock.callCount(), 0);
  });

  test('is not offered without an AI', async () => {
    await start({ isModelAvailable: () => false });
    assert.deepEqual(await getStatus(), { available: false, left: 5 });
    const response = await prepare();
    assert.equal(response.status, 503);
    assert.match(await readMessage(response), /not set up/);
  });
});

describe('the chart', () => {
  const line = { group: 'summary', text: 'HbA1c was 8.4 %.', sources: ['R9'], edited: false };
  const chart = (method = 'GET', body?: unknown, { visitor = VISITOR, id = 'nora' } = {}) => fetch(`${api.url}/api/patients/${id}/chart`, {
    method, headers: { 'x-visitor': visitor, 'Content-Type': 'application/json' }, ...(body !== undefined && { body: typeof body === 'string' ? body : JSON.stringify(body) }),
  });
  const readNotes = async (options = {}) => (await chart('GET', undefined, options)).json() as Promise<ChartNote[]>;

  test('keeps the approved lines for this visitor and patient', async () => {
    await start();
    const response = await chart('POST', { lines: [{ ...line, text: '  HbA1c was 8.4 %. ', sources: ['R9', 'R9'], extra: 'x' }, { group: 'message', text: 'Hello Nora', sources: [], edited: true }], visitor: OTHER_VISITOR });
    assert.equal(response.status, 201);
    const saved = await response.json() as ChartNote;
    assert.deepEqual(Object.keys(saved).sort(), ['id', 'lines', 'patientId', 'savedAt']);
    assert.deepEqual(saved.lines, [line, { group: 'message', text: 'Hello Nora', sources: [], edited: true }]);
    assert.equal(saved.savedAt, '2026-12-27T10:00:00.000Z');

    api.clock.time = new Date('2026-12-27T11:00:00Z');
    const second = await (await chart('POST', { lines: [line] })).json() as ChartNote;
    assert.deepEqual(await readNotes(), [second, saved], 'newest first');
    assert.deepEqual(await readNotes({ visitor: VISITOR.toUpperCase() }), [second, saved]);
    assert.deepEqual(await readNotes({ visitor: OTHER_VISITOR }), []);
    assert.deepEqual(await readNotes({ id: 'leo' }), []);
  });

  test('removes the notes of this visitor and patient only', async () => {
    await start();
    await chart('POST', { lines: [line] });
    await chart('POST', { lines: [line] }, { visitor: OTHER_VISITOR });
    await chart('POST', { lines: [{ ...line, sources: ['R2'] }] }, { id: 'leo' });
    const response = await chart('DELETE');
    assert.equal(response.status, 204);
    assert.deepEqual([(await readNotes()).length, (await readNotes({ visitor: OTHER_VISITOR })).length, (await readNotes({ id: 'leo' })).length], [0, 1, 1]);
  });

  test('forgets notes after 24 hours', async () => {
    await start();
    await chart('POST', { lines: [line] });
    api.clock.time = new Date('2026-12-28T09:59:59Z');
    assert.equal((await readNotes()).length, 1);
    api.clock.time = new Date('2026-12-28T10:00:00Z');
    assert.equal((await readNotes()).length, 0);
  });

  test('has room for ten notes', async () => {
    await start();
    for (let count = 0; count < 10; count++) assert.equal((await chart('POST', { lines: [line] })).status, 201);
    const response = await chart('POST', { lines: [line] });
    assert.equal(response.status, 409);
    assert.match(await readMessage(response), /10 notes/);
    assert.equal((await chart('POST', { lines: [{ ...line, sources: ['R2'] }] }, { id: 'leo' })).status, 201);
    await chart('DELETE');
    assert.equal((await chart('POST', { lines: [line] })).status, 201);
  });

  test('accepts nothing but approved lines of this record', async () => {
    await start();
    const cases: [body: unknown, reason: RegExp][] = [
      [{}, /list called "lines"/],
      [[line], /list called "lines"/],
      [{ lines: 'all' }, /list called "lines"/],
      [{ lines: [] }, /at least one line/],
      [{ lines: Array(41).fill(line) }, /up to 40 lines/],
      [{ lines: [line, null] }, /^Line 2: it has to be an object/],
      [{ lines: [{ ...line, group: 'diagnosis' }] }, /^Line 1: the group has to be one of/],
      [{ lines: [{ ...line, group: 'toString' }] }, /the group has to be one of/],
      [{ lines: [{ ...line, text: '   ' }] }, /the text is missing/],
      [{ lines: [{ ...line, text: { $ne: '' } }] }, /the text is missing/],
      [{ lines: [{ ...line, text: 'x'.repeat(1001) }] }, /up to 1000 characters/],
      [{ lines: [{ ...line, sources: ['R99'] }] }, /sources have to be lines of this record/],
      [{ lines: [{ ...line, sources: 'R9' }] }, /sources have to be lines of this record/],
      [{ lines: [{ ...line, sources: [] }] }, /at least one source/],
      [{ lines: [{ ...line, edited: 'no' }] }, /"edited" has to be/],
      ['{"lines": [', /valid JSON/],
    ];
    for (const [body, reason] of cases) {
      const response = await chart('POST', body);
      assert.equal(response.status, 400, String(reason));
      assert.match(await readMessage(response), reason);
    }
    assert.equal((await chart('POST', { lines: [{ ...line, text: 'x'.repeat(1000) }] })).status, 201);
    assert.equal((await chart('POST', { lines: Array(40).fill({ ...line, text: 'x'.repeat(1000) }) })).status, 201);
    assert.equal((await chart('POST', { lines: Array(40).fill({ ...line, text: 'x'.repeat(2000) }) })).status, 413);
    assert.equal((await readNotes()).length, 2);
  });

  test('needs a visitor and a known patient', async () => {
    await start();
    for (const method of ['GET', 'POST', 'DELETE']) {
      const body = method === 'POST' ? { lines: [line] } : undefined;
      for (const visitor of ['', 'me', '../../etc', '00000000-0000-0000-0000-000000000000']) assert.equal((await chart(method, body, { visitor })).status, 400, `${method} ${visitor}`);
      assert.equal((await chart(method, body, { id: 'nobody' })).status, 404, method);
    }
  });

  test('nobody can fill up the database with ever new visitors', async () => {
    await start();
    for (let count = 0; count < 100; count++) assert.equal((await chart('POST', { lines: [line] }, { visitor: randomUUID() })).status, 201);
    const response = await chart('POST', { lines: [line] }, { visitor: randomUUID() });
    assert.equal(response.status, 429);
    assert.match(await readMessage(response), /tomorrow/);
  });
});

describe('without the database', () => {
  const broken: Store = { ...createMemoryStore() };
  for (const name of ['add', 'read', 'saveNote', 'getNotes', 'removeNotes'] as const) broken[name] = async () => { throw new Error('connect ECONNREFUSED 10.0.0.1:27017'); };

  test('patients can still be read, and the rest says what is wrong', async () => {
    await start({ store: broken });
    assert.equal((await get('/api/patients')).status, 200);
    assert.deepEqual(await getStatus(), { available: false, left: 0 });
    const response = await get('/api/patients/nora/chart', { 'x-visitor': VISITOR });
    assert.equal(response.status, 503);
    assert.doesNotMatch(await readMessage(response), /10\.0\.0\.1/);
  });

  test('nobody uses the AI without being counted', async () => {
    await start({ store: broken });
    assert.deepEqual((await readEvents(await prepare())).map(({ type }) => type), ['error']);
    assert.equal(api.countCalls(), 0);
  });
});

describe('storage', () => {
  test('addresses are only stored scrambled', async () => {
    const store = createMemoryStore(), names: string[] = [];
    const limits = createLimits({ ...store, add: (name, ...rest) => (names.push(name), store.add(name, ...rest)) });
    await limits.takePreparation('203.0.113.7');
    await limits.takePreparation('203.0.113.8');
    await limits.addUnits(12.5);
    assert.equal(new Set(names).size, 3);
    assert.ok(names.every((name) => !name.includes('203.0.113')));
    assert.match(names[0] ?? '', /^preparations [0-9a-f]{64}$/);
  });

  test('a counter ends at midnight, whoever adds to it later', async () => {
    let time = new Date('2026-12-27T23:59:00Z');
    const store = createMemoryStore(() => time);
    assert.equal(await store.add('a', 2, new Date('2026-12-28T00:00:00Z')), 2);
    assert.equal(await store.add('a', 1, new Date('2026-12-29T00:00:00Z')), 3);
    time = new Date('2026-12-28T00:00:00Z');
    assert.equal(await store.read('a'), 0);
    assert.equal(await store.add('a', 1, new Date('2026-12-29T00:00:00Z')), 1);
  });

  test('the limit of units can be set, also to zero', async () => {
    const { AI_UNITS_PER_DAY } = process.env;
    const limits = createLimits(createMemoryStore());
    for (const [setting, isUsedUp] of [['0', true], ['', false], ['abc', false], ['2999', true], ['3001', false]] as const) {
      process.env.AI_UNITS_PER_DAY = setting;
      if (setting === '2999') await limits.addUnits(3000 - 0.5);
      assert.equal(await limits.isUsedUp(), isUsedUp, setting);
    }
    if (AI_UNITS_PER_DAY === undefined) delete process.env.AI_UNITS_PER_DAY;
    else process.env.AI_UNITS_PER_DAY = AI_UNITS_PER_DAY;
  });

  test('a failed connection is tried again, a good one is kept', async () => {
    let attempts = 0;
    const connect = remember(async () => {
      attempts++;
      if (attempts === 1) throw new Error('no connection');
      return attempts;
    });
    await assert.rejects(Promise.all([connect(), connect()]), /no connection/);
    assert.deepEqual([await connect(), await connect()], [2, 2]);
  });

  test('the database is called VisitPrep unless the address names one', () => {
    assert.equal(getDatabaseName('mongodb://localhost:27017'), 'VisitPrep');
    assert.equal(getDatabaseName('mongodb+srv://name:word@host.example.net/?appName=x'), 'VisitPrep');
    assert.equal(getDatabaseName('mongodb+srv://name:word@host.example.net/Other?appName=x'), undefined);
  });
});

describe('the connection to the AI', () => {
  const settings = ['AI_API_URL', 'AI_MODEL', 'CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN'];
  const saved = Object.fromEntries(settings.map((name) => [name, process.env[name]]));
  let server: Server, answers: { status: number; body: unknown; delay?: number }[], received: { url?: string; token?: string; gateway?: unknown; price?: unknown; body: { model: string; tools: object[] } }[];
  const messages: ChatMessage[] = [{ role: 'user', content: 'Hello' }];

  before(async () => {
    server = createServer((request, response) => {
      let text = '';
      request.on('data', (part) => (text += part));
      request.on('end', () => {
        received.push({ url: request.url, token: request.headers.authorization, gateway: request.headers['cf-aig-gateway-id'], price: request.headers['cf-aig-custom-cost'], body: JSON.parse(text) });
        const { status, body, delay = 0 } = answers.shift() ?? { status: 500, body: {} };
        setTimeout(() => response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body)), delay);
      });
    }).listen(0, '127.0.0.1');
    await listen(server);
  });
  beforeEach(async () => {
    settings.forEach((name) => delete process.env[name]);
    process.env.AI_API_URL = `${await listen(server)}/v1/`;
    process.env.CLOUDFLARE_API_TOKEN = 'test-token';
    received = [];
    answers = [];
  });
  after(() => {
    server.close();
    for (const name of settings) {
      if (saved[name] === undefined) delete process.env[name];
      else process.env[name] = saved[name];
    }
  });

  test('is available with an account and a token, or with another address', () => {
    assert.equal(isModelAvailable(), true);
    delete process.env.AI_API_URL;
    assert.equal(isModelAvailable(), false);
    process.env.CLOUDFLARE_ACCOUNT_ID = 'account';
    assert.equal(isModelAvailable(), true);
    delete process.env.CLOUDFLARE_API_TOKEN;
    assert.equal(isModelAvailable(), false);
  });

  test('reads tools, also with arguments that are no text, and counts the units', async () => {
    answers = [{ status: 200, body: {
      choices: [{ message: { content: null, tool_calls: [{ function: { name: 'read_record', arguments: { sections: ['visits'] } } }, { id: 'x', function: {} }] } }],
      usage: { prompt_tokens: 2000, completion_tokens: 100 },
    } }];
    const reply = await createModel()(messages, []);
    assert.deepEqual(reply, {
      content: '', toolCalls: [{ id: 'call_0', type: 'function', function: { name: 'read_record', arguments: '{"sections":["visits"]}' } }],
      model: '@cf/zai-org/glm-4.7-flash', inputTokens: 2000, units: (2000 * 5500 + 100 * 36400) / 1e6,
    });
    assert.deepEqual([received[0]?.url, received[0]?.token], ['/v1/chat/completions', 'Bearer test-token']);
  });

  test('changes to the second model when the first is gone, and stays there', async () => {
    const good = { status: 200, body: { choices: [{ message: { content: 'Hi' } }] } };
    answers = [{ status: 410, body: {} }, good, good];
    const askModel = createModel();
    assert.equal((await askModel(messages, [])).model, '@cf/google/gemma-4-26b-a4b-it');
    await askModel(messages, []);
    assert.deepEqual(received.map(({ body: { model } }) => model), ['@cf/zai-org/glm-4.7-flash', '@cf/google/gemma-4-26b-a4b-it', '@cf/google/gemma-4-26b-a4b-it']);
  });

  describe('when the first model is slow', () => {
    const [first, second] = ['@cf/zai-org/glm-4.7-flash', '@cf/google/gemma-4-26b-a4b-it'];
    const say = (content: string, delay = 0) => ({ status: 200, delay, body: { choices: [{ message: { content } }], usage: { prompt_tokens: 1000, completion_tokens: 100 } } });

    test('the second one gets the same question, and the faster answer counts', async () => {
      answers = [say('late', 400), say('quick'), say('back again')];
      const askModel = createModel(undefined, 50), start = Date.now();
      const reply = await askModel(messages, []);
      assert.deepEqual([reply.content, reply.model], ['quick', second]);
      assert.ok(Date.now() - start < 350, 'nobody waits for the slow one');
      assert.equal(reply.units, (1000 * 9091 + 100 * 27273) / 1e6 + (1000 * 5500) / 1e6, 'what the slow one has read counts as well');
      assert.equal((await askModel(messages, [])).model, first, 'being slow once is no reason to leave it out');
      assert.deepEqual(received.map(({ body: { model } }) => model), [first, second, first]);
    });

    test('it can still be the faster one', async () => {
      answers = [say('a bit late', 120), say('too late', 600)];
      const reply = await createModel(undefined, 50)(messages, []);
      assert.deepEqual([reply.content, reply.model], ['a bit late', first]);
      assert.equal(reply.units, (1000 * 5500 + 100 * 36400) / 1e6 + (1000 * 9091) / 1e6);
    });

    test('one failure is no problem, two are', async () => {
      const gone = { status: 410, body: {}, delay: 100 }, usedUp = { status: 429, body: { errors: [{ code: 3036 }] }, delay: 100 };
      answers = [gone, say('saved', 150)];
      assert.equal((await createModel(undefined, 50)(messages, [])).content, 'saved');
      answers = [usedUp, usedUp];
      await assert.rejects(createModel(undefined, 50)(messages, []), FreeUsageUsedUp);
    });
  });

  test('asks through a gateway if one is set, which also hears the price', async () => {
    const good = { status: 200, body: { choices: [{ message: { content: 'Hi' } }] } };
    answers = [good, good];
    await createModel()(messages, []);
    process.env.CLOUDFLARE_GATEWAY = 'my-gateway';
    try {
      await createModel()(messages, []);
    } finally {
      delete process.env.CLOUDFLARE_GATEWAY;
    }
    assert.deepEqual(received.map(({ gateway }) => gateway), [undefined, 'my-gateway']);
    assert.equal(received[0]?.price, undefined);
    const price = JSON.parse(String(received[1]?.price)) as Record<string, number>;
    assert.deepEqual([price.per_token_in, price.per_token_out].map((dollars) => (dollars! * 1e6).toFixed(4)), ['0.0605', '0.4004']);
  });

  test('tries an overloaded model twice', async () => {
    answers = [{ status: 429, body: { errors: [{ code: 3040 }] } }, { status: 200, body: { choices: [{ message: { content: 'Hi' } }] } }];
    assert.equal((await createModel()(messages, [])).content, 'Hi');
    assert.equal(received.length, 2);
  });

  for (const code of [2045, 3036, 4006]) {
    test(`knows when the free amount is gone, and does not ask the second model then (code ${code})`, async () => {
      answers = [{ status: 429, body: { errors: [{ code, message: 'You have used up your daily free allocation' }] } }];
      await assert.rejects(createModel()(messages, []), FreeUsageUsedUp);
      assert.equal(received.length, 1);
    });
  }

  test('AI_MODEL is the only model, and a wrong request is not repeated', async () => {
    process.env.AI_MODEL = 'my-model';
    answers = [{ status: 400, body: { errors: [{ message: 'Bad request' }] } }];
    await assert.rejects(createModel()(messages, []), /my-model answered with 400/);
    assert.equal(received.length, 1);
  });

  describe('together with the stand-in', () => {
    const run = async (mode: Mode, id = 'nora') => {
      const standIn = createStandIn(mode).listen(0, '127.0.0.1');
      process.env.AI_API_URL = `${await listen(standIn)}/v1`;
      process.env.AI_MODEL = 'stand-in';
      try {
        await start({ createModel, isModelAvailable });
        return last(await readEvents(await prepare(id)));
      } finally {
        standIn.close();
        standIn.closeAllConnections();
      }
    };

    test('every sample patient gets a preparation without a removed statement', async () => {
      for (const id of ['nora', 'mia', 'leo']) {
        const end = await run('right', id);
        await api.close();
        assert.ok(end?.type === 'preparation', id);
        assert.deepEqual(end.preparation.removed, [], id);
        assert.equal(end.preparation.model, 'stand-in');
        assert.ok(end.preparation.brief.summary.length >= 2 && end.preparation.brief.questions.length >= 2, id);
      }
    });

    test('its mistakes are found', async () => {
      const end = await run('stubborn');
      assert.ok(end?.type === 'preparation');
      assert.deepEqual(end.preparation.removed.map(({ reason }) => reason.split(' ')[0]), ['“11.4', 'Denies']);
      assert.ok(end.preparation.brief.summary.every(({ text }) => !text.includes('11.4')));
    });

    test('it can play that the free amount is gone', async () => {
      assert.equal((await run('used-up'))?.type, 'used-up');
    });
  });
});

test('a message without sources can be approved as it is', async () => {
  await start({ replies: [[readAll], [checkFacts()], [write({ message: say('Please stop taking metformin.', 'R5') })], [write({ message: say('Take your tablets.', 'R5') })]] });
  const end = last(await readEvents(await prepare()));
  assert.ok(end?.type === 'preparation');
  const { message, summary } = end.preparation.brief;
  assert.deepEqual(message.sources, []);
  const response = await fetch(`${api.url}/api/patients/nora/chart`, {
    method: 'POST', headers: { 'x-visitor': VISITOR, 'Content-Type': 'application/json' },
    body: JSON.stringify({ lines: [...summary.map(({ text, sources }) => ({ group: 'summary', text, sources, edited: false })), { group: 'message', text: message.text, sources: message.sources, edited: false }] }),
  });
  assert.equal(response.status, 201);
  assert.equal(((await response.json()) as ChartNote).lines.length, goodBrief.summary.length + 1);
});
