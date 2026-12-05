import { readFile } from 'node:fs/promises';
import SwaggerParser from '@apidevtools/swagger-parser';
import type { OpenAPIObject } from '@nestjs/swagger';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { isEmail } from 'class-validator';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.module.js';
import { ConferencesService } from '../../src/conferences/conferences.service.js';
import { setupSwagger } from '../../src/openapi/swagger.js';
import { prepareTestRun } from '../support/test-database.js';

const base = '/api/conferences';
const inventory = {
  [base]: {
    get: [200, 'ConferenceList', [500]],
    post: [201, 'CreatedConference', [400, 415, 500], 'CreateConferenceDto'],
  },
  [`${base}/{id}`]: {
    get: [200, 'Conference', [400, 404, 500]],
    put: [200, 'Conference', [400, 404, 415, 500], 'ReplaceConferenceDto'],
  },
  [`${base}/{id}/sessions`]: {
    get: [200, 'SessionListEnvelope', [400, 500]],
    post: [201, 'CreatedSessionEnvelope', [400, 404, 415, 500], 'SessionDto'],
  },
  [`${base}/{id}/registrations`]: { get: [200, 'RegistrationList', [400, 500]] },
  [`${base}/{id}/register`]: { post: [201, 'CreatedRegistration', [400, 404, 409, 415, 500], 'RegistrationDto'] },
  '/api/sessions/{id}': {
    get: [200, 'SessionDetail', [400, 404, 500]],
    put: [200, 'SessionDetail', [400, 404, 415, 500], 'SessionDto'],
  },
  '/api/speakers': {
    get: [200, 'SpeakerList', [500]],
    post: [201, 'CreatedSpeaker', [400, 415, 500], 'SpeakerDto'],
  },
} as const;

const conferenceNullable = ['description', 'location', 'venue', 'maxAttendees', 'organizerName', 'website'];
const dtoFields = {
  CreateConferenceDto: [['title', 'startDate', 'endDate'], conferenceNullable, ['status']],
  ReplaceConferenceDto: [['title', 'startDate', 'endDate', 'status'], conferenceNullable, []],
  SessionDto: [['title', 'startTime', 'endTime', 'capacity'], ['description', 'speakerId', 'roomId'], []],
  SpeakerDto: [['firstName', 'lastName'], ['bio', 'email'], []],
  RegistrationDto: [['firstName', 'lastName', 'email'], [], ['phone', 'company', 'dietaryRequirements', 'sessionId']],
} as const;

const errorSchemas: Record<number, string> = {
  400: 'ValidationError', 404: 'NotFound', 409: 'DuplicateRegistration',
  415: 'UnsupportedMediaType', 500: 'InternalServerError',
};
const schemaRef = (name: string) => `#/components/schemas/${name}`;
const schemaRoot = 'https://brown-events.invalid/openapi';
const ajv = new Ajv2020({
  strictSchema: false, allErrors: true,
  formats: { int32: true, email: (value: string) => value === value.trim() && isEmail(value) },
});
let run: Awaited<ReturnType<typeof prepareTestRun>>;
let fixture: Awaited<ReturnType<typeof run.create>>;
let app: Awaited<ReturnType<typeof createApp>>;
let origin: string;
let document: OpenAPIObject;
let emptyResponses: unknown[];
const childSessions = `${base}/{id}/sessions`;
const childRegistrations = `${base}/{id}/registrations`;
const sessionDetail = '/api/sessions/{id}';

beforeAll(async () => {
  run = await prepareTestRun();
  fixture = await run.create('graph');
  vi.stubEnv('DATABASE_URL', fixture.connectionString);
  app = await createApp();
  setupSwagger(app);
  await app.listen(0, '127.0.0.1');
  origin = await app.getUrl();
  const response = await fetch(origin + '/swagger/v1/swagger.json');
  expect(response.status).toBe(200);
  expect(response.headers.get('content-type')).toMatch(/^application\/json\b/);
  document = await response.json() as OpenAPIObject;
  ajv.addSchema({ $id: schemaRoot, components: document.components });
  emptyResponses = await Promise.all([
    exchange('get', base, base, 200),
    exchange('get', '/api/speakers', '/api/speakers', 200),
    exchange('get', childSessions, `${base}/9999/sessions`, 200),
    exchange('get', childRegistrations, `${base}/9999/registrations`, 200),
  ]);
  fixture.restore(await readFile('test/fixtures/legacy-write-fixtures.sql', 'utf8'));
}, 30_000);

afterAll(async () => {
  try {
    await app?.close();
  } finally {
    vi.unstubAllEnvs();
    await run?.dispose();
  }
}, 60_000);

type Method = 'get' | 'post' | 'put';
function operation(method: Method, path: string) {
  const entry = document.paths[path]?.[method];
  if (!entry) throw new Error(`Missing OpenAPI operation ${method} ${path}`);
  return entry;
}

function responseMedia(method: Method, path: string, status: number) {
  const entry = operation(method, path).responses[status];
  if (!entry || !('content' in entry)) throw new Error(`Missing OpenAPI response ${method} ${path} ${status}`);
  return entry.content!['application/json'];
}

function verifyValue(media: ReturnType<typeof responseMedia>, value: unknown, label: string, valid = true) {
  if (!media.schema || !('$ref' in media.schema)) throw new Error(`Missing component reference for ${label}`);
  const validate = ajv.compile({ $ref: schemaRoot + media.schema.$ref });
  expect(validate(value), `${label}: ${JSON.stringify(validate.errors)}`).toBe(valid);
}

async function exchange(method: Method, path: string, route: string, status: number, input?: unknown, raw?: string, media?: string) {
  const response = await fetch(origin + route, {
    method: method.toUpperCase(),
    headers: input !== undefined || raw !== undefined ? { 'Content-Type': media ?? 'application/json' } : {},
    body: raw ?? (input === undefined ? undefined : JSON.stringify(input)),
  });
  expect(response.status, `${method} ${route}`).toBe(status);
  expect(response.headers.get('content-type')).toMatch(/^application\/json\b/);
  const body = await response.json();
  verifyValue(responseMedia(method, path, status), body, `${method} ${route} ${status}`);
  return body;
}

function example(method: Method, path: string, status: number, name = 'success') {
  const entry = responseMedia(method, path, status).examples?.[name];
  if (!entry || !('value' in entry)) throw new Error(`Missing example ${method} ${path} ${name}`);
  return entry.value;
}

it('serves usable Swagger UI, assets and the explicit OpenAPI JSON URL', async () => {
  for (const path of ['/swagger', '/swagger/']) {
    const response = await fetch(origin + path, { redirect: 'manual' });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toMatch(/^text\/html\b/);
    const html = await response.text();
    expect(html).toContain('id="swagger-ui"');
    const assets = [...html.matchAll(/(?:src|href)="([^"]*swagger-ui[^"]*\.(?:js|css))"/g)].map(([, src]) => src);
    expect(assets.map((src) => src.split('/').at(-1)).sort()).toEqual([
      'swagger-ui-bundle.js', 'swagger-ui-init.js', 'swagger-ui-standalone-preset.js', 'swagger-ui.css',
    ]);
    for (const src of assets) {
      const asset = await fetch(new URL(src, response.url));
      expect(asset.status, src).toBe(200);
      expect(asset.headers.get('content-type'), src).toMatch(src.endsWith('.css') ? /text\/css/ : /javascript/);
      const content = await asset.text();
      expect(content.length, src).toBeGreaterThan(0);
      if (src.endsWith('swagger-ui-init.js')) expect(content).toContain('"swaggerUrl": "/swagger/v1/swagger.json"');
    }
  }
  for (const path of ['/swagger-json', '/swagger-yaml']) {
    expect((await fetch(origin + path)).status).toBe(404);
  }
});

it('validates the emitted OpenAPI 3.1 document and resolves only local component references', async () => {
  expect(document.openapi).toBe('3.1.0');
  const components = document.components?.schemas ?? {};
  expect(Object.keys(components).sort()).toEqual([
    'Attendee', 'Conference', 'ConferenceList', 'CreateConferenceDto', 'CreatedConference',
    'CreatedRegistration', 'CreatedSession', 'CreatedSessionEnvelope', 'CreatedSpeaker', 'DuplicateRegistration',
    'InternalServerError', 'NotFound', 'Registration', 'RegistrationDetail', 'RegistrationDto', 'RegistrationList',
    'ReplaceConferenceDto', 'Room', 'Session', 'SessionDetail', 'SessionDto', 'SessionListEnvelope', 'Speaker',
    'SpeakerDto', 'SpeakerList', 'UnsupportedMediaType', 'ValidationError',
  ]);
  const stack: unknown[] = [document];
  while (stack.length) {
    const value = stack.pop();
    if (!value || typeof value !== 'object') continue;
    expect(value).not.toHaveProperty('nullable');
    expect(value).not.toHaveProperty('lazyLoader');
    if ('$ref' in value) {
      const path = /^#\/components\/schemas\/([A-Za-z]+)$/.exec(String(value.$ref));
      expect(path, String(value.$ref)).not.toBeNull();
      expect(Object.hasOwn(components, path![1]), String(value.$ref)).toBe(true);
    }
    stack.push(...Object.values(value));
  }

  type ParserDocument = NonNullable<Parameters<SwaggerParser.ApiCallback>[1]>;
  const parsed = structuredClone(document) as ParserDocument;
  await expect(SwaggerParser.validate(parsed, { resolve: { external: false } })).resolves.toHaveProperty('openapi', '3.1.0');
});

it('locks all seven paths, twelve operations, parameters, response statuses and examples', () => {
  expect(Object.keys(document.paths).sort()).toEqual(Object.keys(inventory).sort());
  let count = 0;
  for (const [path, methods] of Object.entries(inventory)) {
    expect(Object.keys(document.paths[path]).sort()).toEqual(Object.keys(methods).sort());
    for (const [name, [status, schema, errorStatuses, dto]] of Object.entries(methods)) {
      count++;
      const method = name as Method;
      const entry = operation(method, path);
      expect(entry.operationId).toEqual(expect.any(String));
      expect(entry.parameters).toEqual(path.includes('{id}') ? [expect.objectContaining({
        name: 'id', in: 'path', required: true,
        schema: { type: 'integer', format: 'int32', minimum: 1, maximum: 2_147_483_647, example: expect.any(Number) },
      })] : []);
      expect(Object.keys(entry.responses).map(Number).sort()).toEqual([status, ...errorStatuses].sort());
      for (const code of [status, ...errorStatuses]) {
        const media = responseMedia(method, path, code);
        expect(media.schema).toStrictEqual({ $ref: schemaRef(code === status ? schema : errorSchemas[code]) });
        expect(Object.keys(media.examples ?? {})).not.toHaveLength(0);
        for (const [key, value] of Object.entries(media.examples!)) {
          expect(value).toHaveProperty('value');
          if ('value' in value) verifyValue(media, value.value, `${method} ${path} ${code} ${key}`);
        }
      }
      if (dto) {
        expect(entry.requestBody).toMatchObject({ required: true });
        if (!entry.requestBody || !('content' in entry.requestBody)) throw new Error('Expected an inline request body');
        const json = entry.requestBody.content['application/json'];
        expect(json.schema).toStrictEqual({ $ref: schemaRef(dto) });
        expect(json.examples?.request).toHaveProperty('value');
        verifyValue(json, (json.examples?.request as { value: unknown }).value, `${method} ${path} request`);
      } else {
        expect(entry.requestBody).toBeUndefined();
      }
    }
  }
  expect(count).toBe(12);
});

it('enforces DTO allowlists, real integers, omission and nullability in the generated schemas', () => {
  for (const [name, [required, optionalNullable, optionalOther]] of Object.entries(dtoFields)) {
    const schema = document.components!.schemas![name];
    expect(schema).toHaveProperty('additionalProperties', false);
    if ('$ref' in schema) throw new Error(`Expected a schema for ${name}`);
    expect(schema.required?.toSorted()).toEqual(required.toSorted());
    expect(Object.keys(schema.properties ?? {}).sort()).toEqual([...required, ...optionalNullable, ...optionalOther].sort());
    for (const property of optionalNullable) {
      expect(schema.properties?.[property]).toMatchObject({ anyOf: [expect.any(Object), { type: 'null' }] });
    }
  }
  const validateSession = ajv.compile({ $ref: schemaRoot + schemaRef('SessionDto') });
  const session = { title: 'Valid 🌍', startTime: '2026-12-10', endTime: '2026-12-11T11:00:00.1234567+02:00', capacity: 1 };
  expect(validateSession(session)).toBe(true);
  expect(validateSession({ ...session, description: '', speakerId: null, roomId: 2_147_483_647 })).toBe(true);
  for (const invalid of [
    { title: null }, { title: '  ' }, { title: 'a\u0000b' }, { title: '\uD800' },
    { capacity: '1' }, { capacity: 1.5 }, { capacity: 0 }, { capacity: 2_147_483_648 },
    { roomId: '1' }, { conferenceId: 1 }, { id: 1 }, { room: {} }, { unknown: true },
    { startTime: 'infinity' }, { startTime: '0000-01-01' }, { startTime: '2026-12-10T24:00' },
    { endTime: '2026-12-11T11:00:00.12345678Z' }, { endTime: '2026-12-11T11:00+14:01' },
  ]) expect(validateSession({ ...session, ...invalid }), JSON.stringify(invalid)).toBe(false);

  const create = ajv.compile({ $ref: schemaRoot + schemaRef('CreateConferenceDto') });
  const conference = { title: 'Valid', startDate: '2026-12-10', endDate: '2026-12-11' };
  expect(create(conference)).toBe(true);
  expect(create({ ...conference, status: null })).toBe(false);
  expect(create({ ...conference, status: 'custom', maxAttendees: null })).toBe(true);
  const register = ajv.compile({ $ref: schemaRoot + schemaRef('RegistrationDto') });
  expect(register({
    firstName: 'A', lastName: 'B', email: 'example@example.invalid',
    phone: false, company: 1, dietaryRequirements: ['test'], sessionId: { ignored: true },
  })).toBe(true);
  expect(register({ firstName: 'A', lastName: 'B', email: 'bad email' })).toBe(false);
});

it('validates empty and populated M3/M4 graphs, with distinct collection and element nullability', async () => {
  expect(emptyResponses).toStrictEqual([[], [], { data: [] }, []]);
  const detail = await exchange('get', `${base}/{id}`, `${base}/101`, 200);
  const list = await exchange('get', base, base, 200);
  expect(list[0]).toStrictEqual(detail);
  expect(list).toStrictEqual(example('get', base, 200));
  expect(detail).toStrictEqual(example('get', `${base}/{id}`, 200));
  const sessions = await exchange('get', childSessions, `${base}/101/sessions`, 200);
  expect(sessions).toStrictEqual(example('get', childSessions, 200));
  expect(sessions.data[0].conference.sessions).toMatchObject([null, { id: 203 }]);
  expect(sessions.data[1].room).toBeNull();
  expect(await exchange('get', childRegistrations, `${base}/101/registrations`, 200))
    .toStrictEqual(example('get', childRegistrations, 200));
  expect(await exchange('get', sessionDetail, '/api/sessions/201', 200))
    .toStrictEqual(example('get', sessionDetail, 200));
  const speakers = await exchange('get', '/api/speakers', '/api/speakers', 200);
  expect(speakers).toStrictEqual(example('get', '/api/speakers', 200));

  const validate = ajv.compile({ $ref: schemaRoot + schemaRef('SessionDetail') });
  const linked = sessions.data[0];
  expect(speakers[0].sessions[0]).toMatchObject({ speakerId: linked.speakerId, speaker: null });
  for (const invalid of [
    { speaker: { id: 301 } },
    { conference: { ...linked.conference, sessions: null } },
    { conference: { ...linked.conference, sessions: [null, false] } },
    { speaker: { ...linked.speaker, lazyLoader: {} } },
    { startTime: linked.startTime + 'Z' },
  ]) expect(validate({ ...linked, ...invalid })).toBe(false);
});

it('rejects contradictory committed Session roots and preserves immediate POST null navigations', () => {
  const linked = example('get', sessionDetail, 200);
  const committed = [
    ['non-null speakerId, null speaker', { ...linked, speaker: null }],
    ['null speakerId, populated speaker', { ...linked, speakerId: null }],
    ['non-null roomId, null room', { ...linked, room: null }],
    ['null roomId, populated room', { ...linked, roomId: null }],
    ['both links contradict their FKs', { ...linked, speaker: null, roomId: null }],
  ] as const;
  for (const [label, value] of committed) {
    verifyValue(responseMedia('get', sessionDetail, 200), value, `Session GET: ${label}`, false);
    verifyValue(responseMedia('put', sessionDetail, 200), value, `Session PUT: ${label}`, false);
    verifyValue(responseMedia('get', childSessions, 200), { data: [value] }, `Session list: ${label}`, false);
  }

  const post = responseMedia('post', childSessions, 201);
  const { data } = example('post', childSessions, 201);
  expect(data).toMatchObject({
    conference: null, speaker: null, room: null, speakerId: expect.any(Number), roomId: expect.any(Number),
  });
  verifyValue(post, { data }, 'Session POST with linked FKs');
  verifyValue(post, { data: { ...data, speakerId: null, roomId: null } }, 'Session POST without links');
  for (const navigation of ['conference', 'speaker', 'room'] as const) {
    verifyValue(post, { data: { ...data, [navigation]: linked[navigation] } }, `Session POST populated ${navigation}`, false);
  }
});

it('validates Gregorian dates and persisted time precision across all five timestamp fields', () => {
  const operations = [
    [responseMedia('get', `${base}/{id}`, 200), example('get', `${base}/{id}`, 200), ['startDate', 'endDate']],
    [responseMedia('get', sessionDetail, 200), example('get', sessionDetail, 200), ['startTime', 'endTime']],
    [responseMedia('post', `${base}/{id}/register`, 201), example('post', `${base}/{id}/register`, 201), ['registeredAt']],
  ] as const;
  const valid = [
    '0001-01-01T00:00:00', '9999-12-31T23:59:59', '2024-02-29T10:00:00.123456', '2000-02-29T10:00:00.000001',
    '2026-02-28T10:00:00', '2026-04-30T10:00:00.1234', '2026-01-31T10:00:00.1',
  ];
  const invalid = [
    ...['0000-01-01', '0000-02-29', '2026-02-29', '2025-02-29', '1900-02-29', '2026-04-31', '2026-13-01', '2026-01-00']
      .map((date) => `${date}T10:00:00.123456`),
    '2026-02-28', '2026-02-28T10:00', '2026-02-28T24:00:00', '2026-02-28T10:00:60',
    '2026-02-28T10:00:00Z', '2026-02-28T10:00:00+00:00', '2026-02-28T10:00:00.1234567',
    '2026-02-28T10:00:00.123450', '2026-02-28T10:00:00.0', 'infinity', '-infinity', null,
  ];
  for (const [media, body, fields] of operations) {
    for (const field of fields) {
      for (const value of valid) verifyValue(media, { ...body, [field]: value }, `${field}: ${value}`);
      for (const value of invalid) verifyValue(media, { ...body, [field]: value }, `${field}: ${value}`, false);
    }
  }
});

it('validates real write graphs and the exact M3 operation-specific examples', async () => {
  function input(method: Method, path: string) {
    const body = operation(method, path).requestBody;
    if (!body || !('content' in body)) throw new Error('Missing write body');
    return (body.content['application/json'].examples?.request as { value: Record<string, unknown> }).value;
  }

  const registerPath = `${base}/{id}/register`;
  const registration = await exchange('post', registerPath, `${base}/102/register`, 201, input('post', registerPath));
  const registered = ajv.compile({ $ref: schemaRoot + schemaRef('CreatedRegistration') });
  expect(registered({ ...registration, attendee: { ...registration.attendee, registrations: [] } })).toBe(false);
  expect(registered({ ...registration, attendee: { ...registration.attendee, registrations: [null, null] } })).toBe(false);
  const prior = example('post', registerPath, 201);
  expect({ ...registration, registeredAt: prior.registeredAt }).toStrictEqual(prior);

  const confPut = `${base}/{id}`;
  // Registration above adds a link from the fixture into Conference B. Use an independent
  // fixture for the cold PUT examples so the response graph reflects exactly those rows.
  const putFixture = await run.create('graph');
  putFixture.restore(await readFile('test/fixtures/legacy-write-fixtures.sql', 'utf8'));
  const previousOrigin = origin;
  vi.stubEnv('DATABASE_URL', putFixture.connectionString);
  const putApp = await createApp();
  try {
    await putApp.listen(0, '127.0.0.1');
    origin = await putApp.getUrl();
    expect(await exchange('put', confPut, `${base}/101`, 200, input('put', confPut)))
      .toStrictEqual(example('put', confPut, 200));

    async function verifyCommittedReads(body: unknown) {
      expect(await exchange('get', sessionDetail, '/api/sessions/201', 200)).toStrictEqual(body);
      const sessions = await exchange('get', childSessions, `${base}/101/sessions`, 200);
      expect(sessions.data[0]).toStrictEqual(body);
    }

    const payload = input('put', sessionDetail);
    const updated = await exchange('put', sessionDetail, '/api/sessions/201', 200, payload);
    expect(updated.speaker.sessions).toMatchObject([null, { id: 202, conferenceId: 102, speakerId: 302, speaker: null }]);
    expect(updated.room.sessions).toMatchObject([null, { id: 202, conferenceId: 102, roomId: 402, room: null }]);
    // The Conference PUT above changes the title and status seen by a later Session PUT.
    const expected = example('put', sessionDetail, 200);
    expect(updated).toStrictEqual({ ...expected, conference: { ...expected.conference, title: 'Updated Conference A', status: 'ACTIVE' } });
    await verifyCommittedReads(updated);
    const cleared = await exchange('put', sessionDetail, '/api/sessions/201', 200, {
      ...payload, title: 'Cleared Session A', speakerId: null, roomId: null,
    });
    const clearedExample = example('put', sessionDetail, 200, 'cleared');
    expect(cleared).toStrictEqual({
      ...clearedExample, conference: { ...clearedExample.conference, title: 'Updated Conference A', status: 'ACTIVE' },
    });
    await verifyCommittedReads(cleared);

    for (const [speakerId, roomId] of [[302, null], [null, 402]]) {
      const body = await exchange('put', sessionDetail, '/api/sessions/201', 200, { ...payload, speakerId, roomId });
      expect(body).toMatchObject({
        speakerId, roomId, speaker: speakerId === null ? null : { id: speakerId },
        room: roomId === null ? null : { id: roomId },
      });
      await verifyCommittedReads(body);
    }
  } finally {
    origin = previousOrigin;
    await putApp.close();
  }

  for (const [path, route] of [
    [base, base], [`${base}/{id}/sessions`, `${base}/101/sessions`], ['/api/speakers', '/api/speakers'],
  ]) {
    expect(await exchange('post', path, route, 201, input('post', path))).toStrictEqual(example('post', path, 201));
  }
  const withoutLinks = await exchange('post', childSessions, `${base}/101/sessions`, 201, {
    ...input('post', childSessions), speakerId: null, roomId: null,
  });
  expect(withoutLinks.data).toMatchObject({ speakerId: null, roomId: null, conference: null, speaker: null, room: null });
}, 30_000);

it('matches actual validation, missing resource, conflict, media and generic failure examples', async () => {
  const detail = `${base}/{id}`;
  expect(await exchange('get', detail, `${base}/0`, 400)).toStrictEqual(example('get', detail, 400, 'invalidId'));
  expect(await exchange('get', detail, `${base}/9999`, 404)).toStrictEqual(example('get', detail, 404, 'error'));
  expect(await exchange('post', base, base, 400, undefined, '{'))
    .toStrictEqual(example('post', base, 400, 'malformedJson'));
  expect(await exchange('post', base, base, 400, { startDate: '2026-12-10', endDate: '2026-12-11' }))
    .toStrictEqual(example('post', base, 400, 'validation'));
  expect(await exchange('post', base, base, 415, undefined, '{}', 'text/plain'))
    .toStrictEqual(example('post', base, 415, 'error'));
  const register = `${base}/{id}/register`;
  expect(await exchange('post', register, `${base}/101/register`, 409, {
    firstName: 'Original', lastName: 'Attendee', email: 'shared@example.invalid',
  })).toStrictEqual(example('post', register, 409, 'error'));

  const spy = vi.spyOn(app.get(ConferencesService), 'getAll').mockRejectedValueOnce(new Error('test-only failure'));
  try {
    expect(await exchange('get', base, base, 500)).toStrictEqual(example('get', base, 500, 'error'));
  } finally {
    spy.mockRestore();
  }
});
