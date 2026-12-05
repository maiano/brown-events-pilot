import { isDeepStrictEqual } from 'node:util';
import type { PrismaClient } from '../generated/prisma/client.js';

// Business schema from 20261124212457_init. PostgreSQL names are case-sensitive.
const id = ['integer', true, 'd'];
const integer = ['integer', true, ''];
const optionalInteger = ['integer', false, ''];
const text = ['text', true, ''];
const optionalText = ['text', false, ''];
const timestamp = ['timestamp without time zone', true, ''];

const columns = {
  attendees: { Id: id, FirstName: text, LastName: text, Email: text },
  conferences: {
    Id: id, Title: text, Description: optionalText, Location: optionalText, Venue: optionalText,
    StartDate: timestamp, EndDate: timestamp, Status: text, MaxAttendees: optionalInteger,
    OrganizerName: optionalText, Website: optionalText,
  },
  registrations: { Id: id, RegisteredAt: timestamp, Status: text, ConferenceId: integer, AttendeeId: integer },
  rooms: { Id: id, Name: text, Capacity: integer, Location: optionalText },
  sessions: {
    Id: id, Title: text, Description: optionalText, StartTime: timestamp, EndTime: timestamp,
    Capacity: integer, ConferenceId: integer, SpeakerId: optionalInteger, RoomId: optionalInteger,
  },
  speakers: { Id: id, FirstName: text, LastName: text, Bio: optionalText, Email: optionalText },
};

function key(kind: 'p' | 'u', names: string[]) {
  return { kind, columns: names, target: null, enforceable: true };
}

function foreignKey(column: string, table: string, deleteAction: 'a' | 'c') {
  return {
    kind: 'f', columns: [column], enforceable: true,
    target: ['public', table, ['Id'], 'a', deleteAction, 's'],
  };
}

const relationships = {
  attendees: { UQ_attendees_Email: key('u', ['Email']) },
  conferences: {},
  registrations: {
    UQ_registrations_ConferenceId_AttendeeId: key('u', ['ConferenceId', 'AttendeeId']),
    FK_registrations_conferences_ConferenceId: foreignKey('ConferenceId', 'conferences', 'c'),
    FK_registrations_attendees_AttendeeId: foreignKey('AttendeeId', 'attendees', 'c'),
  },
  rooms: {},
  sessions: {
    FK_sessions_conferences_ConferenceId: foreignKey('ConferenceId', 'conferences', 'c'),
    FK_sessions_speakers_SpeakerId: foreignKey('SpeakerId', 'speakers', 'a'),
    FK_sessions_rooms_RoomId: foreignKey('RoomId', 'rooms', 'a'),
  },
  speakers: {},
};

type Table = keyof typeof columns;
type Catalog = { name: Table; columns: unknown; constraints: unknown; sequences: unknown };

// One catalog snapshot does not scan application rows, advance sequences, or depend on the migration ledger.
export async function schemaMismatch(prisma: PrismaClient): Promise<string | undefined> {
  const catalog = await prisma.$queryRaw<Catalog[]>`
    SELECT t.relname AS name,
      (SELECT jsonb_object_agg(a.attname, jsonb_build_array(
         pg_catalog.format_type(a.atttypid, a.atttypmod), a.attnotnull, a.attidentity))
       FROM pg_catalog.pg_attribute a
       WHERE a.attrelid = t.oid AND a.attnum > 0 AND NOT a.attisdropped) AS columns,
      (SELECT jsonb_object_agg(c.conname, jsonb_build_object(
         'kind', c.contype,
         'columns', ARRAY(SELECT a.attname FROM unnest(c.conkey) WITH ORDINALITY k(num, position)
           JOIN pg_catalog.pg_attribute a ON a.attrelid = t.oid AND a.attnum = k.num ORDER BY k.position),
         'target', CASE WHEN c.contype = 'f' THEN jsonb_build_array(
           ns.nspname, f.relname,
           ARRAY(SELECT a.attname FROM unnest(c.confkey) WITH ORDINALITY k(num, position)
             JOIN pg_catalog.pg_attribute a ON a.attrelid = f.oid AND a.attnum = k.num ORDER BY k.position),
           c.confupdtype, c.confdeltype, c.confmatchtype) END,
         'enforceable', c.convalidated AND NOT c.condeferrable AND NOT c.condeferred
           AND (c.contype NOT IN ('p', 'u') OR (i.indisvalid AND i.indisready AND i.indimmediate))))
       FROM pg_catalog.pg_constraint c
       LEFT JOIN pg_catalog.pg_class f ON f.oid = c.confrelid
       LEFT JOIN pg_catalog.pg_namespace ns ON ns.oid = f.relnamespace
       LEFT JOIN pg_catalog.pg_index i ON i.indexrelid = c.conindid
       WHERE c.conrelid = t.oid AND c.contype IN ('p', 'u', 'f', 'c', 'x')) AS constraints,
      (SELECT jsonb_object_agg(s.relname, jsonb_build_array(
         a.attname, pg_catalog.format_type(p.seqtypid, -1), p.seqstart,
         p.seqincrement, p.seqmin, p.seqmax, p.seqcache, p.seqcycle))
       FROM pg_catalog.pg_depend d
       JOIN pg_catalog.pg_class s ON s.oid = d.objid AND s.relnamespace = t.relnamespace
       JOIN pg_catalog.pg_sequence p ON p.seqrelid = s.oid
       JOIN pg_catalog.pg_attribute a ON a.attrelid = t.oid AND a.attnum = d.refobjsubid
       WHERE d.classid = 'pg_catalog.pg_class'::regclass AND d.refclassid = d.classid
         AND d.refobjid = t.oid AND d.deptype = 'i') AS sequences
    FROM pg_catalog.pg_class t
    JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public' AND t.relkind = 'r' AND t.relpersistence = 'p'
      AND t.relname IN ('attendees', 'conferences', 'registrations', 'rooms', 'sessions', 'speakers')
  `;
  const actual = new Map(catalog.map((table) => [table.name, table]));
  for (const name of Object.keys(columns) as Table[]) {
    const table = actual.get(name);
    if (!table) return `missing required table public.${name}`;
    if (!isDeepStrictEqual(table.columns, columns[name])) return `incompatible columns in public.${name}`;
    const constraints = { [`PK_${name}`]: key('p', ['Id']), ...relationships[name] };
    if (!isDeepStrictEqual(table.constraints, constraints)) return `incompatible constraints in public.${name}`;
    const sequences = { [`${name}_Id_seq`]: ['Id', 'integer', 1, 1, 1, 2147483647, 1, false] };
    if (!isDeepStrictEqual(table.sequences, sequences)) return `incompatible identity sequence in public.${name}`;
  }
}
