import { readFile } from 'node:fs/promises';
import type { Client } from 'pg';

export const businessTables = ['attendees', 'conferences', 'registrations', 'rooms', 'sessions', 'speakers'] as const;
type BusinessTable = typeof businessTables[number];
type BusinessRow = { Id: number } & Record<string, string | number | null>;
export type Snapshot = Record<BusinessTable, BusinessRow[]>;
type Sequence = { table: BusinessTable; last: number; called: boolean; maxId: number | null; next: number };
type HistoricalTimestamp = { table: string; id: number; column: string; value: string };

const catalogQuery = (await readFile('test/fixtures/catalog.sql', 'utf8')).replace(/^(?:\\.*|SET search_path TO pg_catalog;)\n/gm, '');
export const addD02 = `
  ALTER TABLE public.attendees ADD CONSTRAINT "UQ_attendees_Email" UNIQUE ("Email");
  ALTER TABLE public.registrations ADD CONSTRAINT "UQ_registrations_ConferenceId_AttendeeId"
    UNIQUE ("ConferenceId", "AttendeeId");
`;

export function canonicalDump(dump: string): string {
  return dump.replace(/^\\(?:un)?restrict .*\n/gm, '');
}

export async function readCatalog(sql: Client): Promise<unknown[][]> {
  await sql.query('SET LOCAL search_path TO pg_catalog');
  const { rows } = await sql.query<{ item: unknown[] }>(catalogQuery);
  return rows.map(({ item }) => item);
}

export async function readOnly<T>(sql: Client, read: () => Promise<T>): Promise<T> {
  await sql.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  try {
    await sql.query("SET LOCAL DateStyle TO ISO, YMD; SET LOCAL TimeZone TO 'UTC'");
    return await read();
  } finally {
    await sql.query('ROLLBACK');
  }
}

export async function inspectData(sql: Client) {
  const snapshot = {} as Snapshot;
  const sequences: Sequence[] = [];
  for (const table of businessTables) {
    // PostgreSQL serializes the entire row, including timestamps, before pg materializes it.
    const { rows } = await sql.query<{ row: BusinessRow }>(
      `SELECT to_jsonb(t) AS row FROM public.${table} t ORDER BY t."Id"`,
    );
    snapshot[table] = rows.map(({ row }) => row);
    const maxId = snapshot[table].at(-1)?.Id ?? null;
    const { rows: [{ last, called }] } = await sql.query<{ last: number; called: boolean }>(
      `SELECT last_value::int AS last, is_called AS called FROM public."${table}_Id_seq"`,
    );
    // The preceding structural comparison establishes INCREMENT 1, CACHE 1, NO CYCLE and integer bounds.
    sequences.push({ table, last, called, maxId, next: last + Number(called) });
  }

  const emails = await sql.query(`
    SELECT "Email" AS email, array_agg("Id" ORDER BY "Id") AS ids
    FROM public.attendees GROUP BY "Email" HAVING count(*) > 1 ORDER BY "Email"
  `);
  const pairs = await sql.query(`
    SELECT "ConferenceId" AS conference, "AttendeeId" AS attendee, array_agg("Id" ORDER BY "Id") AS ids
    FROM public.registrations GROUP BY "ConferenceId", "AttendeeId" HAVING count(*) > 1
    ORDER BY "ConferenceId", "AttendeeId"
  `);
  const unsupportedTimes = await sql.query<HistoricalTimestamp>(`
    SELECT "table", id, "column", value::text
    FROM (
      SELECT 'conferences' AS "table", "Id" AS id, name AS "column", value
      FROM public.conferences CROSS JOIN LATERAL (VALUES ('StartDate', "StartDate"), ('EndDate', "EndDate")) t(name,value)
      UNION ALL
      SELECT 'sessions', "Id", name, value
      FROM public.sessions CROSS JOIN LATERAL (VALUES ('StartTime', "StartTime"), ('EndTime', "EndTime")) t(name,value)
      UNION ALL
      SELECT 'registrations', "Id", 'RegisteredAt', "RegisteredAt" FROM public.registrations
    ) times
    WHERE NOT isfinite(value) OR value < timestamp '0001-01-01' OR value >= timestamp '10000-01-01'
    ORDER BY 1, 2, 3
  `);
  const sentinels = unsupportedTimes.rows.filter(({ value }) => value === 'infinity' || value === '-infinity');
  const outsideWireRange = unsupportedTimes.rows.filter((row) => !sentinels.includes(row));
  return { snapshot, sequences, emails: emails.rows, pairs: pairs.rows, sentinels, outsideWireRange };
}

export function checkData(inventory: Awaited<ReturnType<typeof inspectData>>): void {
  const { emails, pairs, sentinels, outsideWireRange, sequences } = inventory;
  if (emails.length) throw new Error(`Duplicate exact-email attendees: ${JSON.stringify(emails)}`);
  if (pairs.length) throw new Error(`Duplicate registration pairs: ${JSON.stringify(pairs)}`);
  if (sentinels.length) {
    throw new Error(`Historical timestamp sentinels require approved HTTP representation: ${JSON.stringify(sentinels)}`);
  }
  if (outsideWireRange.length) {
    throw new Error(`Historical timestamps outside the approved year range: ${JSON.stringify(outsideWireRange)}`);
  }
  const unsafe = sequences.filter(({ next, maxId }) => next > 2_147_483_647 || (maxId !== null && next <= maxId));
  if (unsafe.length) throw new Error(`Unsafe identity allocation: ${JSON.stringify(unsafe)}`);
}
