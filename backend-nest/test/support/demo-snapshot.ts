import type { Client } from 'pg';

type Row = { Id: number; [column: string]: unknown };
export type Snapshot = {
  attendees: Row[];
  conferences: Row[];
  registrations: Row[];
  rooms: Row[];
  sessions: (Row & { ConferenceId: number; SpeakerId: number; RoomId: number })[];
  speakers: Row[];
};

export const demoSnapshotSql = `
    SELECT
      ARRAY(SELECT to_jsonb(a) FROM public.attendees a ORDER BY a."Id") AS attendees,
      ARRAY(SELECT to_jsonb(c) || jsonb_build_object(
        'StartDate', c."StartDate"::text, 'EndDate', c."EndDate"::text
      ) FROM public.conferences c ORDER BY c."Id") AS conferences,
      ARRAY(SELECT to_jsonb(r) || jsonb_build_object('RegisteredAt', r."RegisteredAt"::text)
        FROM public.registrations r ORDER BY r."Id") AS registrations,
      ARRAY(SELECT to_jsonb(r) FROM public.rooms r ORDER BY r."Id") AS rooms,
      ARRAY(SELECT to_jsonb(s) || jsonb_build_object(
        'StartTime', s."StartTime"::text, 'EndTime', s."EndTime"::text
      ) FROM public.sessions s ORDER BY s."Id") AS sessions,
      ARRAY(SELECT to_jsonb(s) FROM public.speakers s ORDER BY s."Id") AS speakers
`;

export async function readDatabase(sql: Client): Promise<Snapshot> {
  const { rows: [snapshot] } = await sql.query<Snapshot>(demoSnapshotSql);
  return snapshot;
}
