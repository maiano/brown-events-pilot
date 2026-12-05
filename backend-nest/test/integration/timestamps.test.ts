import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { formatStoredTimestamp, TimestampInputError, TimestampOutputError } from '../../src/common/timestamps.js';
import { PrismaService } from '../../src/database/prisma.service.js';
import {
  conferenceTimestampProjection, registrationTimestampNow, registrationTimestampProjection,
  sessionTimestampProjection, timestampParameter,
} from '../../src/database/timestamp-projections.js';
import type { PrismaClient } from '../../src/generated/prisma/client.js';
import { finiteTimestampCases, rejectedTimestampInputs } from '../fixtures/timestamp-cases.js';
import { prepareTestRun } from '../support/test-database.js';

type ConferenceTimes = { startDate: string; endDate: string };
type SessionTimes = { startTime: string; endTime: string };
type RegistrationTimes = { registeredAt: string };
type TimestampRow = ConferenceTimes & SessionTimes & RegistrationTimes;

function allFields<T>(value: T) {
  return { startDate: value, endDate: value, startTime: value, endTime: value, registeredAt: value };
}

describe.sequential('lossless PostgreSQL timestamp transport', () => {
  let sql: Client;
  let prisma: PrismaClient;
  let databaseName: string;

  let run: Awaited<ReturnType<typeof prepareTestRun>> | undefined;

  beforeAll(async () => {
    run = await prepareTestRun();
    const database = await run.create('timestamps');
    sql = database.sql;
    await sql.query("SET DateStyle TO ISO, YMD; SET TimeZone TO 'UTC'");
    const url = new URL(database.connectionString);
    databaseName = url.pathname.slice(1);
    url.searchParams.set('options', '-c DateStyle=SQL,DMY -c TimeZone=Pacific/Auckland');
    vi.stubEnv('DATABASE_URL', url.href);
    try {
      prisma = new PrismaService().client;
    } finally {
      vi.unstubAllEnvs();
    }
  }, 45_000);

  afterAll(async () => {
    try {
      await prisma?.$disconnect();
    } finally {
      await run?.dispose();
    }
  });

  async function readback(conferenceId: number): Promise<TimestampRow[]> {
    const { rows } = await sql.query<TimestampRow>(`
      SELECT c."StartDate"::text AS "startDate", c."EndDate"::text AS "endDate",
             s."StartTime"::text AS "startTime", s."EndTime"::text AS "endTime",
             r."RegisteredAt"::text AS "registeredAt"
      FROM public.conferences AS c
      JOIN public.sessions AS s ON s."ConferenceId" = c."Id"
      JOIN public.registrations AS r ON r."ConferenceId" = c."Id"
      WHERE c."Id" = $1
    `, [conferenceId]);
    return rows;
  }

  async function joinedProjection(conferenceId: number): Promise<TimestampRow[]> {
    return prisma.$queryRaw<TimestampRow[]>`
      SELECT ${conferenceTimestampProjection}, ${sessionTimestampProjection}, ${registrationTimestampProjection}
      FROM public.conferences AS c
      JOIN public.sessions AS s ON s."ConferenceId" = c."Id"
      JOIN public.registrations AS r ON r."ConferenceId" = c."Id"
      WHERE c."Id" = ${conferenceId}
    `;
  }

  async function insertLinkedRows(input: string, useServerClock = false) {
    const value = timestampParameter(input);
    const title = `Timestamp fixture '${randomUUID()}' ? $1`;
    const { rows } = await sql.query('SELECT "Id" FROM public.conferences WHERE "Title" = $1', [title]);
    expect(rows).toEqual([]);

    return prisma.$transaction(async (tx) => {
      const attendee = await tx.attendee.create({
        data: { firstName: 'Timestamp', lastName: 'Fixture', email: `${randomUUID()}@example.test` },
      });
      const [conference] = await tx.$queryRaw<Array<ConferenceTimes & { id: number; title: string }>>`
        INSERT INTO public.conferences AS c ("Title", "Status", "StartDate", "EndDate")
        VALUES (${title}, 'UPCOMING', ${value}, ${value})
        RETURNING c."Id" AS id, c."Title" AS title, ${conferenceTimestampProjection}
      `;
      expect(conference.title).toBe(title);
      const [session] = await tx.$queryRaw<SessionTimes[]>`
        INSERT INTO public.sessions AS s ("Title", "Capacity", "ConferenceId", "StartTime", "EndTime")
        VALUES (${title}, 1, ${conference.id}, ${value}, ${value})
        RETURNING ${sessionTimestampProjection}
      `;
      const registeredAt = useServerClock ? registrationTimestampNow : value;
      const [registration] = await tx.$queryRaw<RegistrationTimes[]>`
        INSERT INTO public.registrations AS r ("ConferenceId", "AttendeeId", "Status", "RegisteredAt")
        VALUES (${conference.id}, ${attendee.id}, 'CONFIRMED', ${registeredAt})
        RETURNING ${registrationTimestampProjection}
      `;
      const { id, startDate, endDate } = conference;
      return { id, returned: { startDate, endDate, ...session, ...registration } };
    });
  }

  async function updateLinkedRows(id: number, input: Record<keyof TimestampRow, unknown>): Promise<TimestampRow> {
    const startDate = timestampParameter(input.startDate);
    const endDate = timestampParameter(input.endDate);
    const startTime = timestampParameter(input.startTime);
    const endTime = timestampParameter(input.endTime);
    const registeredAt = timestampParameter(input.registeredAt);
    return prisma.$transaction(async (tx) => {
      const [conference] = await tx.$queryRaw<ConferenceTimes[]>`
        UPDATE public.conferences AS c SET "StartDate" = ${startDate}, "EndDate" = ${endDate}
        WHERE c."Id" = ${id} RETURNING ${conferenceTimestampProjection}
      `;
      const [session] = await tx.$queryRaw<SessionTimes[]>`
        UPDATE public.sessions AS s SET "StartTime" = ${startTime}, "EndTime" = ${endTime}
        WHERE s."ConferenceId" = ${id} RETURNING ${sessionTimestampProjection}
      `;
      const [registration] = await tx.$queryRaw<RegistrationTimes[]>`
        UPDATE public.registrations AS r SET "RegisteredAt" = ${registeredAt}
        WHERE r."ConferenceId" = ${id} RETURNING ${registrationTimestampProjection}
      `;
      return { ...conference, ...session, ...registration };
    });
  }

  async function expectRoundTrip(id: number, returned: TimestampRow, stored: string, wire: string) {
    const expected = allFields(stored);
    const persisted = await readback(id);
    const joined = await joinedProjection(id);
    expect(returned).toEqual(expected);
    expect(persisted).toEqual([expected]);
    expect(joined).toEqual(persisted);
    for (const row of [returned, joined[0]]) {
      for (const value of Object.values(row)) expect(formatStoredTimestamp(value)).toBe(wire);
    }
  }

  it('sets ISO/YMD and UTC on distinct pooled connections despite conflicting URL options', async () => {
    type Settings = { style: string; zone: string; pid: number; db: string };
    await prisma.$transaction(async (tx) => {
      const [first] = await tx.$queryRaw<Settings[]>`
        SELECT current_setting('DateStyle') AS style, current_setting('TimeZone') AS zone,
               pg_backend_pid() AS pid, current_database() AS db
      `;
      const [second] = await prisma.$queryRaw<Settings[]>`
        SELECT current_setting('DateStyle') AS style, current_setting('TimeZone') AS zone,
               pg_backend_pid() AS pid, current_database() AS db
      `;
      expect(first.pid).not.toBe(second.pid);
      for (const connection of [first, second]) {
        expect(connection).toMatchObject({ style: 'ISO, YMD', zone: 'UTC', db: databaseName });
      }
    });
  });

  it.each(finiteTimestampCases)('inserts and updates all five fields for %s', async (_, input, stored, wire) => {
    const { id, returned } = await insertLinkedRows(input);
    await expectRoundTrip(id, returned, stored, wire);

    const baseline = '2024-02-29T12:34:56.456789';
    await expectRoundTrip(id, await updateLinkedRows(id, allFields(baseline)), '2024-02-29 12:34:56.456789', baseline);
    await expectRoundTrip(id, await updateLinkedRows(id, allFields(input)), stored, wire);
  });

  it('preserves all five fields when timestamp input is rejected', async () => {
    const { id } = await insertLinkedRows('2026-12-10T09:00:00.123456Z');
    const before = await readback(id);
    for (const input of rejectedTimestampInputs) {
      await expect(updateLinkedRows(id, { ...allFields('2026-12-11'), registeredAt: input }))
        .rejects.toBeInstanceOf(TimestampInputError);
    }
    expect(await readback(id)).toEqual(before);
  });

  async function updateOnlyTitle(id: number) {
    const title = `Updated fixture ' ${randomUUID()}`;
    const [updated] = await prisma.$queryRaw<Array<ConferenceTimes & { title: string }>>`
      UPDATE public.conferences AS c SET "Title" = ${title}
      WHERE c."Id" = ${id} RETURNING c."Title" AS title, ${conferenceTimestampProjection}
    `;
    expect(updated.title).toBe(title);
    return { startDate: updated.startDate, endDate: updated.endDate };
  }

  it('keeps microseconds on a title-only update and distinguishes lossy DateTime reads', async () => {
    const { id } = await insertLinkedRows('2026-12-10T09:00:00.123456Z');
    const returned = await updateLinkedRows(id, {
      startDate: '2026-12-10T09:00:00.123456Z', endDate: '2026-12-10T09:00:00.123457Z',
      startTime: '2026-12-10T09:00:00.123458Z', endTime: '2026-12-10T09:00:00.123459Z',
      registeredAt: '2026-12-10T09:00:00.123461Z',
    });
    const before = await readback(id);
    expect(before).toEqual([{
      startDate: '2026-12-10 09:00:00.123456', endDate: '2026-12-10 09:00:00.123457',
      startTime: '2026-12-10 09:00:00.123458', endTime: '2026-12-10 09:00:00.123459',
      registeredAt: '2026-12-10 09:00:00.123461',
    }]);
    expect(returned).toEqual(before[0]);
    expect(await updateOnlyTitle(id)).toEqual({ startDate: before[0].startDate, endDate: before[0].endDate });
    expect(await readback(id)).toEqual(before);
    expect(await joinedProjection(id)).toEqual(before);

    const ordinary = await prisma.conference.findUniqueOrThrow({
      where: { id }, include: { sessions: true, registrations: true },
    });
    const native = await prisma.$queryRaw<Array<{ startDate: Date }>>`
      SELECT "StartDate" AS "startDate" FROM public.conferences WHERE "Id" = ${id}
    `;
    for (const value of [
      ordinary.startDate, ordinary.endDate, ordinary.sessions[0].startTime, ordinary.sessions[0].endTime,
      ordinary.registrations[0].registeredAt, native[0].startDate,
    ]) {
      expect(value).toBeInstanceOf(Date);
      expect(value.toISOString()).toBe('2026-12-10T09:00:00.123Z');
    }
  });

  it('preserves both historical sentinels throughout joined reads and title-only updates', async () => {
    const fixture = await readFile('test/fixtures/timestamps.sql', 'utf8');
    const { rows } = await sql.query<{ conferenceId: number }>(fixture, [randomUUID()]);
    expect(rows).toHaveLength(2);
    const observed = [];
    for (const { conferenceId } of rows) {
      const before = await readback(conferenceId);
      const [stored] = before;
      observed.push(stored);
      expect(await joinedProjection(conferenceId)).toEqual(before);
      expect(await updateOnlyTitle(conferenceId)).toEqual({ startDate: stored.startDate, endDate: stored.endDate });
      expect(await readback(conferenceId)).toEqual(before);
      expect(await joinedProjection(conferenceId)).toEqual(before);
      for (const value of Object.values(stored)) {
        expect(() => formatStoredTimestamp(value)).toThrow(TimestampOutputError);
      }
      const ordinary = await prisma.conference.findUniqueOrThrow({
        where: { id: conferenceId }, include: { sessions: true, registrations: true },
      });
      for (const value of [
        ordinary.startDate, ordinary.endDate, ordinary.sessions[0].startTime, ordinary.sessions[0].endTime,
        ordinary.registrations[0].registeredAt,
      ]) {
        expect(value).toBeInstanceOf(Date);
        expect(value.getTime()).toBeNaN();
        expect(JSON.stringify(value)).toBe('null');
      }
    }
    expect(observed).toEqual(expect.arrayContaining([
      { startDate: 'infinity', endDate: '-infinity', startTime: '-infinity', endTime: 'infinity', registeredAt: 'infinity' },
      { startDate: '-infinity', endDate: 'infinity', startTime: 'infinity', endTime: '-infinity', registeredAt: '-infinity' },
    ]));
  });

  it('projects the registration server clock as committed UTC text', async () => {
    const clock = "SELECT (clock_timestamp() AT TIME ZONE 'UTC')::text AS now";
    const { rows: [before] } = await sql.query<{ now: string }>(clock);
    const { id, returned } = await insertLinkedRows('2026-12-10', true);
    const { rows: [after] } = await sql.query<{ now: string }>(clock);
    expect(returned.registeredAt >= before.now && returned.registeredAt <= after.now).toBe(true);
    expect(await readback(id)).toEqual([returned]);
    expect(await joinedProjection(id)).toEqual([returned]);
    expect(formatStoredTimestamp(returned.registeredAt)).toBe(returned.registeredAt.replace(' ', 'T'));
  });
});
