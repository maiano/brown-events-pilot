import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { PrismaPg } from '@prisma/adapter-pg';
import type { Client } from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { seedDemo } from '../../src/database/demo-seed.js';
import { PrismaClient } from '../../src/generated/prisma/client.js';
import { prepareTestRun } from '../support/test-database.js';

type Row = { Id: number; [column: string]: unknown };
type Snapshot = {
  attendees: Row[];
  conferences: Row[];
  registrations: Row[];
  rooms: Row[];
  sessions: (Row & { ConferenceId: number; SpeakerId: number; RoomId: number })[];
  speakers: Row[];
};

const expected: Snapshot = JSON.parse(await readFile('test/fixtures/legacy-demo-expected.json', 'utf8'));
const empty: Snapshot = { attendees: [], conferences: [], registrations: [], rooms: [], sessions: [], speakers: [] };
const expectedCounts = { attendees: 0, conferences: 3, registrations: 0, rooms: 4, sessions: 7, speakers: 3 };
const exec = promisify(execFile);
let run: Awaited<ReturnType<typeof prepareTestRun>> | undefined;

beforeAll(async () => {
  run = await prepareTestRun();
});

afterAll(async () => {
  await run?.dispose();
});

async function readDatabase(sql: Client): Promise<Snapshot> {
  // Use an independent PostgreSQL connection and cast every timestamp before materialization.
  const { rows: [snapshot] } = await sql.query<Snapshot>(`
    SELECT
      ARRAY(SELECT to_jsonb(a) FROM public.attendees a ORDER BY a."Id") AS attendees,
      ARRAY(SELECT to_jsonb(c) || jsonb_build_object(
        'StartDate', c."StartDate"::text, 'EndDate', c."EndDate"::text
      ) FROM public.conferences c ORDER BY c."Id") AS conferences,
      ARRAY(SELECT to_jsonb(r) || jsonb_build_object('RegisteredAt', r."RegisteredAt"::text)
        FROM public.registrations r ORDER BY r."Id") AS registrations,
      ARRAY(SELECT to_jsonb(r) FROM public.rooms r ORDER BY r."Id") AS rooms,
      ARRAY(SELECT to_jsonb(s) || jsonb_build_object(
        'StartTime', s."StartTime"::text, 'EndTime', s."EndTime"::text
      ) FROM public.sessions s ORDER BY s."Id") AS sessions,
      ARRAY(SELECT to_jsonb(s) FROM public.speakers s ORDER BY s."Id") AS speakers
  `);
  return snapshot;
}

function expectDemo(snapshot: Snapshot, offsets = { conferences: 0, rooms: 0, sessions: 0, speakers: 0 }) {
  expect(Object.fromEntries(Object.entries(snapshot).map(([table, rows]) => [table, rows.length])))
    .toEqual(expectedCounts);
  expect(snapshot).toEqual({
    attendees: [],
    conferences: expected.conferences.map((row) => ({ ...row, Id: row.Id + offsets.conferences })),
    registrations: [],
    rooms: expected.rooms.map((row) => ({ ...row, Id: row.Id + offsets.rooms })),
    sessions: expected.sessions.map((row) => ({
      ...row, Id: row.Id + offsets.sessions,
      ConferenceId: row.ConferenceId + offsets.conferences,
      SpeakerId: row.SpeakerId + offsets.speakers,
      RoomId: row.RoomId + offsets.rooms,
    })),
    speakers: expected.speakers.map((row) => ({ ...row, Id: row.Id + offsets.speakers })),
  });
}

function seedClient(connectionString: string) {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
}

it('runs the compiled command on a fresh database and skips an unchanged repeat', async () => {
  const { sql, environment: env } = await run!.create('fresh');
  expect(await readDatabase(sql)).toEqual(empty);
  const first = await exec('npm', ['run', 'seed:demo'], { env, timeout: 35_000 });
  expect(first.stdout).toContain('Demo seed complete.');
  expect(first.stderr).toBe('');
  const seeded = await readDatabase(sql);
  expectDemo(seeded);

  const second = await exec('npm', ['run', 'seed:demo'], { env, timeout: 35_000 });
  expect(second.stdout).toContain('Demo seed skipped: at least one application table already contains data.');
  expect(second.stderr).toBe('');
  expect(await readDatabase(sql)).toEqual(seeded);
}, 105_000);

it('serializes two independent seed attempts and commits exactly one complete dataset', async () => {
  const { sql, connectionString } = await run!.create('concurrent');
  const clients = [seedClient(connectionString), seedClient(connectionString)];
  try {
    await sql.query('BEGIN');
    await sql.query('LOCK TABLE public.attendees IN SHARE ROW EXCLUSIVE MODE');
    const attempts = Promise.allSettled(clients.map(seedDemo));
    try {
      // Hold the first table until both Prisma transactions are actually waiting for it.
      await expect.poll(async () => {
        const { rows: [{ waiting }] } = await sql.query(`
          SELECT count(*)::int AS waiting
          FROM pg_locks
          WHERE database = (SELECT oid FROM pg_database WHERE datname = current_database())
            AND relation = 'public.attendees'::regclass AND mode = 'ShareRowExclusiveLock'
            AND NOT granted
        `);
        return waiting;
      }, { timeout: 5_000 }).toBe(2);
    } finally {
      await sql.query('ROLLBACK');
      await attempts;
    }
    expect(await attempts).toEqual(expect.arrayContaining([
      { status: 'fulfilled', value: 'seeded' },
      { status: 'fulfilled', value: 'skipped' },
    ]));
    expectDemo(await readDatabase(sql));
  } finally {
    await Promise.all(clients.map((client) => client.$disconnect()));
  }
}, 65_000);

it('rolls back every group when the fourth session fails, then retries with generated IDs', async () => {
  const { sql, connectionString } = await run!.create('rollback');
  const prisma = seedClient(connectionString);
  try {
    await sql.query(`
      ALTER TABLE public.sessions ADD CONSTRAINT demo_seed_test_failure
      CHECK ("Title" <> 'Kubernetes for .NET Developers')
    `);
    await expect(seedDemo(prisma)).rejects.toMatchObject({
      code: 'P2010',
      meta: {
        driverAdapterError: {
          cause: { originalCode: '23514', originalMessage: expect.stringContaining('demo_seed_test_failure') },
        },
      },
    });
    expect(await readDatabase(sql)).toEqual(empty);
    const { rows: [allocated] } = await sql.query(`
      SELECT
        (SELECT last_value::int FROM public."conferences_Id_seq") AS conferences,
        (SELECT last_value::int FROM public."rooms_Id_seq") AS rooms,
        (SELECT last_value::int FROM public."sessions_Id_seq") AS sessions,
        (SELECT last_value::int FROM public."speakers_Id_seq") AS speakers
    `);
    expect(allocated).toEqual({ conferences: 3, rooms: 4, sessions: 4, speakers: 3 });

    await sql.query('ALTER TABLE public.sessions DROP CONSTRAINT demo_seed_test_failure');
    expect(await seedDemo(prisma)).toBe('seeded');
    expectDemo(await readDatabase(sql), allocated);
  } finally {
    await prisma.$disconnect();
  }
}, 75_000);

it('skips both attendee-only data and a populated user graph without changing IDs, links or microseconds', async () => {
  const { sql, connectionString } = await run!.create('occupied');
  const prisma = seedClient(connectionString);
  try {
    await sql.query(`
      INSERT INTO public.attendees ("Id", "FirstName", "LastName", "Email")
      VALUES (42, 'Ada', 'User', 'ada@example.test')
    `);
    const attendeeOnly = await readDatabase(sql);
    expect(await seedDemo(prisma)).toBe('skipped');
    expect(await readDatabase(sql)).toEqual(attendeeOnly);

    await sql.query(`
      INSERT INTO public.conferences ("Id", "Title", "StartDate", "EndDate", "Status")
      VALUES (52, 'User conference', '2026-12-10 09:00:00.123456', '2026-12-10 11:00:00.654321', 'UPCOMING');
      INSERT INTO public.speakers ("Id", "FirstName", "LastName") VALUES (62, 'Sam', 'User');
      INSERT INTO public.rooms ("Id", "Name", "Capacity") VALUES (72, 'User room', 20);
      INSERT INTO public.sessions (
        "Id", "Title", "StartTime", "EndTime", "Capacity", "ConferenceId", "SpeakerId", "RoomId"
      ) VALUES (82, 'User session', '2026-12-10 09:00:00.234567', '2026-12-10 10:00:00.765432', 20, 52, 62, 72);
      INSERT INTO public.registrations ("Id", "RegisteredAt", "Status", "ConferenceId", "AttendeeId")
      VALUES (92, '2026-12-09 08:00:00.345678', 'CONFIRMED', 52, 42);
    `);
    const userData = await readDatabase(sql);
    expect(userData.conferences[0]).toMatchObject({
      Id: 52, StartDate: '2026-12-10 09:00:00.123456', EndDate: '2026-12-10 11:00:00.654321',
    });
    expect(userData.sessions[0]).toMatchObject({
      Id: 82, ConferenceId: 52, SpeakerId: 62, RoomId: 72,
      StartTime: '2026-12-10 09:00:00.234567', EndTime: '2026-12-10 10:00:00.765432',
    });
    expect(userData.registrations[0]).toMatchObject({
      Id: 92, ConferenceId: 52, AttendeeId: 42, RegisteredAt: '2026-12-09 08:00:00.345678',
    });
    expect(await seedDemo(prisma)).toBe('skipped');
    expect(await readDatabase(sql)).toEqual(userData);
  } finally {
    await prisma.$disconnect();
  }
}, 75_000);
