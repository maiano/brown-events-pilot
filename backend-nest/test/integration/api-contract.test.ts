import { readFile } from 'node:fs/promises';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { ConferencesService } from '../../src/conferences/conferences.service.js';
import {
  checkValidation, conferenceBody, duplicate, missing, registrationBody, safe500, sessionBody, writeServer,
} from '../support/write-tests.js';

const conferences = '/api/conferences';
const sessions = '/api/sessions';
const speakers = '/api/speakers';
const speakerBody = { firstName: 'Jamie', lastName: 'Taylor' };
const conferencePut = { ...conferenceBody, status: 'active' };

describe('business HTTP contract', () => {
  const server = writeServer();
  const cases = [
    { method: 'GET', path: conferences, route: conferences, status: 200,
      shape: [{ id: 101, sessions: expect.any(Array), registrations: expect.any(Array) }, { id: 102 }] },
    { method: 'GET', path: `${conferences}/{id}`, route: `${conferences}/101`, status: 200, missing: true,
      shape: { id: 101, title: 'Conference A', sessions: [{ id: 201 }, { id: 203 }], registrations: [{ id: 601 }] } },
    { method: 'GET', path: `${conferences}/{id}/sessions`, route: `${conferences}/101/sessions`, status: 200,
      shape: { data: [{ id: 201, conferenceId: 101 }, { id: 203, conferenceId: 101, speaker: null, room: null }] },
      empty: { data: [] } },
    { method: 'GET', path: `${conferences}/{id}/registrations`, route: `${conferences}/101/registrations`, status: 200,
      shape: [{ id: 601, conferenceId: 101, attendee: { id: 501 } }], empty: [] },
    { method: 'GET', path: `${sessions}/{id}`, route: `${sessions}/201`, status: 200, missing: true,
      shape: { id: 201, conference: { id: 101 }, speaker: { id: 301 }, room: { id: 401 } } },
    { method: 'GET', path: speakers, route: speakers, status: 200,
      shape: [{ id: 301, sessions: [{ id: 201, speaker: null }] }, { id: 302 }] },
    { method: 'POST', path: conferences, route: conferences, status: 201, input: conferenceBody,
      required: ['title', 'startDate', 'endDate'],
      shape: { id: expect.any(Number), title: conferenceBody.title, status: 'UPCOMING', sessions: [], registrations: [] } },
    { method: 'PUT', path: `${conferences}/{id}`, route: `${conferences}/101`, status: 200, missing: true, input: conferencePut,
      required: ['title', 'startDate', 'endDate', 'status'],
      shape: { id: 101, title: conferencePut.title, status: 'ACTIVE', sessions: [{ id: 201 }, { id: 203 }], registrations: [{ id: 601 }] } },
    { method: 'POST', path: `${conferences}/{id}/sessions`, route: `${conferences}/101/sessions`, status: 201, missing: true,
      input: { ...sessionBody, speakerId: 301, roomId: 401 }, required: ['title', 'startTime', 'endTime', 'capacity'],
      shape: { data: { id: expect.any(Number), title: sessionBody.title, conferenceId: 101, speakerId: 301, roomId: 401,
        conference: null, speaker: null, room: null } } },
    { method: 'POST', path: `${conferences}/{id}/register`, route: `${conferences}/102/register`, status: 201, missing: true,
      input: { ...registrationBody, email: 'shared@example.invalid', sessionId: 202 }, required: ['firstName', 'lastName', 'email'],
      shape: { id: expect.any(Number), status: 'CONFIRMED', conferenceId: 102, attendeeId: 501, conference: null,
        attendee: { id: 501, firstName: 'Original', lastName: 'Attendee', registrations: [null, { id: 601 }] } } },
    { method: 'PUT', path: `${sessions}/{id}`, route: `${sessions}/201`, status: 200, missing: true,
      input: { ...sessionBody, capacity: 20 }, required: ['title', 'startTime', 'endTime', 'capacity'],
      shape: { id: 201, title: sessionBody.title, capacity: 20, conference: { id: 101 },
        speakerId: null, roomId: null, speaker: null, room: null } },
    { method: 'POST', path: speakers, route: speakers, status: 201, input: speakerBody,
      required: ['firstName', 'lastName'], shape: { id: expect.any(Number), ...speakerBody, sessions: [] } },
  ];

  beforeAll(async () => {
    await server.sql.query(await readFile('test/fixtures/legacy-write-fixtures.sql', 'utf8'));
  });

  it('mounts exactly twelve explicit business operations and rejects unimplemented methods', async () => {
    type Route = { path: string; methods: Record<string, boolean> };
    const stack: { route?: Route }[] = server.app.getHttpAdapter().getInstance().router.stack;
    const routes = stack.flatMap(({ route }) => route?.path.startsWith('/api/')
      ? Object.keys(route.methods).map((method) => `${method.toUpperCase()} ${route.path.replace(':id', '{id}')}`) : []);
    expect(routes.sort()).toEqual(cases.map(({ method, path }) => `${method} ${path}`).sort());
    expect(routes).toHaveLength(12);
    for (const [method, route] of [
      ['DELETE', `${conferences}/101/registrations`], ['POST', `${sessions}/201/enroll`],
      ['PUT', `${speakers}/301`], ['PATCH', `${conferences}/101`],
    ]) {
      expect(await server.expect(method, route, 404)).toStrictEqual(missing);
    }
  });

  it.each(cases)('$method $path', async ({ method, path, route, status, input, required, shape, empty, missing: missingId }) => {
    const result = await server.expect(method, route, status, input);
    expect(result).toMatchObject(shape);
    if (path.includes('{id}')) {
      checkValidation(await server.json(method, path.replace('{id}', '0'), input), 'id');
      const unknown = path.replace('{id}', '9999');
      if (missingId) expect(await server.expect(method, unknown, 404, input)).toStrictEqual(missing);
      if (empty) expect(await server.expect(method, unknown, 200)).toStrictEqual(empty);
    }
    if (required && input) {
      checkValidation(await server.json(method, route, {}), ...required);
      for (const field of required) {
        checkValidation(await server.json(method, route, { ...input, [field]: null }), field);
      }
      checkValidation(await server.json(method, route, { ...input, id: 1, conferenceId: 1, conference: {}, unexpected: true }),
        'id', 'conferenceId', 'conference', 'unexpected');
      expect(await server.raw(method, route, '{}', 'text/plain')).toMatchObject({
        status: 415, body: { statusCode: 415, code: 'UNSUPPORTED_MEDIA_TYPE', message: 'Content-Type must be application/json' },
      });
    }
    if (method === 'POST' && path === conferences) {
      const { rows } = await server.sql.query('SELECT "Title" AS title FROM conferences WHERE "Id" = $1', [result.id]);
      expect(rows).toStrictEqual([{ title: conferenceBody.title }]);
    }
    if (path.endsWith('/register')) expect(await server.expect(method, route, 409, input)).toStrictEqual(duplicate);
  });

  it('returns the exact malformed JSON and safe unexpected failure bodies', async () => {
    const malformed = await server.raw('POST', conferences, '{');
    checkValidation(malformed, 'body');
    expect(malformed.body.errors).toEqual([{ field: 'body', message: 'body contains malformed JSON' }]);

    const read = vi.spyOn(server.app.get(ConferencesService), 'getAll').mockRejectedValueOnce(new Error('synthetic internal failure'));
    try {
      expect(await server.expect('GET', conferences, 500)).toStrictEqual(safe500);
    } finally {
      read.mockRestore();
    }
  });
});
