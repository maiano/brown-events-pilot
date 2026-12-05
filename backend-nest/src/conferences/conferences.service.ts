import { Injectable } from '@nestjs/common';
import { notFound, renderCreated, renderWritten } from '../common/write-response.js';
import { PrismaService } from '../database/prisma.service.js';
import { conferenceTimestampProjection, timestampParameter } from '../database/timestamp-projections.js';
import { GraphLoader } from '../graph/graph-loader.js';
import type { Payloads } from '../graph/graph-projection.js';
import { renderGraphResponse } from '../graph/graph-response.js';
import type { CreateConferenceDto, ReplaceConferenceDto } from './conference.dto.js';

@Injectable()
export class ConferencesService {
  constructor(private readonly graphLoader: GraphLoader, private readonly prisma: PrismaService) {}

  async getAll(): Promise<string> {
    return renderGraphResponse(await this.graphLoader.loadConferences(), 'array');
  }

  async getById(id: number): Promise<string> {
    return renderGraphResponse(await this.graphLoader.loadConference(id), 'detail');
  }

  async getSessions(id: number): Promise<string> {
    return renderGraphResponse(await this.graphLoader.loadConferenceSessions(id), 'sessions-envelope');
  }

  async create(input: CreateConferenceDto): Promise<string> {
    const [payload] = await this.prisma.client.$queryRaw<Payloads['conference'][]>`
      INSERT INTO public.conferences AS c
        ("Title", "Description", "Location", "Venue", "StartDate", "EndDate",
         "Status", "MaxAttendees", "OrganizerName", "Website")
      VALUES (${input.title}, ${input.description ?? null}, ${input.location ?? null}, ${input.venue ?? null},
              ${timestampParameter(input.startDate)}, ${timestampParameter(input.endDate)},
              ${input.status ?? 'UPCOMING'}, ${input.maxAttendees ?? null},
              ${input.organizerName ?? null}, ${input.website ?? null})
      RETURNING c."Id" AS id, c."Title" AS title, c."Description" AS description, c."Location" AS location,
                c."Venue" AS venue, ${conferenceTimestampProjection}, c."Status" AS status,
                c."MaxAttendees" AS "maxAttendees", c."OrganizerName" AS "organizerName", c."Website" AS website
    `;
    return renderCreated({ kind: 'conference', id: payload.id, payload });
  }

  replace(id: number, input: ReplaceConferenceDto): Promise<string> {
    // The replacement and its response graph share a transaction so a projection failure rolls back the write.
    return this.prisma.client.$transaction(async (transaction) => {
      const updated = await transaction.$executeRaw`
        UPDATE public.conferences
        SET "Title" = ${input.title}, "Description" = ${input.description ?? null},
            "Location" = ${input.location ?? null}, "Venue" = ${input.venue ?? null},
            "StartDate" = ${timestampParameter(input.startDate)}, "EndDate" = ${timestampParameter(input.endDate)},
            "Status" = ${input.status.toUpperCase()}, "MaxAttendees" = ${input.maxAttendees ?? null},
            "OrganizerName" = ${input.organizerName ?? null}, "Website" = ${input.website ?? null}
        WHERE "Id" = ${id}
      `;
      if (updated === 0) throw notFound();
      return renderWritten(await this.graphLoader.loadWritten(transaction, 'conference', id));
    });
  }
}
