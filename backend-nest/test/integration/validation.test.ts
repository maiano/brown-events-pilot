import { Logger } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { Prisma } from '../../src/generated/prisma/client.js';
import { SpeakersService } from '../../src/speakers/speakers.service.js';
import {
  checkValidation, conferenceBody, duplicate, missing, readGraphRows, registrationBody, safe500, sessionBody, writeServer,
} from '../support/write-tests.js';

const routes = [
  ['POST', '/api/conferences', conferenceBody],
  ['PUT', '/api/conferences/9999', { ...conferenceBody, status: 'active' }],
  ['POST', '/api/speakers', { firstName: 'First', lastName: 'Last' }],
  ['POST', '/api/conferences/9999/sessions', sessionBody],
  ['PUT', '/api/sessions/9999', sessionBody],
  ['POST', '/api/conferences/9999/register', registrationBody],
] as const;

const unsupportedMedia = {
  statusCode: 415, code: 'UNSUPPORTED_MEDIA_TYPE', message: 'Content-Type must be application/json',
};

describe('write validation and safe HTTP errors', () => {
  const server = writeServer();

  async function reject(request: () => ReturnType<typeof server.raw>) {
    const before = await readGraphRows(server.sql);
    const result = await request();
    expect(result.status).toBeGreaterThanOrEqual(400);
    expect(result.headers['content-type']).toBe('application/json; charset=utf-8');
    expect(await readGraphRows(server.sql)).toStrictEqual(before);
    return result;
  }

  const rejectRaw = (...args: Parameters<typeof server.raw>) => reject(() => server.raw(...args));
  const rejectJson = (...args: Parameters<typeof server.json>) => reject(() => server.json(...args));

  function checkBodyError(result: Awaited<ReturnType<typeof server.raw>>, message: string) {
    checkValidation(result, 'body');
    expect(result.body.errors).toStrictEqual([{ field: 'body', message }]);
  }

  it('returns the full 404 envelope for unmatched paths and unsupported methods', async () => {
    for (const [method, path] of [
      ['GET', '/api/unknown'],
      ['POST', '/api/unknown'],
      ['PATCH', '/api/conferences'],
      ['DELETE', '/api/speakers'],
      ['PATCH', '/api/conferences/%FF'],
    ]) {
      const result = await rejectRaw(method, path, method === 'POST' ? Buffer.from('{}') : undefined);
      expect(result.status).toBe(404);
      expect(result.body).toStrictEqual(missing);
    }
  });

  it('sanitizes parser failures before Nest handles unmatched and known routes', async () => {
    for (const path of ['/api/unknown', '/api/speakers']) {
      const bytes = Buffer.from('invalid synthetic-private-body');
      checkBodyError(await rejectRaw('POST', path, bytes), 'body contains malformed JSON');
    }
  });

  it('returns the full 404 envelope for missing write targets and parents', async () => {
    for (const [method, path, body] of routes.filter(([, path]) => path.includes('9999'))) {
      const result = await rejectJson(method, path, body);
      expect(result.status).toBe(404);
      expect(result.body).toStrictEqual(missing);
    }
  });

  it('distinguishes empty transport, JSON values, and invalid media parameters', async () => {
    const path = '/api/speakers';
    for (const bytes of [Buffer.alloc(0), Buffer.from('null'), Buffer.from('[]')]) {
      checkBodyError(await rejectRaw('POST', path, bytes, 'application/json', { chunked: true }), 'body must be a JSON object');
    }
    const emptyObject = await rejectRaw('POST', path, Buffer.from('{}'), 'application/json', { chunked: true });
    checkValidation(emptyObject, 'firstName', 'lastName');
    expect(emptyObject.body.errors).toEqual(expect.arrayContaining([
      { field: 'firstName', message: 'firstName is required' }, { field: 'lastName', message: 'lastName is required' },
    ]));
    const malformedMedia = await rejectRaw('POST', path, Buffer.from('{}'), 'application/json; bad');
    expect(malformedMedia.status).toBe(415);
    expect(malformedMedia.body).toStrictEqual(unsupportedMedia);

    const input = { firstName: 'Мария', lastName: 'Ли' };
    for (const [media, bytes] of [
      ['application/json; charset="utf-8"; profile="test;profile"', Buffer.from(JSON.stringify(input))],
      ['application/json; charset=utf-16le', Buffer.from(JSON.stringify(input), 'utf16le')],
    ] as const) {
      const result = await server.raw('POST', path, bytes, media);
      expect(result.status).toBe(201);
      expect(result.body).toStrictEqual({ id: expect.any(Number), ...input, bio: null, email: null, sessions: [] });
    }
  });

  it('rejects malformed UTF-8 bytes before the decoded replacement text can reach PostgreSQL', async () => {
    const bytes = Buffer.concat([Buffer.from('{"firstName":"'), Buffer.from([0xff]), Buffer.from('","lastName":"Test"}')]);
    checkBodyError(await rejectRaw('POST', '/api/speakers', bytes), 'body must contain valid UTF-8');
  });

  it('rejects escaped lone surrogates and NUL in every persisted text field without changing rows', async () => {
    const parent = await server.expect('POST', '/api/conferences', 201, conferenceBody);
    const scope = `/api/conferences/${parent.id}`;
    const { data: session } = await server.expect('POST', `${scope}/sessions`, 201, sessionBody);
    const conferenceFields = ['title', 'description', 'location', 'venue', 'status', 'organizerName', 'website'];
    for (const [method, path, valid, fields] of [
      ['POST', '/api/conferences', conferenceBody, conferenceFields],
      ['PUT', scope, { ...conferenceBody, status: 'active' }, conferenceFields],
      ['POST', `${scope}/sessions`, sessionBody, ['title', 'description']],
      ['PUT', `/api/sessions/${session.id}`, sessionBody, ['title', 'description']],
      ['POST', '/api/speakers', routes[2][2], ['firstName', 'lastName', 'bio', 'email']],
      ['POST', `${scope}/register`, registrationBody, ['firstName', 'lastName', 'email']],
    ] as const) {
      for (const field of fields) {
        for (const escape of ['\\ud800', '\\udfff', '\\u0000']) {
          const value = field === 'email' ? `a${escape}b@example.invalid` : `a${escape}b`;
          const data = JSON.stringify({ ...valid, [field]: 'escaped value' }).replace('"escaped value"', `"${value}"`);
          const result = await rejectRaw(method, path, Buffer.from(data));
          checkValidation(result, field);
          expect(result.body.errors).toStrictEqual([
            { field, message: `${field} must be valid Unicode text without NUL characters` },
          ]);
        }
      }
    }
  }, 15_000);

  it('persists Cyrillic, escaped emoji, mixed Unicode, and intentional U+FFFD exactly', async () => {
    const mixed = '  Привет 🚀 cafe\u0301 東京 \uFFFD  ';
    const email = 'Почта@Example.invalid';
    const conferenceFields = {
      title: 'Конференция 🚀', description: mixed, location: 'Београд', venue: '\uFFFD',
      status: 'Открыто 🚀', organizerName: mixed, website: 'https://example.invalid/東京',
    };
    const encoded = JSON.stringify({ ...conferenceBody, ...conferenceFields }).replaceAll('🚀', '\\ud83d\\ude80');
    const conference = await server.raw('POST', '/api/conferences', Buffer.from(encoded));
    expect(conference.status).toBe(201);
    expect(conference.body).toMatchObject(conferenceFields);
    const scope = `/api/conferences/${conference.body.id}`;
    const replacement = { ...conferenceFields, title: mixed, status: 'АКТИВНО 🚀' };
    expect(await server.expect('PUT', scope, 200, { ...conferenceBody, ...replacement })).toMatchObject(replacement);
    const speakerFields = { firstName: 'Мария', lastName: '李🚀', bio: mixed, email };
    const speaker = await server.expect('POST', '/api/speakers', 201, speakerFields);
    expect(speaker).toMatchObject(speakerFields);
    const sessionFields = { title: 'Сессия 🚀', description: mixed, speakerId: speaker.id };
    const { data: session } = await server.expect('POST', `${scope}/sessions`, 201, { ...sessionBody, ...sessionFields });
    expect(session).toMatchObject(sessionFields);
    const sessionReplacement = { ...sessionFields, title: mixed };
    expect(await server.expect('PUT', `/api/sessions/${session.id}`, 200, { ...sessionBody, ...sessionReplacement }))
      .toMatchObject(sessionReplacement);
    const attendeeFields = { firstName: mixed, lastName: 'Иванов 🚀', email };
    const registered = await server.expect('POST', `${scope}/register`, 201, attendeeFields);
    expect(registered.attendee).toMatchObject(attendeeFields);
    const repeated = await rejectJson('POST', `${scope}/register`, { ...attendeeFields, firstName: 'Изменено' });
    expect(repeated.status).toBe(409);
    expect(repeated.body).toStrictEqual(duplicate);

    const rows = await readGraphRows(server.sql);
    expect(rows).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'conference', id: conference.body.id, payload: expect.objectContaining(replacement) }),
      expect.objectContaining({ kind: 'speaker', id: speaker.id, payload: expect.objectContaining(speakerFields) }),
      expect.objectContaining({ kind: 'session', id: session.id, payload: expect.objectContaining(sessionReplacement) }),
      expect.objectContaining({ kind: 'attendee', id: registered.attendeeId, payload: expect.objectContaining(attendeeFields) }),
    ]));
  });

  it.each(routes)('%s %s rejects malformed, non-object and unsupported bodies', async (method, path, valid) => {
    for (const body of ['null', '[]', '1', '"string"', 'true', undefined]) {
      const result = await rejectRaw(method, path, body);
      checkValidation(result, 'body');
      expect(result.body.errors).toEqual([{ field: 'body', message: 'body must be a JSON object' }]);
    }
    for (const body of ['{', '{"firstName":}', '{"title":"private input",}']) {
      const result = await rejectRaw(method, path, body);
      checkValidation(result, 'body');
      expect(result.body.errors).toEqual([{ field: 'body', message: 'body contains malformed JSON' }]);
    }
    for (const media of ['text/plain', 'application/x-www-form-urlencoded', 'application/xml', '', 'application/json; charset=bogus']) {
      const result = await rejectRaw(method, path, JSON.stringify(valid), media);
      expect(result.status).toBe(415);
      expect(result.body).toStrictEqual(unsupportedMedia);
    }
  });

  it.each(routes)('%s %s checks original own keys before class transformation or lookup', async (method, path, valid) => {
    const body = JSON.stringify(valid).slice(0, -1);
    for (const key of ['__proto__', 'constructor', 'prototype', 'toString', 'hasOwnProperty', 'unrelated', 'someNavigation']) {
      checkValidation(await rejectRaw(method, path, `${body},"${key}":{"synthetic":true}}`), key);
    }
  });

  it('enforces the checked-in body ID rejection rule and navigation allowlists', async () => {
    for (const value of [1, '1', null, {}]) {
      checkValidation(await rejectJson('PUT', routes[1][1], { ...routes[1][2], id: value }), 'id');
      checkValidation(await rejectJson('PUT', routes[4][1], { ...sessionBody, id: value, conferenceId: value }), 'id', 'conferenceId');
      checkValidation(await rejectJson('POST', routes[3][1], { ...sessionBody, conferenceId: value }), 'conferenceId');
    }
    checkValidation(await rejectJson('POST', routes[0][1], { ...conferenceBody, sessions: [], registrations: [], id: 1 }),
      'sessions', 'registrations', 'id');
    checkValidation(await rejectJson('POST', routes[2][1], { ...routes[2][2], sessions: [], id: 1 }), 'sessions', 'id');
    checkValidation(await rejectJson('POST', routes[3][1], { ...sessionBody, speaker: {}, room: {}, conference: {} }),
      'speaker', 'room', 'conference');
    checkValidation(await rejectJson('POST', routes[5][1], {
      ...registrationBody, attendeeId: 1, conferenceId: 1, registeredAt: '2026-12-10', status: 'OTHER', attendee: {},
    }), 'attendeeId', 'conferenceId', 'registeredAt', 'status', 'attendee');
  });

  it('extends the exact GET path-ID envelope for raw invalid encodings on every parameterized write', async () => {
    for (const [method, path, body] of routes.filter(([, path]) => path.includes('9999'))) {
      for (const id of ['%', '%FF', '0', '2147483648', '-1', '1e2', '%201', '1.5']) {
        const result = await rejectJson(method, path.replace('9999', id), body);
        expect(result.status).toBe(400);
        expect(result.body).toStrictEqual({
          statusCode: 400, code: 'VALIDATION_ERROR', message: 'Request validation failed',
          errors: [{ field: 'id', message: 'id must be a positive signed 32-bit integer' }],
        });
      }
    }
  });

  it('separates omission, null, wrong types, blank strings and invalid email from valid nullable inputs', async () => {
    for (const [data, message] of [
      [{}, 'title is required'], [{ title: null }, 'title must not be null'],
      [{ title: 1 }, 'title must be a string'], [{ title: '' }, 'title must not be empty'],
      [{ title: ' \t' }, 'title must not be blank'],
    ] as const) {
      const complete = { startDate: conferenceBody.startDate, endDate: conferenceBody.endDate, ...data };
      const result = await rejectJson('POST', routes[0][1], complete);
      checkValidation(result, 'title');
      expect(result.body.errors).toEqual([{ field: 'title', message }]);
    }
    checkValidation(await rejectJson('POST', routes[0][1], { title: 'A' }), 'startDate', 'endDate');
    checkValidation(await rejectJson('POST', routes[0][1], { ...conferenceBody, status: null }), 'status');
    checkValidation(await rejectJson('POST', routes[0][1], { ...conferenceBody, status: '' }), 'status');
    checkValidation(await rejectJson('PUT', routes[1][1], conferenceBody), 'status');
    checkValidation(await rejectJson('PUT', routes[1][1], { ...conferenceBody, status: null }), 'status');
    checkValidation(await rejectJson('POST', routes[2][1], { firstName: null, bio: 5 }), 'firstName', 'lastName', 'bio');
    for (const email of [' name@example.invalid', 'name@example.invalid ', 7, {}, '']) {
      checkValidation(await rejectJson('POST', routes[2][1], { ...routes[2][2], email }), 'email');
      checkValidation(await rejectJson('POST', routes[5][1], { ...registrationBody, email, phone: '' }), 'email');
    }
    checkValidation(await rejectJson('POST', routes[5][1], { firstName: null, lastName: ' ', email: null }),
      'firstName', 'lastName', 'email');
    checkValidation(await rejectJson('POST', routes[5][1], { email: registrationBody.email }), 'firstName', 'lastName');
    checkValidation(await rejectJson('POST', routes[3][1], { ...sessionBody, title: [], startTime: null, capacity: null }),
      'title', 'startTime', 'capacity');
    const speaker = await server.expect('POST', routes[2][1], 201, { ...routes[2][2], email: null, bio: ' ' });
    expect(speaker).toMatchObject({ email: null, bio: ' ' });
  });

  it('requires JSON numbers in signed int32 bounds', async () => {
    for (const value of ['1', true, {}, [], 1.5, -1, 0, 2147483648]) {
      checkValidation(await rejectJson('POST', routes[0][1], { ...conferenceBody, maxAttendees: value }), 'maxAttendees');
      checkValidation(await rejectJson('POST', routes[3][1], { ...sessionBody, capacity: value, speakerId: value, roomId: value }),
        'capacity', 'speakerId', 'roomId');
    }
    checkValidation(await rejectRaw('POST', routes[0][1], JSON.stringify(conferenceBody).slice(0, -1) + ',"maxAttendees":1e400}'),
      'maxAttendees');
    const parent = await server.expect('POST', routes[0][1], 201, { ...conferenceBody, maxAttendees: 1 });
    const { data } = await server.expect('POST', `/api/conferences/${parent.id}/sessions`, 201, { ...sessionBody, capacity: 2147483647 });
    expect(data.capacity).toBe(2147483647);
  });

  it('rejects invalid PUTs before lookup and leaves existing target rows intact', async () => {
    const parent = await server.expect('POST', routes[0][1], 201, conferenceBody);
    const { data } = await server.expect('POST', `/api/conferences/${parent.id}/sessions`, 201, sessionBody);
    for (const [table, id, route, inputs] of [
      ['conferences', parent.id, `/api/conferences/${parent.id}`, [
        [{ title: 'new' }, ['startDate', 'endDate', 'status']],
        [{ ...conferenceBody, status: 'active', endDate: '2020-01-01' }, ['endDate']],
      ]],
      ['sessions', data.id, `/api/sessions/${data.id}`, [
        [{ title: 'new' }, ['startTime', 'endTime', 'capacity']],
        [{ ...sessionBody, title: 'new', speakerId: 2147483647 }, ['speakerId']],
        [{ ...sessionBody, title: 'new', roomId: 2147483647 }, ['roomId']],
      ]],
    ] as const) {
      const snapshot = () => server.sql.query(`SELECT to_jsonb(t) AS row FROM ${table} t WHERE "Id"=$1`, [id]);
      const { rows: before } = await snapshot();
      for (const [input, fields] of inputs) {
        checkValidation(await rejectJson('PUT', route, input), ...fields);
        expect((await snapshot()).rows).toEqual(before);
      }
    }
  });

  it('returns a generic 500 and logs only a fixed code for a controlled internal failure', async () => {
    const service = server.app.get(SpeakersService);
    const spy = vi.spyOn(service, 'create').mockRejectedValueOnce(new URIError('SQL details: synthetic-test@example.invalid'));
    const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    try {
      const response = await rejectJson('POST', routes[2][1], { ...routes[2][2], email: 'synthetic-test@example.invalid' });
      expect(response.status).toBe(500);
      expect(response.body).toStrictEqual(safe500);
      expect(log.mock.calls).toEqual([['INTERNAL_SERVER_ERROR']]);
    } finally {
      log.mockRestore();
      spy.mockRestore();
    }
  });

  it('maps verified P2002 and P2003 metadata and leaves other constraints generic', async () => {
    const conference = await server.expect('POST', routes[0][1], 201, conferenceBody);
    const registration = await server.expect('POST', `/api/conferences/${conference.id}/register`, 201, registrationBody);
    const create = vi.spyOn(server.app.get(SpeakersService), 'create');
    const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    const outcomes = [
      ['P2002', 409, duplicate, () => server.prisma.registration.create({ data: {
        conferenceId: conference.id, attendeeId: registration.attendeeId, registeredAt: new Date(), status: 'CONFIRMED',
      } })],
      ['P2003', 400, 'speakerId', () => server.prisma.session.create({ data: {
        conferenceId: conference.id, speakerId: 2147483647, title: 'Injected test', capacity: 1,
        startTime: new Date(), endTime: new Date(),
      } })],
      ['P2002', 500, safe500, () => server.prisma.attendee.create({ data: registrationBody })],
      ['P2003', 500, safe500, () => server.prisma.registration.create({ data: {
        conferenceId: conference.id, attendeeId: 2147483647, registeredAt: new Date(), status: 'CONFIRMED',
      } })],
    ] as const;
    try {
      for (const [code, status, expected, operation] of outcomes) {
        const errors: string[] = [];
        create.mockImplementationOnce(async () => {
          try { await operation(); } catch (error) {
            if (error instanceof Prisma.PrismaClientKnownRequestError) errors.push(error.code);
            throw error;
          }
          throw new Error('The injected operation should have violated a constraint');
        });
        const result = await rejectJson('POST', routes[2][1], routes[2][2]);
        expect(result.status, JSON.stringify(result.body)).toBe(status);
        if (typeof expected === 'string') checkValidation(result, expected);
        else expect(result.body).toEqual(expected);
        expect(errors).toEqual([code]);
      }
      expect(log.mock.calls).toEqual([['INTERNAL_SERVER_ERROR'], ['INTERNAL_SERVER_ERROR']]);
    } finally {
      create.mockRestore();
      log.mockRestore();
    }
  });
});
