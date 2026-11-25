import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.module.js';
import type { GraphRow } from '../../src/graph/graph-projection.js';
import { graphFixtures, graphFixtureSql } from '../fixtures/graph-fixtures.js';
import { compareGraphs, expectedGraph, reachedEntities } from '../support/compare-graphs.js';
import { prepareTestRun } from '../support/test-database.js';

describe('conference sessions HTTP graph', () => {
  let run: Awaited<ReturnType<typeof prepareTestRun>>;

  beforeAll(async () => {
    run = await prepareTestRun();
  }, 30_000);

  afterAll(async () => {
    await run?.dispose();
  }, 60_000);

  for (const fixture of graphFixtures) {
    for (const reversed of [false, true]) {
      it(`returns every required branch for ${fixture.name}, ${reversed ? 'reversed' : 'forward'}`, async () => {
        const database = await run.create('graph');
        await database.sql.query(graphFixtureSql(fixture, reversed));
        vi.stubEnv('DATABASE_URL', database.connectionString);
        const app = await createApp();
        try {
          await app.listen(0, '127.0.0.1');
          const url = await app.getUrl();
          const read = async (id: string | number) => fetch(`${url}/api/conferences/${id}/sessions`);
          const response = await read(fixture.conferenceId);
          expect(response.status).toBe(200);
          expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
          const body = await response.json();

          // Read all five fields independently of the Prisma query and timestamp code.
          const results = await database.sql.query<{ kind: GraphRow['kind']; id: number; timestamps: object }>(`
            SELECT 'conference' AS kind, "Id" AS id,
              jsonb_build_object('startDate', "StartDate"::text, 'endDate', "EndDate"::text) AS timestamps FROM conferences
            UNION ALL
            SELECT 'session', "Id", jsonb_build_object('startTime', "StartTime"::text, 'endTime', "EndTime"::text) FROM sessions
            UNION ALL
            SELECT 'registration', "Id", jsonb_build_object('registeredAt', "RegisteredAt"::text) FROM registrations
          `);
          const timestamps = new Map(results.rows.map((row) => [`${row.kind}:${row.id}`, row.timestamps]));
          for (const row of fixture.rows) {
            const fields = timestamps.get(`${row.kind}:${row.id}`);
            if (fields) expect(row.payload).toMatchObject(fields);
          }
          compareGraphs(body, expectedGraph(fixture));
          if (fixture.name === 'chain-deep') {
            const reached = reachedEntities(body.data[0], 'session');
            expect(reached).toContain('session:100');
            expect(reached).toContain('attendee:6');
            expect(reached).not.toContain('conference:900');
            const update = 'New title after a committed write';
            await database.sql.query('UPDATE sessions SET "Title" = $1 WHERE "Id" = 100', [update]);
            const changed = fixture.rows.map((row) => row.kind === 'session' && row.id === 100
              ? { ...row, payload: { ...row.payload, title: update } } : row);
            compareGraphs(await (await read(fixture.conferenceId)).json(), expectedGraph(fixture, changed));
          }
          if (fixture.name === 'unknown' && !reversed) {
            for (const id of ['junk', '0', '-1', '2147483648', '1e2', '1.5', '%201']) {
              const invalid = await read(id);
              expect(invalid.status).toBe(400);
              expect(await invalid.json()).toEqual({
                statusCode: 400, code: 'VALIDATION_ERROR', message: 'Request validation failed',
                errors: [{ field: 'id', message: 'id must be a positive signed 32-bit integer' }],
              });
            }
            expect(await (await read('0001')).json()).toEqual({ data: [] });
          }
        } finally {
          await app.close();
          vi.unstubAllEnvs();
        }
      }, 30_000);
    }
  }
});
