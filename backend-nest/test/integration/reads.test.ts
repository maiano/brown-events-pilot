import { request, type IncomingMessage, type RequestOptions } from 'node:http';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.module.js';
import { GraphLoader } from '../../src/graph/graph-loader.js';
import {
  graphFixtures, graphFixtureSql, listFixtures, readCase, readRoutes,
  type GraphFixture, type ReadRoute,
} from '../fixtures/graph-fixtures.js';
import { compareGraphJson } from '../support/compare-graphs.js';
import { prepareTestRun } from '../support/test-database.js';

async function requestRawPath(url: string, path: string, options: RequestOptions = {}, body?: string) {
  const response = await new Promise<IncomingMessage>((resolve, reject) => {
    // Passing the raw path as a request option sends '%' and '%FF' as written.
    const req = request(url, { ...options, path }, resolve);
    req.once('error', reject);
    req.end(body);
  });
  response.setEncoding('utf8');
  let raw = '';
  for await (const chunk of response) raw += chunk;
  return { status: response.statusCode, body: JSON.parse(raw) as unknown };
}

describe('remaining reads and cross-route behavior', () => {
  let run: Awaited<ReturnType<typeof prepareTestRun>>;

  beforeAll(async () => {
    run = await prepareTestRun();
  }, 30_000);

  afterAll(async () => {
    await run?.dispose();
  }, 60_000);

  async function listen<T>(
    fixture: GraphFixture, reversed: boolean,
    exercise: (url: string, sql: Awaited<ReturnType<typeof run.create>>['sql'],
      app: Awaited<ReturnType<typeof createApp>>) => Promise<T>,
  ): Promise<T> {
    const database = await run.create('graph');
    await database.sql.query(graphFixtureSql(fixture, reversed));
    vi.stubEnv('DATABASE_URL', database.connectionString);
    const app = await createApp();
    try {
      await app.listen(0, '127.0.0.1');
      return await exercise(await app.getUrl(), database.sql, app);
    } finally {
      await app.close();
      vi.unstubAllEnvs();
    }
  }

  async function read(url: string, test: ReturnType<typeof readCase>): Promise<string> {
    const response = await fetch(url + test.path);
    expect(response.status).toBe(test.status);
    expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
    const raw = await response.text();
    compareGraphJson(raw, test.expected);
    return raw;
  }

  for (const { route, fixture } of listFixtures) {
    for (const reversed of [false, true]) {
      it(`${route} ${fixture.name} ${reversed ? 'reversed' : 'forward'}`, async () => {
        await listen(fixture, reversed, async (url) => {
          const test = readCase(fixture, route);
          if (fixture.name.startsWith('roots-')) expect(test.roots).toBe(Number(fixture.name.slice(6)));
          const cold = await read(url, test);
          expect(await read(url, test)).toBe(cold);
        });
      }, 30_000);
    }
  }

  const deep = graphFixtures.find(({ name }) => name === 'chain-deep')!;

  it('preserves all six bodies across different request orders on separate Nest listeners', async () => {
    const observations = new Map<ReadRoute, string>();
    const exercises: ReadRoute[][] = [
      ['conference', 'sessions', 'session', 'registrations', 'conferences', 'speakers', 'sessions'],
      ['conferences', 'sessions', 'speakers', 'registrations', 'session', 'conference', 'sessions'],
    ];
    for (const [index, schedule] of exercises.entries()) {
      await listen(deep, index === 1, async (url) => {
        for (const route of schedule) {
          const test = readCase(deep, route, route === 'registrations' ? 3 : 1);
          expect(test.roots).toBeGreaterThan(0);
          const raw = await read(url, test);
          if (observations.has(route)) expect(raw).toBe(observations.get(route));
          observations.set(route, raw);
        }
      });
    }
  }, 30_000);

  it('reflects committed scalars and relationships on the next request through each route', async () => {
    await listen(deep, false, async (url, sql) => {
      const before = new Map<ReadRoute, string>();
      for (const route of readRoutes) {
        before.set(route, await read(url, readCase(deep, route, route === 'registrations' ? 3 : 1)));
      }
      const newTitle = 'Committed terminal change';
      await sql.query('BEGIN');
      await sql.query('UPDATE sessions SET "Title" = $1, "SpeakerId" = $2 WHERE "Id" = 100', [newTitle, 900]);
      await sql.query('COMMIT');
      const rows = deep.rows.map((row) => row.kind === 'session' && row.id === 100
        ? { ...row, payload: { ...row.payload, title: newTitle, speakerId: 900 } } : row);
      for (const route of [...readRoutes].reverse()) {
        const test = readCase(deep, route, route === 'registrations' ? 3 : 1, rows);
        expect(test.reached.has('speaker:900')).toBe(true);
        const changed = await read(url, test);
        expect(changed).not.toBe(before.get(route));
        expect(await read(url, test)).toBe(changed);
      }
    });
  }, 30_000);

  it('distinguishes missing, empty, encoded, and invalid IDs on all four read routes', async () => {
    const empty = graphFixtures.find(({ name }) => name === 'roots-0')!;
    await listen(empty, false, async (url) => {
      for (const route of ['conference', 'session', 'sessions', 'registrations'] as const) {
        await read(url, readCase(empty, route, 2_147_483_647));
        await read(url, readCase(empty, route, 1));
        const populated = readCase(empty, route, 900);
        expect(populated.roots).toBe(1);
        await read(url, { ...populated, path: populated.path.replace('/900', '/%3900') });
        const test = readCase(empty, route, 1);
        const invalidPaths = ['%', '%FF', 'abc', 'junk', '0', '-1', '2147483648', '1e2', '1.5', '%201']
          .map((id) => test.path.replace('/1', `/${id}`));
        invalidPaths.push(url + test.path.replace('/1', '/%FF'));
        for (const path of invalidPaths) {
          expect(await requestRawPath(url, path), path).toStrictEqual({
            status: 400,
            body: {
              statusCode: 400, code: 'VALIDATION_ERROR', message: 'Request validation failed',
              errors: [{ field: 'id', message: 'id must be a positive signed 32-bit integer' }],
            },
          });
        }
        await read(url, { ...test, path: test.path.replace('/1', '/0001') });
      }
    });
  }, 30_000);

  it('keeps unmatched routes, malformed bodies, and internal URI errors distinct', async () => {
    const empty = graphFixtures.find(({ name }) => name === 'roots-0')!;
    await listen(empty, false, async (url, _sql, app) => {
      for (const path of ['/api/unknown/%', '/api/conferences/%FF/extra']) {
        expect(await requestRawPath(url, path)).toStrictEqual({
          status: 404, body: { statusCode: 404, code: 'NOT_FOUND', message: 'Resource not found' },
        });
      }
      const malformedPath = '/api/conferences/%FF';
      expect(await requestRawPath(url, malformedPath, { method: 'POST' })).toStrictEqual({
        status: 404, body: { statusCode: 404, code: 'NOT_FOUND', message: 'Resource not found' },
      });
      expect(await requestRawPath(url, malformedPath, {
        headers: { 'Content-Type': 'application/json', 'Content-Length': 1 },
      }, '{')).toStrictEqual({
        status: 400,
        body: {
          statusCode: 400, code: 'VALIDATION_ERROR', message: 'Request validation failed',
          errors: [{ field: 'body', message: 'body contains malformed JSON' }],
        },
      });
      vi.spyOn(app.get(GraphLoader), 'loadConference').mockRejectedValue(new URIError('internal error'));
      expect(await requestRawPath(url, '/api/conferences/1')).toStrictEqual({
        status: 500,
        body: { statusCode: 500, code: 'INTERNAL_SERVER_ERROR', message: 'An unexpected error occurred' },
      });
    });
  }, 30_000);
});
