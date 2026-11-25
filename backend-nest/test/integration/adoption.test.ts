import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { PrismaPg } from '@prisma/adapter-pg';
import type { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  conferenceTimestampProjection, registrationTimestampProjection, sessionTimestampProjection, timestampParameter,
} from '../../src/database/timestamp-projections.js';
import { PrismaClient } from '../../src/generated/prisma/client.js';
import {
  addD02, businessTables, canonicalDump, checkData, inspectData, readCatalog, readOnly,
} from '../support/adoption-database.js';
import { initialMigration, prepareTestRun } from '../support/test-database.js';

type TestRun = Awaited<ReturnType<typeof prepareTestRun>>;
type Database = Awaited<ReturnType<TestRun['create']>>;
const expectedMigrationChecksum = '6a2c3543ad32b42d018b7a145badffb87f3127e3161dc1143d77523ff270a0c4';
const historicalIds = [[410, 411], [120, 121], [610, 611, 612], [310], [510, 511], [210]];
const allocatedIds = [412, 140, 613, 311, 512, 211];
const digest = (value: string) => createHash('sha256').update(value).digest('hex');

async function inspectSchema(database: Database, businessOnly = false) {
  const catalog = await readOnly(database.sql, () => readCatalog(database.sql));
  return {
    catalog: businessOnly ? catalog.filter((item) => item[1] !== '_prisma_migrations') : catalog,
    dump: canonicalDump(database.dump(businessOnly ? 'business-schema' : 'schema')),
  };
}

function verifySchema(actual: Awaited<ReturnType<typeof inspectSchema>>, expected: typeof actual, label: string) {
  if (JSON.stringify(actual.catalog) !== JSON.stringify(expected.catalog)) {
    const before = new Set(expected.catalog.map((item) => JSON.stringify(item)));
    const after = new Set(actual.catalog.map((item) => JSON.stringify(item)));
    const missing = [...before].filter((item) => !after.has(item));
    const added = [...after].filter((item) => !before.has(item));
    throw new Error(`${label} catalog drift: missing ${missing.join('; ')}; unexpected ${added.join('; ')}`);
  }
  if (actual.dump !== expected.dump) {
    const actualLines = actual.dump.split('\n');
    const expectedLines = expected.dump.split('\n');
    const index = actualLines.findIndex((line, i) => line !== expectedLines[i]);
    const detail = index < 0 ? 'dump length differs' : actualLines.slice(index, index + 5).join('\n');
    throw new Error(`${label} schema dump drift: ${detail}`);
  }
}

async function requireNoLedger(sql: Client) {
  const { rows: [{ ledger }] } = await sql.query(
    "SELECT to_regclass('public._prisma_migrations') AS ledger",
  );
  expect(ledger).toBeNull();
}

async function readBusinessTimes(prisma: PrismaClient, conferenceId: number) {
  return prisma.$queryRaw<Array<Record<string, string>>>`
    SELECT ${conferenceTimestampProjection}, ${sessionTimestampProjection}, ${registrationTimestampProjection}
    FROM public.conferences c
    JOIN public.sessions s ON s."ConferenceId" = c."Id"
    JOIN public.registrations r ON r."ConferenceId" = c."Id"
    WHERE c."Id" = ${conferenceId} ORDER BY s."Id", r."Id"
  `;
}

describe.sequential('populated legacy adoption rehearsal', () => {
  let run: TestRun | undefined;
  let source: Database;
  let legacySchema: Awaited<ReturnType<typeof inspectSchema>>;
  let targetSchema: Awaited<ReturnType<typeof inspectSchema>>;
  let targetBusinessSchema: typeof targetSchema;
  let original: Awaited<ReturnType<typeof inspectData>>;
  let backup: string;

  async function provision(dump?: string) {
    const database = await run!.create('adoption', 'empty');
    if (dump !== undefined) database.restore(dump);
    return database;
  }

  async function adopt(clone: Database) {
    verifySchema(await inspectSchema(clone), legacySchema, 'Legacy');
    const inventory = await readOnly(clone.sql, () => inspectData(clone.sql));
    checkData(inventory);
    // This disposable restore has no other writers. The two rules commit together.
    await clone.sql.query('BEGIN');
    try {
      await clone.sql.query(addD02);
      await clone.sql.query('COMMIT');
    } catch (error) {
      await clone.sql.query('ROLLBACK');
      throw error;
    }
    verifySchema(await inspectSchema(clone, true), targetBusinessSchema, 'Reconciled target');
    await requireNoLedger(clone.sql);
    expect(clone.prisma('baseline')).toContain('marked as applied');
    expect(clone.prisma('deploy')).toContain('No pending migrations to apply');
    verifySchema(await inspectSchema(clone), targetSchema, 'Baselined target');
    const { rows } = await clone.sql.query(`
      SELECT migration_name, checksum, finished_at IS NOT NULL AS finished,
             rolled_back_at IS NULL AS active, applied_steps_count
      FROM public._prisma_migrations
    `);
    expect(rows).toEqual([{
      migration_name: initialMigration, checksum: expectedMigrationChecksum, finished: true,
      active: true, applied_steps_count: 0,
    }]);
    return inventory;
  }

  beforeAll(async () => {
    run = await prepareTestRun();
    source = await provision(await readFile('../docs/specs/EXT-150/evidence/schema-only.sql', 'utf8'));
    legacySchema = await inspectSchema(source);
    expect(legacySchema.catalog.filter(([kind]) => kind === 'table')).toHaveLength(6);
    expect(legacySchema.catalog.filter(([kind]) => kind === 'column')).toHaveLength(38);
    expect(legacySchema.catalog.filter(([kind]) => kind === 'constraint')).toHaveLength(11);
    expect(legacySchema.catalog.filter(([kind]) => kind === 'index')).toHaveLength(11);
    expect(legacySchema.catalog.filter(([kind]) => kind === 'sequence')).toHaveLength(6);
    expect(legacySchema.dump).not.toMatch(/UQ_attendees_Email|UQ_registrations_ConferenceId_AttendeeId|_prisma_migrations/);
    expect(digest(await readFile(`prisma/migrations/${initialMigration}/migration.sql`, 'utf8')))
      .toBe(expectedMigrationChecksum);
    await source.sql.query(await readFile('test/fixtures/adoption-legacy.sql', 'utf8'));
    original = await readOnly(source.sql, () => inspectData(source.sql));
    checkData(original);
    expect(businessTables.map((table) => original.snapshot[table].map(({ Id }) => Id))).toEqual(historicalIds);
    expect(original.sequences.map(({ next }) => next)).toEqual(allocatedIds);
    backup = source.dump('data-and-schema');

    const target = await provision();
    expect(target.prisma('deploy')).toContain(initialMigration);
    targetSchema = await inspectSchema(target);
    targetBusinessSchema = await inspectSchema(target, true);
    // The only physical business additions are two constraints and their two backing indexes.
    const additions = targetBusinessSchema.catalog.filter((item) =>
      item[2] === 'UQ_attendees_Email' || item[2] === 'UQ_registrations_ConferenceId_AttendeeId');
    expect(additions.map(([kind, table]) => [kind, table])).toEqual([
      ['constraint', 'attendees'], ['constraint', 'registrations'], ['index', 'attendees'], ['index', 'registrations'],
    ]);
    expect(targetBusinessSchema.catalog.filter((item) => !additions.includes(item))).toEqual(legacySchema.catalog);
  }, 60_000);

  afterAll(async () => {
    await run?.dispose();
  });

  it('baselines the restored clone, preserves every row, and verifies new writes and a backup restore', async () => {
    const clone = await provision(backup);
    expect(await adopt(clone)).toEqual(original);
    expect(await readOnly(clone.sql, () => inspectData(clone.sql))).toEqual(original);
    const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: clone.connectionString }) });
    try {
      const historical = await prisma.conference.findUniqueOrThrow({
        where: { id: 120 }, select: { status: true, sessions: { select: { id: true, speakerId: true, roomId: true } } },
      });
      expect(historical).toEqual({
        status: 'archived-CUSTOM', sessions: [{ id: 510, speakerId: 210, roomId: 310 }],
      });
      expect(await readBusinessTimes(prisma, 120)).toEqual([
        {
          startDate: '2025-02-03 08:00:00.123456', endDate: '2025-02-03 18:00:00.654321',
          startTime: '2025-02-03 09:00:00.345678', endTime: '2025-02-03 10:00:00.456789',
          registeredAt: '2025-01-01 10:00:00.789123',
        },
        {
          startDate: '2025-02-03 08:00:00.123456', endDate: '2025-02-03 18:00:00.654321',
          startTime: '2025-02-03 09:00:00.345678', endTime: '2025-02-03 10:00:00.456789',
          registeredAt: '2025-01-03 10:00:00.912345',
        },
      ]);

      const start = timestampParameter('2026-12-10T11:00:00.1234567+02:00');
      const end = timestampParameter('2026-12-10T12:00:00.654321+02:00');
      const newIds = await prisma.$transaction(async (tx) => {
        const attendee = await tx.attendee.create({
          data: { firstName: 'New', lastName: 'Fixture', email: 'new@example.test' },
        });
        const speaker = await tx.speaker.create({ data: { firstName: 'New', lastName: 'Speaker' } });
        const room = await tx.room.create({ data: { name: 'New room', capacity: 20 } });
        const [{ id: conferenceId }] = await tx.$queryRaw<{ id: number }[]>`
          INSERT INTO public.conferences ("Title", "StartDate", "EndDate", "Status")
          VALUES ('New conference', ${start}, ${end}, 'NEW') RETURNING "Id" AS id
        `;
        const [{ id: sessionId }] = await tx.$queryRaw<{ id: number }[]>`
          INSERT INTO public.sessions ("Title", "StartTime", "EndTime", "Capacity", "ConferenceId", "SpeakerId", "RoomId")
          VALUES ('New session', ${start}, ${end}, 20, ${conferenceId}, ${speaker.id}, ${room.id})
          RETURNING "Id" AS id
        `;
        const [{ id: registrationId }] = await tx.$queryRaw<{ id: number }[]>`
          INSERT INTO public.registrations ("RegisteredAt", "Status", "ConferenceId", "AttendeeId")
          VALUES (${start}, 'NEW', ${conferenceId}, ${attendee.id}) RETURNING "Id" AS id
        `;
        return [attendee.id, conferenceId, registrationId, room.id, sessionId, speaker.id];
      });
      expect(newIds).toEqual(allocatedIds);
      const startStored = '2026-12-10 09:00:00.123456';
      const endStored = '2026-12-10 10:00:00.654321';
      const written = {
        startDate: startStored, endDate: endStored, startTime: startStored, endTime: endStored, registeredAt: startStored,
      };
      expect(await readBusinessTimes(prisma, newIds[1])).toEqual([written]);
      const committed = await readOnly(clone.sql, () => inspectData(clone.sql));
      const historicalRows = Object.fromEntries(businessTables.map((table, i) => [
        table, committed.snapshot[table].filter(({ Id }) => historicalIds[i].includes(Id)),
      ]));
      expect(historicalRows).toEqual(original.snapshot);
      const { conferences, sessions, registrations } = committed.snapshot;
      expect([conferences.at(-1)?.StartDate, conferences.at(-1)?.EndDate, sessions.at(-1)?.StartTime,
        sessions.at(-1)?.EndTime, registrations.at(-1)?.RegisteredAt])
        .toEqual(Object.values(written).map((value) => value.replace(' ', 'T')));
      expect(committed.sequences.map(({ next }) => next)).toEqual(allocatedIds.map((id) => id + 1));

      // Restore independently to rehearse the fallback. Keep the adopted copy and its writes intact.
      const rollback = await provision(backup);
      verifySchema(await inspectSchema(rollback), legacySchema, 'Rollback restore');
      expect(await readOnly(rollback.sql, () => inspectData(rollback.sql))).toEqual(original);
      await requireNoLedger(rollback.sql);
      const writesAbsentFromBackup = businessTables.map((table) => committed.snapshot[table]
        .filter((row) => !original.snapshot[table].some(({ Id }) => Id === row.Id)).map(({ Id }) => Id));
      expect(writesAbsentFromBackup).toEqual(allocatedIds.map((id) => [id]));
      expect(await readOnly(clone.sql, () => inspectData(clone.sql))).toEqual(committed);
      console.info('Adoption inventory', {
        snapshotSha256: digest(JSON.stringify(original.snapshot)),
        legacyCatalogRows: legacySchema.catalog.length,
        targetBusinessCatalogRows: targetBusinessSchema.catalog.length,
        baselinedCatalogRows: targetSchema.catalog.length,
        sequences: original.sequences,
      });
    } finally {
      await prisma.$disconnect();
    }
    expect(await readOnly(source.sql, () => inspectData(source.sql))).toEqual(original);
    verifySchema(await inspectSchema(source), legacySchema, 'Original source');
  }, 60_000);

  it.each([
    ['missing column', 'ALTER TABLE public.conferences DROP COLUMN "Venue"', /Legacy catalog drift: missing .*Venue/],
    ['modified column', 'ALTER TABLE public.conferences ALTER COLUMN "Title" TYPE varchar(150)', /Legacy catalog drift: missing .*Title.*character varying/],
    ['changed FK action', `
      ALTER TABLE public.sessions DROP CONSTRAINT "FK_sessions_rooms_RoomId",
      ADD CONSTRAINT "FK_sessions_rooms_RoomId" FOREIGN KEY ("RoomId") REFERENCES public.rooms("Id") ON DELETE SET NULL
    `, /Legacy catalog drift: missing .*FK_sessions_rooms_RoomId.*ON DELETE SET NULL/],
    ['unexpected view', 'CREATE VIEW public.unexpected_view AS SELECT "Id" FROM public.rooms', /Legacy schema dump drift:[\s\S]*unexpected_view/],
    ['exact-email duplicate', `
      INSERT INTO public.attendees ("FirstName", "LastName", "Email") VALUES ('Duplicate', 'Fixture', 'alia@example.test')
    `, /Duplicate exact-email attendees: .*alia@example.test.*410,412/],
    ['registration-pair duplicate', `
      INSERT INTO public.registrations ("RegisteredAt", "Status", "ConferenceId", "AttendeeId")
      VALUES ('2025-01-01', 'Duplicate', 120, 410)
    `, /Duplicate registration pairs: .*120.*410.*610,613/],
    ['sequence behind history', 'ALTER SEQUENCE public."conferences_Id_seq" RESTART WITH 120', /Unsafe identity allocation: .*conferences.*"next":120/],
    ['sequence exhausted', `SELECT setval('public."rooms_Id_seq"', 2147483647, true)`, /Unsafe identity allocation: .*rooms.*"next":2147483648/],
    ['finite timestamp outside the wire range', `
      UPDATE public.sessions SET "StartTime" = '10000-01-01' WHERE "Id" = 510
    `, /Historical timestamps outside the approved year range: .*sessions.*510.*StartTime.*10000-01-01/],
  ])('rejects %s before changing the clone', async (_, mutation, reason) => {
    const clone = await provision(backup);
    await clone.sql.query(mutation);
    const before = canonicalDump(clone.dump('data-and-schema'));
    await expect(adopt(clone)).rejects.toThrow(reason);
    expect(canonicalDump(clone.dump('data-and-schema'))).toEqual(before);
    await requireNoLedger(clone.sql);
    expect(await readOnly(source.sql, () => inspectData(source.sql))).toEqual(original);
  }, 30_000);

  it('preserves both infinity sentinels as PostgreSQL text and blocks the baseline', async () => {
    const clone = await provision(backup);
    await clone.sql.query(`
      UPDATE public.conferences SET "StartDate" = 'infinity', "EndDate" = '-infinity' WHERE "Id" = 120;
      UPDATE public.sessions SET "StartTime" = '-infinity', "EndTime" = 'infinity' WHERE "Id" = 510;
      UPDATE public.registrations SET "RegisteredAt" = 'infinity' WHERE "Id" = 610;
      UPDATE public.registrations SET "RegisteredAt" = '-infinity' WHERE "Id" = 612;
    `);
    const before = await readOnly(clone.sql, () => inspectData(clone.sql));
    expect(before.sentinels).toEqual([
      { table: 'conferences', id: 120, column: 'EndDate', value: '-infinity' },
      { table: 'conferences', id: 120, column: 'StartDate', value: 'infinity' },
      { table: 'registrations', id: 610, column: 'RegisteredAt', value: 'infinity' },
      { table: 'registrations', id: 612, column: 'RegisteredAt', value: '-infinity' },
      { table: 'sessions', id: 510, column: 'EndTime', value: 'infinity' },
      { table: 'sessions', id: 510, column: 'StartTime', value: '-infinity' },
    ]);
    const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: clone.connectionString }) });
    try {
      const projected = await readBusinessTimes(prisma, 120);
      expect(JSON.parse(JSON.stringify(projected))).toEqual([
        {
          startDate: 'infinity', endDate: '-infinity', startTime: '-infinity', endTime: 'infinity',
          registeredAt: 'infinity',
        },
        {
          startDate: 'infinity', endDate: '-infinity', startTime: '-infinity', endTime: 'infinity',
          registeredAt: '-infinity',
        },
      ]);
    } finally {
      await prisma.$disconnect();
    }
    const dump = canonicalDump(clone.dump('data-and-schema'));
    await expect(adopt(clone)).rejects.toThrow(/Historical timestamp sentinels require approved HTTP representation/);
    expect(await readOnly(clone.sql, () => inspectData(clone.sql))).toEqual(before);
    expect(canonicalDump(clone.dump('data-and-schema'))).toEqual(dump);
    await requireNoLedger(clone.sql);
    expect(await readOnly(source.sql, () => inspectData(source.sql))).toEqual(original);
  }, 30_000);
});
