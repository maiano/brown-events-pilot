import { pathToFileURL } from 'node:url';
import { expectedGraph, reachedEntities } from '../support/compare-graphs.js';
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
  console.log(JSON.stringify(graphFixtures.map((fixture) => {
    const expected = expectedGraph(fixture);
    const reachable = new Set(expected.data.flatMap((root) => [...reachedEntities(root, 'session')]));
    return {
      name: fixture.name, conferenceId: fixture.conferenceId, expected, reachable: reachable.size,
      forward: graphFixtureSql(fixture, false), reversed: graphFixtureSql(fixture, true),
    };
  })));
}
