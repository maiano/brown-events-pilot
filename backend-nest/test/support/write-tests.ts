import { request } from 'node:http';
import type { Client } from 'pg';
import type { EntityKind, GraphRow } from '../../src/graph/graph-projection.js';
import { afterAll, beforeAll, expect, vi } from 'vitest';
import { createApp } from '../../src/app.module.js';
import { PrismaService } from '../../src/database/prisma.service.js';
import type { Prisma } from '../../src/generated/prisma/client.js';
import { prepareTestRun } from './test-database.js';

export const conferenceBody = { title: 'Test conference', startDate: '2026-12-10', endDate: '2026-12-11' };
export const sessionBody = {
  title: 'Test session', startTime: '2026-12-10T10:00', endTime: '2026-12-10T11:00', capacity: 10,
};
export const registrationBody = { firstName: 'Test', lastName: 'Attendee', email: 'synthetic@example.invalid' };
export const safe500 = { statusCode: 500, code: 'INTERNAL_SERVER_ERROR', message: 'An unexpected error occurred' };
export const missing = { statusCode: 404, code: 'NOT_FOUND', message: 'Resource not found' };
export const duplicate = {
  statusCode: 409, code: 'DUPLICATE_REGISTRATION', message: 'Attendee is already registered for this conference',
};

export function writeServer() {
  let run: Awaited<ReturnType<typeof prepareTestRun>>;
  let fixture: Awaited<ReturnType<typeof run.create>>;
  let app: Awaited<ReturnType<typeof createApp>>;
  let url: string;

  beforeAll(async () => {
    run = await prepareTestRun();
    fixture = await run.create('graph');
    vi.stubEnv('DATABASE_URL', fixture.connectionString);
    app = await createApp();
    await app.listen(0, '127.0.0.1');
    url = await app.getUrl();
  }, 30_000);

  afterAll(async () => {
    try {
      await app?.close();
    } finally {
      vi.unstubAllEnvs();
      await run?.dispose();
    }
  }, 60_000);

  async function json(method: string, path: string, body?: unknown, signal?: AbortSignal) {
    return raw(method, path, body === undefined ? undefined : JSON.stringify(body), 'application/json', { signal });
  }

  async function raw(
    method: string, path: string, body?: string | Buffer, media = 'application/json',
    { chunked, signal }: { chunked?: boolean; signal?: AbortSignal } = {},
  ) {
    // The raw path preserves undecodable ID segments. agent:false gives each caller its own connection.
    return new Promise<{ status: number; body: any; headers: Record<string, unknown> }>((resolve, reject) => {
      const req = request(url, {
        method, path, signal, agent: false, headers: {
          ...(media ? { 'Content-Type': media } : {}),
          ...(chunked ? { 'Transfer-Encoding': 'chunked' }
            : body === undefined ? {} : { 'Content-Length': Buffer.byteLength(body) }),
        },
      }, (response) => {
        response.setEncoding('utf8');
        let data = '';
        response.on('data', (chunk) => { data += chunk; });
        response.once('error', reject);
        response.once('end', () => {
          try {
            resolve({ status: response.statusCode!, body: JSON.parse(data), headers: response.headers });
          } catch (error) {
            reject(error);
          }
        });
      });
      req.once('error', reject);
      req.setTimeout(15_000, () => req.destroy(new Error('HTTP test timed out')));
      req.end(body);
    });
  }

  return {
    json, raw,
    get app() { return app; },
    get sql() { return fixture.sql; },
    get prisma() { return app.get(PrismaService).client; },
    async expect(method: string, path: string, status: number, input?: unknown) {
      const result = await json(method, path, input);
      expect(result.status, JSON.stringify(result.body)).toBe(status);
      expect(result.headers['content-type']).toBe('application/json; charset=utf-8');
      return result.body;
    },
  };
}

export function checkValidation(result: Awaited<ReturnType<ReturnType<typeof writeServer>['raw']>>, ...fields: string[]) {
  expect(result.status).toBe(400);
  expect(result.body).toStrictEqual({
    statusCode: 400, code: 'VALIDATION_ERROR', message: 'Request validation failed',
    errors: expect.arrayContaining(fields.map((field) => ({ field, message: expect.any(String) }))),
  });
  expect(result.body.errors).toHaveLength(fields.length);
}

export type TransactionHook = (transaction: Prisma.TransactionClient, statement: string, phase: 'before' | 'after') => Promise<void>;

export function interceptTransaction(transaction: Prisma.TransactionClient, hook: TransactionHook): Prisma.TransactionClient {
  return new Proxy(transaction, {
    get(target, property) {
      if (property !== '$queryRaw' && property !== '$executeRaw') return Reflect.get(target, property);
      return async (strings: TemplateStringsArray, ...values: unknown[]) => {
        const statement = strings.join('?');
        await hook(target, statement, 'before');
        const result = await target[property](strings, ...values);
        await hook(target, statement, 'after');
        return result;
      };
    },
  });
}

export async function readGraphRows(sql: Client): Promise<GraphRow[]> {
  const sources = {
    conference: 'conferences', session: 'sessions', room: 'rooms', speaker: 'speakers',
    registration: 'registrations', attendee: 'attendees',
  };
  const graph: GraphRow[] = [];
  for (const [kind, table] of Object.entries(sources)) {
    const { rows } = await sql.query(`SELECT to_jsonb(t) AS source FROM ${table} t ORDER BY "Id"`);
    for (const { source } of rows) {
      graph.push({
        kind: kind as EntityKind, id: source.Id,
        payload: Object.fromEntries(Object.entries(source).map(([key, value]) => [key[0].toLowerCase() + key.slice(1), value])),
      } as GraphRow);
    }
  }
  return graph;
}

export function databaseSqlState(error: Prisma.PrismaClientKnownRequestError) {
  const meta = error.meta as { driverAdapterError?: { cause?: { originalCode?: string } }; code?: string } | undefined;
  return meta?.driverAdapterError?.cause?.originalCode ?? meta?.code;
}
