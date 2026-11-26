import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { describe, expect, it, vi } from 'vitest';
import { Prisma } from '../../src/generated/prisma/client.js';
import { compareGraphs, expectedRoots } from '../support/compare-graphs.js';
import { checkValidation, conferenceBody, databaseSqlState, interceptTransaction, missing, readGraphRows, sessionBody, writeServer } from '../support/write-tests.js';

describe('conference, speaker and session writes', () => {
  const server = writeServer();
  const conferencePath = '/api/conferences';
  const sessionPath = '/api/sessions';

  it('keeps the M3–M4 SELECT ceilings on all four lists at zero, one and fifty roots', async () => {
    const query = vi.spyOn(pg.Client.prototype, 'query');
    try {
      for (const size of [0, 1, 50]) {
        if (size > 0) {
          const first = size === 1 ? 1000 : 1001;
          await server.sql.query(`
            INSERT INTO conferences ("Id", "Title", "StartDate", "EndDate", "Status")
              SELECT i, 'SQL ceiling', '2026-12-10', '2026-12-11', 'UPCOMING' FROM generate_series(${first}, ${999+size}) i;
            INSERT INTO speakers ("Id", "FirstName", "LastName")
              SELECT i, 'SQL', 'Fixture' FROM generate_series(${first}, ${999+size}) i;
            INSERT INTO attendees ("Id", "FirstName", "LastName", "Email")
              SELECT i, 'SQL', 'Fixture', i::text || '@example.invalid' FROM generate_series(${first}, ${999+size}) i;
            INSERT INTO sessions ("Id", "Title", "StartTime", "EndTime", "Capacity", "ConferenceId", "SpeakerId")
              SELECT i, 'SQL ceiling', '2026-12-10', '2026-12-11', 10, 1000, i FROM generate_series(${first}, ${999+size}) i;
            INSERT INTO registrations ("Id", "RegisteredAt", "Status", "ConferenceId", "AttendeeId")
              SELECT i, '2026-12-10', 'CONFIRMED', 1000, i FROM generate_series(${first}, ${999+size}) i;
          `);
        }
        const routes = [conferencePath, `${conferencePath}/1000/sessions`, `${conferencePath}/1000/registrations`, '/api/speakers'];
        for (const path of routes) {
          for (const repeat of [1, 2]) {
            query.mockClear();
            const body = await server.expect('GET', path, 200);
            expect(body.data ?? body).toHaveLength(size);
            const selects = query.mock.calls.flatMap(([statement]) => {
              const candidate: unknown = statement;
              const sql = typeof candidate === 'string' ? candidate
                : candidate && typeof candidate === 'object' && 'text' in candidate ? candidate.text : undefined;
              return typeof sql === 'string' && /^\s*(?:SELECT|WITH\s+RECURSIVE)\b/i.test(sql) ? [sql] : [];
            });
            expect(selects, `${path}, ${size} roots, request ${repeat}`).toHaveLength(size === 0 ? 1 : 2);
          }
        }
      }
    } finally {
      query.mockRestore();
      // These fixed-ID ceiling fixtures are private to this disposable test database.
      await server.sql.query(`DELETE FROM conferences WHERE "Id" BETWEEN 1000 AND 1049;
        DELETE FROM speakers WHERE "Id" BETWEEN 1000 AND 1049; DELETE FROM attendees WHERE "Id" BETWEEN 1000 AND 1049`);
    }
  });

  it('returns empty creation graphs and reads back the exact committed scalars', async () => {
    const created = await server.expect('POST', conferencePath, 201, conferenceBody);
    expect(created).toStrictEqual({
      ...conferenceBody, id: expect.any(Number), status: 'UPCOMING',
      startDate: '2026-12-10T00:00:00', endDate: '2026-12-11T00:00:00',
      description: null, location: null, venue: null, maxAttendees: null, organizerName: null, website: null,
      sessions: [], registrations: [],
    });
    const custom = await server.expect('POST', conferencePath, 201, {
      ...conferenceBody, status: 'CallForPapers', title: '  Retained title  ', description: '', location: ' ', maxAttendees: 2_147_483_647,
    });
    expect(custom).toMatchObject({
      status: 'CallForPapers', title: '  Retained title  ', description: '', location: ' ', maxAttendees: 2_147_483_647,
    });
    expect(await server.expect('GET', `${conferencePath}/${custom.id}`, 200)).toStrictEqual(custom);
    expect((await server.sql.query('SELECT "Status", "Title", "MaxAttendees" FROM conferences WHERE "Id"=$1', [custom.id])).rows).toEqual([
      { Status: 'CallForPapers', Title: '  Retained title  ', MaxAttendees: 2_147_483_647 },
    ]);
    const speaker = await server.expect('POST', '/api/speakers', 201, {
      firstName: 'Test', lastName: 'Speaker', bio: null, email: 'Speaker@example.invalid',
    });
    expect(speaker).toStrictEqual({
      id: expect.any(Number), firstName: 'Test', lastName: 'Speaker',
      bio: null, email: 'Speaker@example.invalid', sessions: [],
    });
    expect(await server.expect('GET', '/api/speakers', 200)).toContainEqual(speaker);
    expect((await server.sql.query('SELECT "FirstName", "LastName", "Bio", "Email" FROM speakers WHERE "Id"=$1', [speaker.id])).rows)
      .toEqual([{ FirstName: 'Test', LastName: 'Speaker', Bio: null, Email: 'Speaker@example.invalid' }]);
  });

  it('projects the M3 populated PUTs, replaces nullable fields and preserves session ownership', async () => {
    await server.sql.query(await readFile('test/fixtures/legacy-write-fixtures.sql', 'utf8'));
    const conference = `${conferencePath}/101`;
    const session = `${sessionPath}/201`;
    await server.sql.query(`UPDATE conferences SET "Description"='previous', "Location"='previous', "Venue"='previous',
      "MaxAttendees"=8, "OrganizerName"='previous', "Website"='previous' WHERE "Id"=101`);
    await server.expect('GET', conference, 200);
    const replaced = await server.expect('PUT', conference, 200, { ...conferenceBody, status: 'aCtIvE', venue: null });
    expect(replaced).toMatchObject({
      id: 101, status: 'ACTIVE', description: null, location: null, venue: null,
      organizerName: null, website: null, maxAttendees: null,
      sessions: [
        { id: 201, conference: null, speaker: { id: 301, sessions: [null] }, room: { id: 401, sessions: [null] } },
        { id: 203, conference: null, speaker: null, room: null },
      ],
      registrations: [{ id: 601, conference: null, attendee: { id: 501, registrations: [null] } }],
    });
    compareGraphs(replaced, expectedRoots(await readGraphRows(server.sql), 'conference', [101])[0]);
    expect(await server.expect('GET', conference, 200)).toStrictEqual(replaced);
    expect((await server.sql.query(`SELECT "Status", "Description", "Location", "Venue", "MaxAttendees", "OrganizerName", "Website"
      FROM conferences WHERE "Id"=101`)).rows).toEqual([{
      Status: 'ACTIVE', Description: null, Location: null, Venue: null, MaxAttendees: null, OrganizerName: null, Website: null,
    }]);

    await server.expect('GET', session, 200);
    const reassigned = await server.expect('PUT', session, 200, {
      ...sessionBody, description: 'Replacement', capacity: 19, speakerId: 302, roomId: 402,
    });
    expect(reassigned).toMatchObject({
      id: 201, conferenceId: 101, speakerId: 302, roomId: 402, capacity: 19,
      conference: { id: 101, sessions: [null, { id: 203 }], registrations: [{ id: 601 }] },
      speaker: { id: 302, sessions: [null, { id: 202, conferenceId: 102 }] },
      room: { id: 402, sessions: [null, { id: 202, conferenceId: 102 }] },
    });
    compareGraphs(reassigned, expectedRoots(await readGraphRows(server.sql), 'session', [201])[0]);
    expect(await server.expect('GET', session, 200)).toStrictEqual(reassigned);
    expect((await server.sql.query(`SELECT "ConferenceId", "SpeakerId", "RoomId" FROM sessions WHERE "Id"=201`)).rows)
      .toEqual([{ ConferenceId: 101, SpeakerId: 302, RoomId: 402 }]);

    const cleared = await server.expect('PUT', session, 200, { ...sessionBody, roomId: null });
    expect(cleared).toMatchObject({
      description: null, conferenceId: 101, speakerId: null, roomId: null, speaker: null, room: null,
      conference: { id: 101, sessions: [null, { id: 203 }] },
    });
    compareGraphs(cleared, expectedRoots(await readGraphRows(server.sql), 'session', [201])[0]);
    expect(await server.expect('GET', session, 200)).toStrictEqual(cleared);
    expect((await server.sql.query(`SELECT "ConferenceId", "SpeakerId", "RoomId", "Description" FROM sessions WHERE "Id"=201`)).rows)
      .toEqual([{ ConferenceId: 101, SpeakerId: null, RoomId: null, Description: null }]);
  });

  it('returns the session creation envelope with persisted FKs and null immediate navigations', async () => {
    const parent = await server.expect('POST', conferencePath, 201, conferenceBody);
    const speaker = await server.expect('POST', '/api/speakers', 201, { firstName: 'Another', lastName: 'Speaker' });
    const { rows: [room] } = await server.sql.query(`INSERT INTO rooms ("Name","Capacity") VALUES ('New fixture', 30) RETURNING "Id"`);
    const path = `${conferencePath}/${parent.id}/sessions`;
    const { data } = await server.expect('POST', path, 201, {
      ...sessionBody, speakerId: speaker.id, roomId: room.Id,
    });
    expect(data).toStrictEqual({
      id: expect.any(Number), title: sessionBody.title, description: null,
      startTime: '2026-12-10T10:00:00', endTime: '2026-12-10T11:00:00', capacity: 10,
      conferenceId: parent.id, speakerId: speaker.id, roomId: room.Id, conference: null, speaker: null, room: null,
    });
    expect((await server.sql.query(`SELECT "ConferenceId", "SpeakerId", "RoomId" FROM sessions WHERE "Id"=$1`, [data.id])).rows)
      .toEqual([{ ConferenceId: parent.id, SpeakerId: speaker.id, RoomId: room.Id }]);
    const detail = await server.expect('GET', `${sessionPath}/${data.id}`, 200);
    expect(detail).toMatchObject({
      conference: { id: parent.id, sessions: [null] },
      speaker: { id: speaker.id, sessions: [null] }, room: { id: room.Id, sessions: [null] },
    });
    expect(await server.expect('GET', path, 200)).toEqual({ data: [detail] });
  });

  it('rejects missing targets and structurally valid unknown parents or optional references', async () => {
    expect(await server.expect('PUT', `${conferencePath}/2147483647`, 404, { ...conferenceBody, status: 'A' })).toEqual(missing);
    expect(await server.expect('PUT', `${sessionPath}/2147483647`, 404, sessionBody)).toEqual(missing);
    expect(await server.expect('POST', `${conferencePath}/2147483647/sessions`, 404, sessionBody)).toEqual(missing);
    const parent = await server.expect('POST', conferencePath, 201, conferenceBody);
    const path = `${conferencePath}/${parent.id}/sessions`;
    checkValidation(await server.json('POST', path, { ...sessionBody, speakerId: 2147483647, roomId: 2147483647 }), 'speakerId', 'roomId');
    const { data } = await server.expect('POST', path, 201, sessionBody);
    checkValidation(await server.json('PUT', `${sessionPath}/${data.id}`, { ...sessionBody, roomId: 2147483647 }), 'roomId');
    expect(await server.expect('GET', `${sessionPath}/${data.id}`, 200)).toMatchObject({ roomId: null });
  });

  it.each(['speaker', 'room', 'conference'] as const)('maps the actual raw SQL FK race for %s', async (kind) => {
    const parent = await server.expect('POST', conferencePath, 201, conferenceBody);
    const speaker = await server.expect('POST', '/api/speakers', 201, { firstName: 'Race', lastName: 'Fixture' });
    const { rows: [room] } = await server.sql.query(`INSERT INTO rooms ("Name","Capacity") VALUES ('Race fixture', 30) RETURNING "Id"`);
    const [table, id] = { speaker: ['speakers', speaker.id], room: ['rooms', room.Id], conference: ['conferences', parent.id] }[kind];
    const client = server.prisma;
    const original = client.$transaction.bind(client);
    const errors: { code: string; state?: unknown }[] = [];
    const spy = vi.spyOn(client, '$transaction').mockImplementation((async (operation: (transaction: Prisma.TransactionClient) => Promise<unknown>, options?: Parameters<typeof original>[1]) =>
      original(async (transaction) => {
        try {
          return await operation(interceptTransaction(transaction, async (_tx, statement, phase) => {
            if (phase === 'before' && statement.includes('INSERT INTO public.sessions')) {
              await server.sql.query(`DELETE FROM ${table} WHERE "Id"=$1`, [id]);
            }
          }));
        } catch (error) {
          if (error instanceof Prisma.PrismaClientKnownRequestError) {
            errors.push({ code: error.code, state: databaseSqlState(error) });
          } else if (error instanceof Error) {
            errors.push({ code: error.name });
          }
          throw error;
        }
      }, options)) as typeof client.$transaction);
    try {
      const result = await server.json('POST', `${conferencePath}/${parent.id}/sessions`, {
        ...sessionBody, speakerId: speaker.id, roomId: room.Id,
      });
      expect(errors).toEqual([{ code: 'P2010', state: '23503' }]);
      if (kind === 'conference') {
        expect(result.status).toBe(404);
        expect(result.body).toEqual(missing);
      } else {
        checkValidation(result, `${kind}Id`);
      }
      expect((await server.sql.query(`SELECT "Id" FROM sessions WHERE "ConferenceId"=$1`, [parent.id])).rows).toEqual([]);
    } finally {
      spy.mockRestore();
    }
  });
});
