import { PrismaPg } from '@prisma/adapter-pg';
import type { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '../../src/generated/prisma/client.js';
import { prepareTestRun } from '../support/test-database.js';

describe.sequential('deployed PostgreSQL schema', () => {
  let sql: Client | undefined;
  let prisma: PrismaClient | undefined;

  let run: Awaited<ReturnType<typeof prepareTestRun>> | undefined;

  beforeAll(async () => {
    run = await prepareTestRun();
    const database = await run.create('schema');
    sql = database.sql;
    prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: database.connectionString }) });
  }, 45_000);

  afterAll(async () => {
    try {
      await prisma?.$disconnect();
    } finally {
      await run?.dispose();
    }
  });

  it('retains all six internally owned BY DEFAULT identity sequences', async () => {
    const { rows } = await sql!.query(`
      SELECT t.relname AS "table", a.attidentity AS identity,
             s.relname AS sequence, d.deptype AS dependency,
             seqstart::int AS start, seqincrement::int AS increment,
             seqmin::int AS min, seqmax::int AS max, seqcache::int AS cache, seqcycle AS cycle,
             pg_get_expr(ad.adbin, ad.adrelid) AS "default"
      FROM pg_class t
      JOIN pg_attribute a ON a.attrelid = t.oid AND a.attname = 'Id'
      JOIN pg_depend d ON d.refobjid = t.oid AND d.refobjsubid = a.attnum
        AND d.classid = 'pg_class'::regclass AND d.refclassid = 'pg_class'::regclass
      JOIN pg_class s ON s.oid = d.objid AND s.relkind = 'S' AND s.relnamespace = t.relnamespace
      JOIN pg_sequence q ON q.seqrelid = s.oid AND q.seqtypid = 'integer'::regtype
      LEFT JOIN pg_attrdef ad ON ad.adrelid = t.oid AND ad.adnum = a.attnum
      WHERE t.relnamespace = 'public'::regnamespace AND t.relkind = 'r'
      ORDER BY t.relname COLLATE "C"
    `);

    const tables = ['attendees', 'conferences', 'registrations', 'rooms', 'sessions', 'speakers'];
    expect(rows).toEqual(tables.map((table) => ({
      table, identity: 'd', sequence: `${table}_Id_seq`, dependency: 'i',
      start: 1, increment: 1, min: 1, max: 2_147_483_647, cache: 1, cycle: false, default: null,
    })));
  });

  it('writes and reads linked Prisma rows with database-generated IDs in all six tables', async () => {
    const rolledBack = new Error('Roll back schema fixture');
    const start = new Date('2026-12-10T09:00:00Z');
    const end = new Date('2026-12-10T10:00:00Z');

    await expect(prisma!.$transaction(async (tx) => {
      const attendee = await tx.attendee.create({
        data: { firstName: 'Ada', lastName: 'Fixture', email: 'ada@example.test' },
      });
      const conference = await tx.conference.create({
        data: { title: 'Catalog conference', startDate: start, endDate: end, status: 'UPCOMING' },
      });
      const room = await tx.room.create({ data: { name: 'Catalog room', capacity: 20 } });
      const speaker = await tx.speaker.create({ data: { firstName: 'Sam', lastName: 'Fixture' } });
      const session = await tx.session.create({
        data: {
          title: 'Catalog session', startTime: start, endTime: end, capacity: 20,
          conferenceId: conference.id, roomId: room.id, speakerId: speaker.id,
        },
      });
      const registration = await tx.registration.create({
        data: { conferenceId: conference.id, attendeeId: attendee.id, registeredAt: start, status: 'CONFIRMED' },
      });
      for (const record of [attendee, conference, room, speaker, session, registration]) {
        expect(Number.isInteger(record.id) && record.id > 0).toBe(true);
      }

      const storedSession = await tx.session.findUniqueOrThrow({ where: { id: session.id } });
      expect(storedSession).toMatchObject({ conferenceId: conference.id, roomId: room.id, speakerId: speaker.id });
      const storedRegistration = await tx.registration.findUniqueOrThrow({ where: { id: registration.id } });
      expect(storedRegistration).toMatchObject({ conferenceId: conference.id, attendeeId: attendee.id });
      throw rolledBack;
    })).rejects.toBe(rolledBack);
  });

  it('enforces exact uniqueness, optional links, and all legacy FK actions', async () => {
    const db = sql!;
    async function insert(statement: string, values: unknown[] = []): Promise<number> {
      const { rows: [row] } = await db.query(statement + ' RETURNING "Id"', values);
      return row.Id;
    }
    async function violates(statement: string, values: unknown[], code: string, constraint: string): Promise<void> {
      await db.query('SAVEPOINT expected_violation');
      try {
        await expect(db.query(statement, values)).rejects.toMatchObject({ code, constraint });
      } finally {
        await db.query('ROLLBACK TO SAVEPOINT expected_violation');
        await db.query('RELEASE SAVEPOINT expected_violation');
      }
    }

    await db.query('BEGIN');
    try {
      const addAttendee = `INSERT INTO public.attendees ("FirstName", "LastName", "Email") VALUES ('Ada', 'Fixture', $1)`;
      const addConference = `INSERT INTO public.conferences ("Title", "StartDate", "EndDate", "Status")
        VALUES ($1, '2026-12-10 09:00', '2026-12-10 10:00', 'UPCOMING')`;
      const addRegistration = `INSERT INTO public.registrations ("ConferenceId", "AttendeeId", "RegisteredAt", "Status")
        VALUES ($1, $2, '2026-12-10 09:00', 'CONFIRMED')`;
      const attendee = await insert(addAttendee, ['ada@example.test']);
      const caseVariant = await insert(addAttendee, ['Ada@example.test']);
      expect(caseVariant).not.toBe(attendee);
      await violates(addAttendee, ['ada@example.test'], '23505', 'UQ_attendees_Email');

      const conference = await insert(addConference, ['Linked conference']);
      const otherConference = await insert(addConference, ['Registration-only conference']);
      const speaker = await insert(`INSERT INTO public.speakers ("FirstName", "LastName") VALUES ('Sam', 'Fixture')`);
      const room = await insert(`INSERT INTO public.rooms ("Name", "Capacity") VALUES ('Fixture room', 20)`);
      await insert(`INSERT INTO public.sessions ("ConferenceId", "SpeakerId", "RoomId", "Title", "StartTime", "EndTime", "Capacity")
        VALUES ($1, $2, $3, 'Linked', '2026-12-10 09:00', '2026-12-10 10:00', 20)`, [conference, speaker, room]);
      await insert(`INSERT INTO public.sessions ("ConferenceId", "Title", "StartTime", "EndTime", "Capacity")
        VALUES ($1, 'Unassigned', '2026-12-10 09:00', '2026-12-10 10:00', 20)`, [conference]);

      // Exercise the session update FK before a registration can also block it.
      const updateConference = 'UPDATE public.conferences SET "Id" = -1 WHERE "Id" = $1';
      await violates(updateConference, [conference], '23503', 'FK_sessions_conferences_ConferenceId');
      await insert(addRegistration, [conference, attendee]);
      await insert(addRegistration, [otherConference, attendee]);
      await violates(addRegistration, [conference, attendee], '23505', 'UQ_registrations_ConferenceId_AttendeeId');
      await violates(updateConference, [otherConference], '23503', 'FK_registrations_conferences_ConferenceId');
      await violates('UPDATE public.attendees SET "Id" = -1 WHERE "Id" = $1', [attendee],
        '23503', 'FK_registrations_attendees_AttendeeId');

      for (const [table, id, fk] of [
        ['rooms', room, 'FK_sessions_rooms_RoomId'],
        ['speakers', speaker, 'FK_sessions_speakers_SpeakerId'],
      ] as const) {
        await violates(`UPDATE public.${table} SET "Id" = -1 WHERE "Id" = $1`, [id], '23503', fk);
        await violates(`DELETE FROM public.${table} WHERE "Id" = $1`, [id], '23503', fk);
      }

      await db.query('DELETE FROM public.conferences WHERE "Id" = $1', [conference]);
      expect((await db.query('SELECT 1 FROM public.sessions WHERE "ConferenceId" = $1', [conference])).rowCount).toBe(0);
      expect((await db.query('SELECT "ConferenceId" FROM public.registrations WHERE "AttendeeId" = $1', [attendee])).rows)
        .toEqual([{ ConferenceId: otherConference }]);
      await db.query('DELETE FROM public.attendees WHERE "Id" = $1', [attendee]);
      expect((await db.query('SELECT 1 FROM public.registrations WHERE "AttendeeId" = $1', [attendee])).rowCount).toBe(0);
    } finally {
      await db.query('ROLLBACK');
    }
  });
});
