import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { Prisma } from '../../src/generated/prisma/client.js';
import { compareGraphs, expectedRoots, reachedEntities } from '../support/compare-graphs.js';
import {
  conferenceBody, databaseSqlState, duplicate, interceptTransaction, missing, readGraphRows, registrationBody, safe500, writeServer,
  type TransactionHook,
} from '../support/write-tests.js';

type Connection = { pid: number; xid: string };
type Observation = {
  isolation: string; connection: Connection; afterAttendee?: Connection;
  blockedPid?: number;
  outcome?: 'commit' | 'rollback'; error?: string; state?: unknown;
};
const txConnection = (tx: Prisma.TransactionClient) =>
  tx.$queryRaw<Connection[]>`SELECT pg_backend_pid() AS pid, txid_current()::text AS xid`;

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((accept) => { resolve = accept; });
  return { promise, resolve };
}

async function waitForReadiness<T>(ready: Promise<T>, request: Promise<unknown>, signal: AbortSignal): Promise<T> {
  const deadline = new AbortController();
  try {
    return await Promise.race([
      ready,
      request.then(() => { throw new Error('Registration request completed before the transaction was ready'); }),
      delay(4_000, undefined, { signal: AbortSignal.any([signal, deadline.signal]) }).then(() => {
        throw new Error('Registration transaction did not reach the synchronization point');
      }),
    ]);
  } finally {
    deadline.abort();
  }
}

describe('registration contract and READ COMMITTED concurrency', () => {
  const server = writeServer();
  const path = (id: number) => `/api/conferences/${id}/register`;
  let independentPid: number;
  beforeAll(async () => {
    const { rows: [{ pid }] } = await server.sql.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
    independentPid = pid;
  });
  const post = (id: number, email: string, signal?: AbortSignal) =>
    server.json('POST', path(id), { ...registrationBody, email }, signal);

  async function conference() {
    return (await server.expect('POST', '/api/conferences', 201, conferenceBody)).id as number;
  }

  async function snapshot() {
    const { rows: [data] } = await server.sql.query(`
      SELECT (SELECT coalesce(jsonb_agg(to_jsonb(a) ORDER BY a."Id"), '[]') FROM attendees a) AS attendees,
             (SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r."Id"), '[]') FROM registrations r) AS registrations
    `);
    return data as {
      attendees: { Id: number; Email: string; FirstName: string; LastName: string }[];
      registrations: { Id: number; ConferenceId: number; AttendeeId: number; RegisteredAt: string; Status: string }[];
    };
  }

  async function checkPairs(before: Awaited<ReturnType<typeof snapshot>>, pairs: { id: number; email: string }[]) {
    const after = await snapshot();
    expect(after.attendees).toEqual(expect.arrayContaining(before.attendees));
    expect(after.registrations).toEqual(expect.arrayContaining(before.registrations));
    expect(after.attendees).toHaveLength(before.attendees.length + new Set(pairs.map(({ email }) => email)).size);
    expect(after.registrations).toHaveLength(before.registrations.length + pairs.length);
    for (const { id, email } of pairs) {
      const identities = after.attendees.filter(({ Email }) => Email === email);
      expect(identities).toHaveLength(1);
      expect(after.registrations.filter(({ ConferenceId, AttendeeId }) => ConferenceId === id && AttendeeId === identities[0].Id))
        .toEqual([{ Id: expect.any(Number), ConferenceId: id, AttendeeId: identities[0].Id,
          RegisteredAt: expect.any(String), Status: 'CONFIRMED' }]);
    }
    return after;
  }

  function observe(hook?: (observation: Observation) => TransactionHook, timeout?: number) {
    const client = server.prisma;
    const real = client.$transaction.bind(client);
    const events: Observation[] = [];
    type Callback = (tx: Prisma.TransactionClient) => Promise<unknown>;
    type Options = { timeout?: number; isolationLevel?: Prisma.TransactionIsolationLevel };
    const spy = vi.spyOn(client, '$transaction').mockImplementation((async (operation: Callback, options?: Options) => {
      if (options?.isolationLevel !== Prisma.TransactionIsolationLevel.ReadCommitted) return real(operation, options);
      let event: Observation | undefined;
      try {
        const result = await real(async (tx) => {
          const [{ transaction_isolation: isolation }] = await tx.$queryRaw<{ transaction_isolation: string }[]>`SHOW transaction_isolation`;
          const [connection] = await txConnection(tx);
          expect(isolation).toBe('read committed');
          expect(connection.pid).not.toBe(independentPid);
          const current = { isolation, connection } as Observation;
          event = current;
          events.push(current);
          return operation(interceptTransaction(tx, async (sameTx, statement, phase) => {
            if (statement.includes('INSERT INTO public.attendees') && phase === 'after') {
              [current.afterAttendee] = await txConnection(sameTx);
              expect(current.afterAttendee).toEqual(connection);
            }
            await hook?.(current)(sameTx, statement, phase);
          }));
        }, { ...options, ...(timeout === undefined ? {} : { timeout }) });
        event!.outcome = 'commit';
        return result;
      } catch (error) {
        if (event) {
          event.outcome = 'rollback';
          if (error instanceof Prisma.PrismaClientKnownRequestError) {
            event.error = error.code;
            event.state = databaseSqlState(error);
          } else if (error instanceof Error) {
            event.error = error.constructor.name;
          }
        }
        throw error;
      }
    }) as typeof client.$transaction);
    return { events, restore: () => spy.mockRestore() };
  }

  function report(
    name: string, observed: Observation[], before: Awaited<ReturnType<typeof snapshot>>,
    after: Awaited<ReturnType<typeof snapshot>>, responses: Awaited<ReturnType<typeof post>>[],
  ) {
    process.stdout.write(`M5_REGISTRATION ${JSON.stringify({
      case: name,
      responses: responses.map(({ status, body }) => ({
        status, body: status === 201 ? { id: body.id, conferenceId: body.conferenceId, attendeeId: body.attendeeId } : body,
      })),
      transactions: observed,
      before: {
        attendees: before.attendees.map(({ Id }) => Id),
        registrations: before.registrations.map(({ Id, ConferenceId, AttendeeId }) => [Id, ConferenceId, AttendeeId]),
      },
      after: {
        attendees: after.attendees.map(({ Id }) => Id),
        registrations: after.registrations.map(({ Id, ConferenceId, AttendeeId }) => [Id, ConferenceId, AttendeeId]),
      },
    })}\n`);
  }

  it.each([
    ['1 same new email and conference', true, true, [201, 409]],
    ['2 same new email across conferences', true, false, [201, 201]],
    ['3 different new emails across conferences', false, false, [201, 201]],
  ] as const)('case %s', async (name, sameEmail, sameConference, statuses) => {
    const first = await conference();
    const second = sameConference ? first : await conference();
    const email = `case-${name[0]}-a@example.invalid`;
    const other = sameEmail ? email : `case-${name[0]}-b@example.invalid`;
    const before = await snapshot();
    const ready = deferred<void>();
    let arrivals = 0;
    let resolutions = 0;
    const tracker = observe((event) => async (_tx, statement, phase) => {
      if (!statement.includes('INSERT INTO public.attendees')) return;
      if (phase === 'before') {
        if (++arrivals === 2) ready.resolve();
        await ready.promise;
        return;
      }
      if (!sameEmail || ++resolutions !== 1) return;
      const otherBackend = tracker.events.find(({ connection }) => connection.pid !== event.connection.pid)!.connection.pid;
      await vi.waitFor(async () => {
        const { rows: [{ blocked }] } = await server.sql.query(
          'SELECT $1::integer = ANY(pg_blocking_pids($2)) AS blocked', [event.connection.pid, otherBackend],
        );
        expect(blocked).toBe(true);
      }, { timeout: 3_000 });
      event.blockedPid = otherBackend;
    });
    try {
      const results = await Promise.all([post(first, email), post(second, other)]);
      expect(results.map(({ status }) => status).sort()).toEqual(statuses);
      expect(arrivals).toBe(2);
      expect(new Set(tracker.events.map(({ connection }) => connection.pid)).size).toBe(2);
      expect(tracker.events.filter(({ blockedPid }) => blockedPid !== undefined)).toHaveLength(sameEmail ? 1 : 0);
      expect(tracker.events.map(({ outcome }) => outcome).sort()).toEqual(
        sameConference ? ['commit', 'rollback'] : ['commit', 'commit']);
      expect(tracker.events.every(({ isolation, afterAttendee }) => isolation === 'read committed' && afterAttendee)).toBe(true);
      for (const result of results) {
        if (result.status === 409) expect(result.body).toEqual(duplicate);
        else expect(result.body).toMatchObject({
          conference: null, status: 'CONFIRMED', attendee: { firstName: registrationBody.firstName },
        });
      }
      const after = await checkPairs(before, sameConference ? [{ id: first, email }]
        : [{ id: first, email }, { id: second, email: other }]);
      for (const { status, body } of results) {
        if (status === 201) expect(after.registrations.find(({ Id }) => Id === body.id)).toMatchObject({
          ConferenceId: body.conferenceId, AttendeeId: body.attendeeId,
        });
      }
      report(name, tracker.events, before, after, results);
    } finally {
      ready.resolve();
      tracker.restore();
    }
  }, 20_000);

  it('case 4 rolls back a controlled failure after a newly inserted attendee', async () => {
    const id = await conference();
    const before = await snapshot();
    const email = 'case-4@example.invalid';
    const tracker = observe(() => async (tx, statement, phase) => {
      if (phase !== 'after' || !statement.includes('INSERT INTO public.attendees')) return;
      expect(await tx.$queryRaw`SELECT "Id" FROM attendees WHERE "Email"=${email}`).toHaveLength(1);
      expect(await snapshot()).toEqual(before);
      throw new Error('Controlled transaction failure after attendee insertion');
    });
    try {
      const result = await post(id, email);
      expect(result.status).toBe(500);
      expect(result.body).toEqual(safe500);
      expect(tracker.events).toMatchObject([{ outcome: 'rollback', isolation: 'read committed', afterAttendee: expect.any(Object) }]);
      const after = await snapshot();
      expect(after).toEqual(before);
      report('4 forced rollback', tracker.events, before, after, [result]);
    } finally {
      tracker.restore();
    }
  });

  it('case 5 repeatedly rejects an existing pair without changing stored identity', async () => {
    const id = await conference();
    const email = 'case-5@example.invalid';
    const tracker = observe();
    try {
      const initial = await post(id, email);
      expect(initial.status).toBe(201);
      const before = await snapshot();
      const results = [];
      for (let count = 0; count < 3; count++) {
        const response = await server.json('POST', path(id), { firstName: 'Different', lastName: 'Name', email });
        expect(response.status).toBe(409);
        expect(response.body).toEqual(duplicate);
        results.push(response);
      }
      const after = await snapshot();
      expect(after).toEqual(before);
      expect(after.attendees.filter(({ Email }) => Email === email)).toEqual([{
        Id: initial.body.attendeeId, Email: email, FirstName: registrationBody.firstName, LastName: registrationBody.lastName,
      }]);
      expect(tracker.events.map(({ outcome }) => outcome)).toEqual(['commit', 'rollback', 'rollback', 'rollback']);
      report('5 duplicate retries', tracker.events, before, after, [initial, ...results]);
    } finally {
      tracker.restore();
    }
  });

  it('case 6A times out an interactive transaction after attendee insertion, then retries', async ({ signal, onTestFinished }) => {
    const id = await conference();
    const email = 'case-6a@example.invalid';
    const before = await snapshot();
    const ready = deferred<Connection>();
    const resume = deferred<void>();
    const tracker = observe((event) => async (tx, statement, phase) => {
      if (phase !== 'after' || !statement.includes('INSERT INTO public.attendees')) return;
      expect(await tx.$queryRaw`SELECT "Id" FROM attendees WHERE "Email"=${email}`).toHaveLength(1);
      ready.resolve(event.connection);
      await resume.promise;
    }, 1_000);
    const pending = post(id, email, signal);
    let cleanupPromise: Promise<void> | undefined;
    const cleanup = () => cleanupPromise ??= (async () => {
      resume.resolve();
      try {
        await pending.catch(() => undefined);
      } finally {
        tracker.restore();
      }
    })();
    onTestFinished(cleanup);
    try {
      const connection = await waitForReadiness(ready.promise, pending, signal);
      expect(await snapshot()).toEqual(before);
      await vi.waitFor(async () => {
        signal.throwIfAborted();
        const { rows: [state] } = await server.sql.query('SELECT xact_start FROM pg_stat_activity WHERE pid=$1', [connection.pid]);
        expect(state?.xact_start ?? null).toBeNull();
      }, { timeout: 5_000 });
      resume.resolve();
      const result = await pending;
      expect(result.status).toBe(500);
      expect(result.body).toEqual(safe500);
      expect(tracker.events).toMatchObject([{ outcome: 'rollback', error: 'P2028', isolation: 'read committed' }]);
      const after = await snapshot();
      expect(after).toEqual(before);
      report('6A timeout', tracker.events, before, after, [result]);
    } finally {
      await cleanup();
    }
    const retryTracker = observe();
    try {
      const retry = await post(id, email, signal);
      expect(retry.status).toBe(201);
      expect(retryTracker.events).toMatchObject([{ outcome: 'commit', isolation: 'read committed' }]);
      report('6A retry', retryTracker.events, before, await checkPairs(before, [{ id, email }]), [retry]);
    } finally {
      retryTracker.restore();
    }
  }, 20_000);

  it('case 6B cancels a verified blocked PostgreSQL statement, then retries', async ({ signal, onTestFinished }) => {
    const id = await conference();
    const email = 'case-6b@example.invalid';
    const before = await snapshot();
    const lock = 150_506;
    const ready = deferred<Connection>();
    const setup = server.sql.query(`
      CREATE FUNCTION m5_hold_registration() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN PERFORM pg_advisory_xact_lock(150506); RETURN NEW; END $$;
      CREATE TRIGGER m5_hold_registration BEFORE INSERT ON registrations
        FOR EACH ROW EXECUTE FUNCTION m5_hold_registration();
    `);
    let lockAcquired: Promise<boolean> | undefined;
    let tracker: ReturnType<typeof observe> | undefined;
    let pending: ReturnType<typeof post> | undefined;
    let cleanupPromise: Promise<void> | undefined;
    const cleanup = () => cleanupPromise ??= (async () => {
      try {
        if (await lockAcquired?.catch(() => false)) await server.sql.query('SELECT pg_advisory_unlock($1)', [lock]);
      } finally {
        try {
          await pending?.catch(() => undefined);
        } finally {
          tracker?.restore();
          if (await setup.then(() => true, () => false)) {
            await server.sql.query('DROP TRIGGER m5_hold_registration ON registrations; DROP FUNCTION m5_hold_registration()');
          }
        }
      }
    })();
    onTestFinished(cleanup);
    try {
      await setup;
      signal.throwIfAborted();
      const { rows: [{ pid: blocking }] } = await server.sql.query('SELECT pg_backend_pid() AS pid');
      signal.throwIfAborted();
      lockAcquired = server.sql.query<{ acquired: boolean }>('SELECT pg_try_advisory_lock($1) AS acquired', [lock])
        .then(({ rows: [{ acquired }] }) => acquired);
      expect(await lockAcquired).toBe(true);
      signal.throwIfAborted();
      tracker = observe((event) => async (tx, statement, phase) => {
        if (phase !== 'after' || !statement.includes('INSERT INTO public.attendees')) return;
        expect(await tx.$queryRaw`SELECT "Id" FROM attendees WHERE "Email"=${email}`).toHaveLength(1);
        ready.resolve(event.connection);
      }, 10_000);
      pending = post(id, email, signal);
      const connection = await waitForReadiness(ready.promise, pending, signal);
      await vi.waitFor(async () => {
        signal.throwIfAborted();
        const { rows: [state] } = await server.sql.query(`
          SELECT pg_blocking_pids(pid) AS blockers, wait_event_type, wait_event,
                 query LIKE '%INSERT INTO public.registrations%' AS at_insert
          FROM pg_stat_activity WHERE pid=$1
        `, [connection.pid]);
        expect(state).toEqual({ blockers: [blocking], wait_event_type: 'Lock', wait_event: 'advisory', at_insert: true });
      }, { timeout: 5_000 });
      expect(await snapshot()).toEqual(before);
      const { rows } = await server.sql.query('SELECT pg_cancel_backend($1) AS cancelled', [connection.pid]);
      expect(rows).toEqual([{ cancelled: true }]);
      const result = await pending;
      expect(result.status).toBe(500);
      expect(result.body).toEqual(safe500);
      expect(tracker.events).toMatchObject([{ outcome: 'rollback', error: 'P2010', state: '57014', isolation: 'read committed' }]);
      const { rows: [ended] } = await server.sql.query('SELECT xact_start FROM pg_stat_activity WHERE pid=$1', [connection.pid]);
      expect(ended?.xact_start ?? null).toBeNull();
      const after = await snapshot();
      expect(after).toEqual(before);
      report('6B blocked statement cancelled', tracker.events, before, after, [result]);
    } finally {
      await cleanup();
    }
    const retryTracker = observe();
    try {
      const retry = await post(id, email, signal);
      expect(retry.status).toBe(201);
      expect(retryTracker.events).toMatchObject([{ outcome: 'commit', isolation: 'read committed' }]);
      report('6B retry', retryTracker.events, before, await checkPairs(before, [{ id, email }]), [retry]);
    } finally {
      retryTracker.restore();
    }
  }, 20_000);

  it('returns 404 for missing parents and rolls back attendee insertion on a concurrent FK deletion', async () => {
    const id = await conference();
    const email = 'deleted-parent@example.invalid';
    const before = await snapshot();
    const tracker = observe(() => async (_tx, statement, phase) => {
      if (phase === 'before' && statement.includes('INSERT INTO public.registrations')) {
        await server.sql.query('DELETE FROM conferences WHERE "Id"=$1', [id]);
      }
    });
    try {
      const missingParent = await post(2147483647, email);
      const raced = await post(id, email);
      for (const result of [missingParent, raced]) {
        expect(result.status).toBe(404);
        expect(result.body).toEqual(missing);
      }
      const after = await snapshot();
      expect(after).toEqual(before);
      expect(tracker.events).toMatchObject([
        { isolation: 'read committed', outcome: 'rollback' },
        { isolation: 'read committed', outcome: 'rollback', error: 'P2010', state: '23503', afterAttendee: expect.any(Object) },
      ]);
      expect(tracker.events[0].afterAttendee).toBeUndefined();
      report('registration parent race', tracker.events, before, after, [missingParent, raced]);
    } finally {
      tracker.restore();
    }
  });

  it('preserves the captured registration graph, both React payloads and exact stored identity', async () => {
    await server.sql.query(await readFile('test/fixtures/legacy-write-fixtures.sql', 'utf8'));
    const shared = 'shared@example.invalid';
    const form = { firstName: 'Different', lastName: 'Submitted', email: shared, phone: '', company: 'Synthetic company' };
    const modal = { ...form, dietaryRequirements: '', sessionId: 202 };

    // Cold and primed requests start from the same legacy fixture relationships.
    const cold = await server.expect('POST', path(102), 201, modal);
    expect(cold).toMatchObject({
      conference: null, attendeeId: 501, status: 'CONFIRMED',
      attendee: { id: 501, firstName: 'Original', lastName: 'Attendee', email: shared },
    });
    const expected = expectedRoots(await readGraphRows(server.sql), 'registration', [cold.id])[0] as Record<string, unknown>;
    compareGraphs(cold, { ...expected, conference: null });
    expect(cold.attendee.registrations.filter((member: unknown) => member === null)).toHaveLength(1);
    expect(cold.attendee.registrations.find((member: { id: number } | null) => member?.id === 601)).toMatchObject({
      conference: { id: 101, sessions: [{ id: 201 }, { id: 203 }], registrations: [null] }, attendee: null,
    });
    await server.sql.query('DELETE FROM registrations WHERE "Id"=$1', [cold.id]);
    await server.expect('GET', '/api/conferences/101', 200);
    await server.expect('GET', '/api/conferences/102', 200);
    const primed = await server.expect('POST', path(102), 201, { ...modal, sessionId: null });
    compareGraphs(primed, { ...cold, id: primed.id, registeredAt: primed.registeredAt });
    const rows = await readGraphRows(server.sql);
    const readRoots = rows.filter((row) => row.kind === 'registration' && row.payload.conferenceId === 102).map(({ id }) => id);
    compareGraphs(await server.expect('GET', '/api/conferences/102/registrations', 200), expectedRoots(rows, 'registration', readRoots));
    expect(await server.expect('POST', path(102), 409, form)).toEqual(duplicate);

    // Reach the destination through a separate historical path via a shared speaker and room.
    await server.sql.query(`UPDATE sessions SET "SpeakerId"=301, "RoomId"=401 WHERE "Id"=202`);
    const other = { ...form, email: 'Shared@example.invalid' };
    const caseVariant = await server.expect('POST', path(101), 201, other);
    expect(caseVariant).toMatchObject({ conference: null, attendee: { email: other.email, registrations: [null] } });
    expect(caseVariant.attendeeId).not.toBe(501);
    const variant = await server.expect('POST', path(102), 201, other);
    const oracle = expectedRoots(await readGraphRows(server.sql), 'registration', [variant.id])[0] as Record<string, unknown>;
    compareGraphs(variant, { ...oracle, conference: null });
    expect(reachedEntities(variant, 'registration')).toContain('conference:102');
    const state = await snapshot();
    expect(state.attendees.filter(({ Email }) => [shared, other.email].includes(Email))).toEqual([
      { Id: caseVariant.attendeeId, Email: other.email, FirstName: other.firstName, LastName: other.lastName },
      { Id: 501, Email: shared, FirstName: 'Original', LastName: 'Attendee' },
    ]);
    expect(state.registrations.find(({ Id }) => Id === primed.id)).toEqual({
      Id: primed.id, ConferenceId: 102, AttendeeId: 501, Status: 'CONFIRMED', RegisteredAt: primed.registeredAt,
    });
    expect((await server.sql.query(`
      SELECT table_name, column_name FROM information_schema.columns
      WHERE table_schema='public' AND table_name IN ('attendees', 'registrations')
      ORDER BY table_name, ordinal_position
    `)).rows.map(({ column_name }) => column_name)).toEqual([
      'Id', 'FirstName', 'LastName', 'Email', 'Id', 'RegisteredAt', 'Status', 'ConferenceId', 'AttendeeId',
    ]);
  });
});
