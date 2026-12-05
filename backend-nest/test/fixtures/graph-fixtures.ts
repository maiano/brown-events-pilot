import { pathToFileURL } from 'node:url';
import { expectedRoots, reachedEntities } from '../support/compare-graphs.js';
import type { EntityKind, GraphRow } from '../../src/graph/graph-projection.js';

export const specialText = 'Quote " slash \\ Unicode café 会议 😀\n\r\t\b\f\u0001\u001f';
const start = '2026-12-10 09:00:00.123456';
const end = '2026-12-10 10:00:00.12';

const conference = (id: number): GraphRow => ({
  kind: 'conference', id, payload: {
    id, title: `Conference ${id}`, description: id === 1 ? specialText : null, location: '',
    venue: 'Test venue', startDate: start, endDate: end, status: 'UPCOMING',
    maxAttendees: 40, organizerName: 'Organizer', website: null,
  },
});
const session = (id: number, conferenceId: number, speakerId: number | null, roomId: number | null): GraphRow => ({
  kind: 'session', id, payload: {
    id, conferenceId, speakerId, roomId, title: id === 1 ? specialText : `Session ${id}`,
    description: id === 1 ? '' : null, startTime: start, endTime: end, capacity: 15,
  },
});
const speaker = (id: number): GraphRow => ({
  kind: 'speaker', id, payload: { id, firstName: 'Ada', lastName: `Speaker ${id}`, bio: specialText, email: null },
});
const room = (id: number): GraphRow => ({
  kind: 'room', id, payload: { id, name: `Room ${id}`, capacity: 25, location: null },
});
const attendee = (id: number): GraphRow => ({
  kind: 'attendee', id, payload: { id, firstName: 'Lin', lastName: 'Attendee', email: `probe-${id}@example.invalid` },
});
const registration = (id: number, conferenceId: number, attendeeId: number): GraphRow => ({
  kind: 'registration', id, payload: { id, conferenceId, attendeeId, registeredAt: '2026-11-25 11:00:00.876543', status: 'CONFIRMED' },
});

export type GraphFixture = { name: string; conferenceId: number; rows: GraphRow[] };
const disconnected = [
  conference(900), session(900, 900, 900, 900), speaker(900), room(900), attendee(900), registration(900, 900, 900),
];

function width(count: number): GraphFixture {
  const rows = [conference(1), ...disconnected];
  for (let index = 0; index < count; index++) {
    const pair = Math.floor(index / 2) + 1;
    if (index % 2 === 0) rows.push(speaker(pair), room(pair));
    rows.push(session(index + 1, 1, pair, pair));
  }
  return { name: `roots-${count}`, conferenceId: 1, rows };
}

function chain(length: number, name: string): GraphFixture {
  const rows = [
    ...disconnected, conference(1), session(1, 1, 1, null), speaker(1),
    conference(2), session(2, 2, 1, 2), room(2),
    conference(3), session(3, 3, null, 2),
  ];
  // Each pair of registrations links one further conference through its attendee.
  for (let i = 0; i < length; i++) {
    const id = i + 3;
    rows.push(conference(id + 1), attendee(id), registration(i * 2 + 1, id, id), registration(i * 2 + 2, id + 1, id));
  }
  if (name === 'dense') {
    rows.push(room(1), session(4, 1, 1, 1), session(5, 1, 1, 1));
  } else {
    rows.push(session(100, 3 + length, null, null));
  }
  return { name, conferenceId: 1, rows };
}

export const graphFixtures = [
  width(0),
  { ...width(0), name: 'unknown', conferenceId: 2_147_483_647 },
  width(1), width(10), width(50), chain(1, 'chain-short'), chain(4, 'chain-deep'), chain(1, 'dense'),
];

export const listRoutes = ['sessions', 'conferences', 'registrations', 'speakers'] as const;
export const readRoutes = [...listRoutes, 'conference', 'session'] as const;
export type ReadRoute = typeof readRoutes[number];

export function readCase(fixture: GraphFixture, route: ReadRoute, id = fixture.conferenceId, rows = fixture.rows) {
  const selectors: Record<ReadRoute, { kind: EntityKind; path: string; detail?: boolean }> = {
    sessions: { kind: 'session', path: `/api/conferences/${id}/sessions` },
    conferences: { kind: 'conference', path: '/api/conferences' },
    registrations: { kind: 'registration', path: `/api/conferences/${id}/registrations` },
    speakers: { kind: 'speaker', path: '/api/speakers' },
    conference: { kind: 'conference', path: `/api/conferences/${id}`, detail: true },
    session: { kind: 'session', path: `/api/sessions/${id}`, detail: true },
  };
  const selector = selectors[route];
  const ids = rows.flatMap((row) => {
    if (row.kind !== selector.kind || (selector.detail && row.id !== id)) return [];
    if ((route === 'sessions' && row.kind === 'session' || route === 'registrations' && row.kind === 'registration')
        && row.payload.conferenceId !== id) return [];
    return [row.id];
  }).sort((a, b) => a - b);
  const roots = expectedRoots(rows, selector.kind, ids);
  const reached = new Set(roots.flatMap((root) => [...reachedEntities(root, selector.kind)]));
  const expected = route === 'sessions' ? { data: roots } : selector.detail
    ? roots[0] ?? { statusCode: 404, code: 'NOT_FOUND', message: 'Resource not found' }
    : roots;
  return {
    path: selector.path, expected, reached, roots: ids.length, reachable: reached.size,
    status: selector.detail && ids.length === 0 ? 404 : 200,
  };
}

function readWidth(route: typeof listRoutes[number], count: number): GraphFixture {
  const rows: GraphRow[] = [];
  const fixture = { name: `roots-${count}`, conferenceId: 1, rows };
  if (route === 'conferences' && count === 0) {
    rows.push(speaker(900), room(900), attendee(900));
    return fixture;
  }

  rows.push(conference(1));
  if (route !== 'conferences') rows.push(conference(900), session(900, 900, null, null));
  if (count === 0) return fixture;
  if (route !== 'conferences' || count > 1) rows.push(conference(2));
  rows.push(speaker(1), room(1), session(1, 1, 1, 1), session(2, 1, null, null), attendee(1), registration(1, 1, 1));
  if (route !== 'conferences' || count > 1) {
    rows.push(session(3, 2, 1, 1), registration(2, 2, 1));
    const other = rows.find((row) => row.kind === 'conference' && row.id === 2);
    if (other?.kind === 'conference') other.payload.status = 'MixedCase';
  }
  if (route === 'conferences') {
    rows.push(speaker(900), room(900), attendee(900));
    for (let id = 3; id <= count; id++) rows.push(conference(id));
  } else if (route === 'speakers') {
    for (let id = 2; id <= count; id++) rows.push(speaker(id));
  } else {
    for (let id = 2; id <= count; id++) rows.push(attendee(id), registration(id + 1, 1, id));
  }
  return fixture;
}

export const listFixtures = listRoutes.flatMap((route) => {
  const fixtures = route === 'sessions'
    ? graphFixtures
    : [0, 1, 10, 50].map((count) => readWidth(route, count)).concat(graphFixtures.filter(({ name }) => name === 'chain-deep')
      .map((fixture) => route === 'registrations' ? { ...fixture, conferenceId: 3 } : fixture));
  return fixtures.map((fixture) => ({ route, fixture }));
});

const tables: Record<EntityKind, string> = {
  conference: 'conferences', speaker: 'speakers', room: 'rooms',
  attendee: 'attendees', session: 'sessions', registration: 'registrations',
};

export function graphFixtureSql(fixture: GraphFixture, reversed: boolean): string {
  const rows = reversed ? [...fixture.rows].reverse() : fixture.rows;
  return (Object.keys(tables) as EntityKind[]).map((kind) => {
    const records = rows.filter((row) => row.kind === kind).map(({ payload }) =>
      Object.fromEntries(Object.entries(payload).map(([key, value]) => [key[0].toUpperCase() + key.slice(1), value])));
    const table = `public.${tables[kind]}`;
    return `INSERT INTO ${table} SELECT *
      FROM jsonb_populate_recordset(NULL::${table}, $fixture$${JSON.stringify(records)}$fixture$::jsonb);`;
  }).join('\n');
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const suite = process.argv[2];
  const cases: { route: ReadRoute; fixture: GraphFixture }[] = suite === 'all-lists' ? listFixtures
    : suite === 'read-details' ? (['conference', 'session'] as const).flatMap((route) => [
      { route, fixture: graphFixtures.find(({ name }) => name === 'chain-deep')! },
      { route, fixture: graphFixtures.find(({ name }) => name === 'unknown')! },
    ])
    : graphFixtures.map((fixture) => ({ route: 'sessions', fixture }));
  console.log(JSON.stringify(cases.map(({ route, fixture }) => {
    const { reached: _, ...test } = readCase(fixture, route);
    return {
      route, name: fixture.name, ...test,
      forward: graphFixtureSql(fixture, false), reversed: graphFixtureSql(fixture, true),
    };
  })));
}
