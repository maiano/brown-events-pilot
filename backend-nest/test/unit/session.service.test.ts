import { expect, it, vi } from 'vitest';
import { ConferencesService } from '../../src/conferences/conferences.service.js';
import type { PrismaService } from '../../src/database/prisma.service.js';
import type { GraphLoader } from '../../src/graph/graph-loader.js';
import type { GraphRow, Payloads } from '../../src/graph/graph-projection.js';
import { SessionsService } from '../../src/sessions/sessions.service.js';

const input = { title: 'Updated Title', capacity: 200, startTime: '2026-12-10T10:00', endTime: '2026-12-10T11:00' };
const conference: Payloads['conference'] = {
  id: 1, title: 'C1', description: null, location: null, venue: null, maxAttendees: null, organizerName: null,
  website: null, status: 'UPCOMING', startDate: '2026-12-10 00:00:00', endDate: '2026-12-11 00:00:00',
};
const session: Payloads['session'] = {
  id: 11, conferenceId: 1, title: 'Test Session', capacity: 100, description: null, speakerId: null, roomId: null,
  startTime: '2026-12-10 10:00:00', endTime: '2026-12-10 11:00:00',
};

it('GetSessionsAsync_ReturnsOnlyConferenceSessions', async () => {
  const sessions = [
    { ...session, speakerId: 31 }, { ...session, id: 12 }, { ...session, id: 13, conferenceId: 2, speakerId: 31 },
  ];
  const rows: GraphRow[] = [
    { kind: 'conference', id: 1, payload: conference },
    { kind: 'conference', id: 2, payload: { ...conference, id: 2, title: 'C2' } },
    { kind: 'speaker', id: 31, payload: { id: 31, firstName: 'Shared', lastName: 'Speaker', bio: null, email: null } },
    ...sessions.map((payload): GraphRow => ({ kind: 'session', id: payload.id, payload })),
  ];
  const loadConferenceSessions = vi.fn((id: number) => ({
    kind: 'session', rootIds: sessions.filter(({ conferenceId }) => conferenceId === id).map(({ id }) => id), rows,
  }));
  const service = new ConferencesService({ loadConferenceSessions } as unknown as GraphLoader, {} as PrismaService);

  const { data } = JSON.parse(await service.getSessions(1));
  expect(loadConferenceSessions).toHaveBeenCalledExactlyOnceWith(1);
  expect(data.map(({ id, conferenceId }: Payloads['session']) => [id, conferenceId])).toEqual([[11, 1], [12, 1]]);
  expect(data[0].speaker.sessions).toMatchObject([null, { id: 13, conferenceId: 2 }]);
});

it('UpdateAsync_ChangesSessionTitle', async () => {
  const stored = { ...session };
  const select = vi.fn((_statement: TemplateStringsArray, id: number) => id === stored.id ? [{ id }] : []);
  const execute = vi.fn((statement: TemplateStringsArray, title: string, ...values: unknown[]) => {
    expect(statement.join('?')).toMatch(/UPDATE public\.sessions[\s\S]*WHERE "Id" = \?/);
    Object.assign(stored, { title, capacity: values[3] });
    return 1;
  });
  const transaction = { $queryRaw: select, $executeRaw: execute };
  const loadWritten = vi.fn(() => ({
    kind: 'session', rootIds: [11], rows: [
      { kind: 'session', id: 11, payload: stored }, { kind: 'conference', id: 1, payload: conference },
    ],
  }));
  const service = new SessionsService({ loadWritten } as unknown as GraphLoader, {
    client: { $transaction: (work: (tx: typeof transaction) => unknown) => work(transaction) },
  } as unknown as PrismaService);

  const body = JSON.parse(await service.replace(11, input));
  expect(select).toHaveBeenCalledExactlyOnceWith(expect.any(Array), 11);
  expect(execute.mock.calls[0].at(-1)).toBe(11);
  expect(loadWritten).toHaveBeenCalledExactlyOnceWith(transaction, 'session', 11);
  expect(body).toMatchObject({ id: 11, title: 'Updated Title', capacity: 200, conference: { id: 1, sessions: [null] } });
});

it('UpdateAsync_ReturnsNull_WhenNotFound (controlled NOT_FOUND)', async () => {
  const transaction = { $queryRaw: vi.fn(() => []), $executeRaw: vi.fn() };
  const loadWritten = vi.fn();
  const service = new SessionsService({ loadWritten } as unknown as GraphLoader, {
    client: { $transaction: (work: (tx: typeof transaction) => unknown) => work(transaction) },
  } as unknown as PrismaService);

  await expect(service.replace(9999, input)).rejects.toMatchObject({
    response: { statusCode: 404, code: 'NOT_FOUND', message: 'Resource not found' },
  });
  expect(transaction.$queryRaw).toHaveBeenCalledExactlyOnceWith(expect.any(Array), 9999);
  expect(transaction.$executeRaw).not.toHaveBeenCalled();
  expect(loadWritten).not.toHaveBeenCalled();
});
