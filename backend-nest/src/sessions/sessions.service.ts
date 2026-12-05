import { Injectable } from '@nestjs/common';
import { validationError } from '../common/request-validation.js';
import { notFound, renderCreated, renderWritten } from '../common/write-response.js';
import { PrismaService } from '../database/prisma.service.js';
import { sessionTimestampProjection, timestampParameter } from '../database/timestamp-projections.js';
import { Prisma } from '../generated/prisma/client.js';
import { GraphLoader } from '../graph/graph-loader.js';
import type { Payloads } from '../graph/graph-projection.js';
import { renderGraphResponse } from '../graph/graph-response.js';
import type { SessionDto } from './session.dto.js';

@Injectable()
export class SessionsService {
  constructor(private readonly graphLoader: GraphLoader, private readonly prisma: PrismaService) {}

  async getById(id: number): Promise<string> {
    return renderGraphResponse(await this.graphLoader.loadSession(id), 'detail');
  }

  create(conferenceId: number, input: SessionDto): Promise<string> {
    // The FK remains authoritative if a reference disappears after these checks.
    return this.prisma.client.$transaction(async (transaction) => {
      const parent = await transaction.conference.findUnique({ where: { id: conferenceId }, select: { id: true } });
      if (!parent) throw notFound();
      await this.checkReferences(transaction, input);
      const [payload] = await transaction.$queryRaw<Payloads['session'][]>`
        INSERT INTO public.sessions AS s
          ("Title", "Description", "StartTime", "EndTime", "Capacity", "ConferenceId", "SpeakerId", "RoomId")
        VALUES (${input.title}, ${input.description ?? null}, ${timestampParameter(input.startTime)},
                ${timestampParameter(input.endTime)}, ${input.capacity}, ${conferenceId},
                ${input.speakerId ?? null}, ${input.roomId ?? null})
        RETURNING s."Id" AS id, s."Title" AS title, s."Description" AS description, ${sessionTimestampProjection},
                  s."Capacity" AS capacity, s."ConferenceId" AS "conferenceId", s."SpeakerId" AS "speakerId",
                  s."RoomId" AS "roomId"
      `;
      return renderCreated({ kind: 'session', id: payload.id, payload });
    });
  }

  replace(id: number, input: SessionDto): Promise<string> {
    // Keep ownership, replacement and the response projection together through commit.
    return this.prisma.client.$transaction(async (transaction) => {
      const target = await transaction.$queryRaw<{ id: number }[]>`SELECT "Id" AS id FROM public.sessions WHERE "Id" = ${id} FOR UPDATE`;
      if (!target.length) throw notFound();
      await this.checkReferences(transaction, input);
      await transaction.$executeRaw`
        UPDATE public.sessions
        SET "Title" = ${input.title}, "Description" = ${input.description ?? null},
            "StartTime" = ${timestampParameter(input.startTime)}, "EndTime" = ${timestampParameter(input.endTime)},
            "Capacity" = ${input.capacity}, "SpeakerId" = ${input.speakerId ?? null}, "RoomId" = ${input.roomId ?? null}
        WHERE "Id" = ${id}
      `;
      return renderWritten(await this.graphLoader.loadWritten(transaction, 'session', id));
    });
  }

  private async checkReferences(transaction: Prisma.TransactionClient, input: SessionDto) {
    if (input.speakerId == null && input.roomId == null) return;
    const [references] = await transaction.$queryRaw<{ speaker: boolean; room: boolean }[]>`
      SELECT EXISTS (SELECT FROM public.speakers WHERE "Id" = ${input.speakerId ?? null}::integer) AS speaker,
             EXISTS (SELECT FROM public.rooms WHERE "Id" = ${input.roomId ?? null}::integer) AS room
    `;
    const errors = [];
    if (input.speakerId != null && !references.speaker) {
      errors.push({ field: 'speakerId', message: 'speakerId must reference an existing speaker' });
    }
    if (input.roomId != null && !references.room) {
      errors.push({ field: 'roomId', message: 'roomId must reference an existing room' });
    }
    if (errors.length) throw validationError(errors);
  }
}
