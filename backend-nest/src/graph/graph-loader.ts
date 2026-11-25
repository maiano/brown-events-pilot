import { Injectable } from '@nestjs/common';
import {
  conferenceTimestampProjection, registrationTimestampProjection, sessionTimestampProjection,
} from '../database/timestamp-projections.js';
import { PrismaService } from '../database/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
import type { GraphRow } from './graph-projection.js';

@Injectable()
export class GraphLoader {
  constructor(private readonly prisma: PrismaService) {}

  loadConferenceSessions(conferenceId: number) {
    return this.prisma.client.$transaction(async (transaction) => {
      const roots = await transaction.$queryRaw<Array<{ id: number }>>`
        SELECT "Id" AS id FROM public.sessions WHERE "ConferenceId" = ${conferenceId}
        ORDER BY "Id"
      `;
      const rootIds = roots.map(({ id }) => id);
      const rows = rootIds.length === 0 ? [] : await transaction.$queryRaw<GraphRow[]>`
        WITH RECURSIVE links (left_kind, left_id, right_kind, right_id) AS (
          SELECT 'session', s."Id", fk.kind, fk.id
          FROM public.sessions s
          CROSS JOIN LATERAL (VALUES
            ('conference', s."ConferenceId"), ('speaker', s."SpeakerId"), ('room', s."RoomId")
          ) AS fk(kind, id)
          WHERE fk.id IS NOT NULL
          UNION ALL
          SELECT 'registration', r."Id", fk.kind, fk.id
          FROM public.registrations r
          CROSS JOIN LATERAL (VALUES
            ('conference', r."ConferenceId"), ('attendee', r."AttendeeId")
          ) AS fk(kind, id)
        ), edges (source_kind, source_id, target_kind, target_id) AS (
          SELECT edge.*
          FROM links
          CROSS JOIN LATERAL (VALUES
            (left_kind, left_id, right_kind, right_id),
            (right_kind, right_id, left_kind, left_id)
          ) AS edge(source_kind, source_id, target_kind, target_id)
        ), reachable (kind, id) AS (
          SELECT 'session'::text, value::integer
          FROM jsonb_array_elements_text(${JSON.stringify(rootIds)}::jsonb)
          UNION
          SELECT e.target_kind, e.target_id
          FROM reachable n
          JOIN edges e ON e.source_kind = n.kind AND e.source_id = n.id
        )
        SELECT n.kind, n.id, to_jsonb(payload) AS payload
        FROM reachable n JOIN public.conferences c ON n.id = c."Id"
        CROSS JOIN LATERAL (
          SELECT c."Id" AS id, c."Title" AS title, c."Description" AS description,
                 c."Location" AS location, c."Venue" AS venue, ${conferenceTimestampProjection},
                 c."Status" AS status, c."MaxAttendees" AS "maxAttendees",
                 c."OrganizerName" AS "organizerName", c."Website" AS website
        ) payload WHERE n.kind = 'conference'
        UNION ALL
        SELECT n.kind, n.id, to_jsonb(payload)
        FROM reachable n JOIN public.sessions s ON n.id = s."Id"
        CROSS JOIN LATERAL (
          SELECT s."Id" AS id, s."Title" AS title, s."Description" AS description,
                 ${sessionTimestampProjection}, s."Capacity" AS capacity,
                 s."ConferenceId" AS "conferenceId", s."SpeakerId" AS "speakerId", s."RoomId" AS "roomId"
        ) payload WHERE n.kind = 'session'
        UNION ALL
        SELECT n.kind, n.id, to_jsonb(payload)
        FROM reachable n JOIN public.speakers s ON n.id = s."Id"
        CROSS JOIN LATERAL (
          SELECT s."Id" AS id, s."FirstName" AS "firstName", s."LastName" AS "lastName",
                 s."Bio" AS bio, s."Email" AS email
        ) payload WHERE n.kind = 'speaker'
        UNION ALL
        SELECT n.kind, n.id, to_jsonb(payload)
        FROM reachable n JOIN public.rooms r ON n.id = r."Id"
        CROSS JOIN LATERAL (
          SELECT r."Id" AS id, r."Name" AS name, r."Capacity" AS capacity, r."Location" AS location
        ) payload WHERE n.kind = 'room'
        UNION ALL
        SELECT n.kind, n.id, to_jsonb(payload)
        FROM reachable n JOIN public.attendees a ON n.id = a."Id"
        CROSS JOIN LATERAL (
          SELECT a."Id" AS id, a."FirstName" AS "firstName", a."LastName" AS "lastName", a."Email" AS email
        ) payload WHERE n.kind = 'attendee'
        UNION ALL
        SELECT n.kind, n.id, to_jsonb(payload)
        FROM reachable n JOIN public.registrations r ON n.id = r."Id"
        CROSS JOIN LATERAL (
          SELECT r."Id" AS id, ${registrationTimestampProjection}, r."Status" AS status,
                 r."ConferenceId" AS "conferenceId", r."AttendeeId" AS "attendeeId"
        ) payload WHERE n.kind = 'registration'
      `;
      return { rootIds, rows };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
}
