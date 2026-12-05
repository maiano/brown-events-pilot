import { expect, it, vi } from 'vitest';
import { ConferencesService } from '../../src/conferences/conferences.service.js';
import type { PrismaService } from '../../src/database/prisma.service.js';
import type { GraphLoader } from '../../src/graph/graph-loader.js';
import type { Payloads } from '../../src/graph/graph-projection.js';

const input = { title: 'New Conf', startDate: '2026-12-10', endDate: '2026-12-11' };
const row: Payloads['conference'] = {
  ...input, id: 1, description: null, location: null, venue: null, maxAttendees: null, organizerName: null,
  website: null, status: 'UPCOMING', startDate: '2026-12-10 00:00:00', endDate: '2026-12-11 00:00:00',
};
const missing = { statusCode: 404, code: 'NOT_FOUND', message: 'Resource not found' };

it('GetAllAsync_ReturnsAllConferences', async () => {
  const rows = [{ ...row, title: 'Conf A' }, { ...row, id: 2, title: 'Conf B' }];
  const loadConferences = vi.fn(() => ({
    kind: 'conference', rootIds: [1, 2],
    rows: rows.map((payload) => ({ kind: 'conference', id: payload.id, payload })),
  }));
  const service = new ConferencesService({ loadConferences } as unknown as GraphLoader, {} as PrismaService);

  const body = JSON.parse(await service.getAll());
  expect(loadConferences).toHaveBeenCalledExactlyOnceWith();
  expect(body).toHaveLength(2);
  expect(body.map(({ id, title }: Payloads['conference']) => [id, title])).toEqual([[1, 'Conf A'], [2, 'Conf B']]);
  expect(body[0]).toMatchObject({ sessions: [], registrations: [], startDate: '2026-12-10T00:00:00' });
});

it('CreateAsync_PersistsConference', async () => {
  const insert = vi.fn((statement: TemplateStringsArray, title: string, ...values: unknown[]) => {
    expect(statement.join('?')).toMatch(/INSERT INTO public\.conferences[\s\S]*RETURNING/);
    expect(values.slice(0, 9)).toEqual([null, null, null,
      expect.objectContaining({ values: ['2026-12-10 00:00:00.000000'] }),
      expect.objectContaining({ values: ['2026-12-11 00:00:00.000000'] }),
      'UPCOMING', null, null, null]);
    return [{ ...row, id: 17, title }];
  });
  const service = new ConferencesService(
    {} as GraphLoader, { client: { $queryRaw: insert } } as unknown as PrismaService,
  );

  const body = JSON.parse(await service.create(input));
  expect(insert).toHaveBeenCalledTimes(1);
  expect(body).toMatchObject({ id: 17, title: 'New Conf', sessions: [], registrations: [] });
});

it('UpdateAsync_ChangesTitle', async () => {
  const stored = { ...row, title: 'Old Title' };
  const execute = vi.fn((statement: TemplateStringsArray, title: string, ...values: unknown[]) => {
    expect(statement.join('?')).toMatch(/UPDATE public\.conferences[\s\S]*WHERE "Id" = \?/);
    Object.assign(stored, { title, status: values[5] });
    return 1;
  });
  const transaction = { $executeRaw: execute };
  const transact = vi.fn((work: (tx: typeof transaction) => unknown) => work(transaction));
  const loadWritten = vi.fn(() => ({
    kind: 'conference', rootIds: [1], rows: [{ kind: 'conference', id: 1, payload: stored }],
  }));
  const service = new ConferencesService(
    { loadWritten } as unknown as GraphLoader, { client: { $transaction: transact } } as unknown as PrismaService,
  );

  const body = JSON.parse(await service.replace(1, { ...input, title: 'New Title', status: 'active' }));
  expect(execute.mock.calls[0].at(-1)).toBe(1);
  expect(loadWritten).toHaveBeenCalledExactlyOnceWith(transaction, 'conference', 1);
  expect(body).toMatchObject({ id: 1, title: 'New Title', status: 'ACTIVE' });
});

it('UpdateAsync_ReturnsNull_WhenNotFound (controlled NOT_FOUND)', async () => {
  const transaction = { $executeRaw: vi.fn(() => 0) };
  const loadWritten = vi.fn();
  const service = new ConferencesService({ loadWritten } as unknown as GraphLoader, {
    client: { $transaction: (work: (tx: typeof transaction) => unknown) => work(transaction) },
  } as unknown as PrismaService);

  await expect(service.replace(999, { ...input, status: 'UPCOMING' })).rejects.toMatchObject({ response: missing });
  expect(transaction.$executeRaw).toHaveBeenCalledExactlyOnceWith(
    expect.any(Array), input.title, null, null, null, expect.any(Object), expect.any(Object), 'UPCOMING', null, null, null, 999,
  );
  expect(loadWritten).not.toHaveBeenCalled();
});
