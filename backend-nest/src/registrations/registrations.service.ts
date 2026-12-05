import { Injectable } from '@nestjs/common';
import { duplicateRegistration, notFound, renderWritten } from '../common/write-response.js';
import { PrismaService } from '../database/prisma.service.js';
import { registrationTimestampNow } from '../database/timestamp-projections.js';
import { Prisma } from '../generated/prisma/client.js';
import { GraphLoader } from '../graph/graph-loader.js';
import type { Payloads } from '../graph/graph-projection.js';
import { renderGraphResponse } from '../graph/graph-response.js';
import type { RegistrationDto } from './registration.dto.js';

@Injectable()
export class RegistrationsService {
  constructor(private readonly graphLoader: GraphLoader, private readonly prisma: PrismaService) {}

  async getForConference(id: number): Promise<string> {
    return renderGraphResponse(await this.graphLoader.loadConferenceRegistrations(id), 'array');
  }

  register(conferenceId: number, input: RegistrationDto): Promise<string> {
    // Splitting attendee resolution and registration could leave a new attendee without its intended registration.
    return this.prisma.client.$transaction(async (transaction) => {
      const parent = await transaction.conference.findUnique({ where: { id: conferenceId }, select: { id: true } });
      if (!parent) throw notFound();

      const [inserted] = await transaction.$queryRaw<Payloads['attendee'][]>`
        INSERT INTO public.attendees ("FirstName", "LastName", "Email")
        VALUES (${input.firstName}, ${input.lastName}, ${input.email})
        ON CONFLICT ("Email") DO NOTHING
        RETURNING "Id" AS id, "FirstName" AS "firstName", "LastName" AS "lastName", "Email" AS email
      `;
      // READ COMMITTED gives this separate statement a snapshot that can see the winning insert.
      const attendee = inserted ?? (await transaction.$queryRaw<Payloads['attendee'][]>`
        SELECT "Id" AS id, "FirstName" AS "firstName", "LastName" AS "lastName", "Email" AS email
        FROM public.attendees WHERE "Email" = ${input.email} FOR KEY SHARE
      `)[0];
      if (!attendee) throw new Error('Attendee disappeared during identity resolution');

      const [registration] = await transaction.$queryRaw<{ id: number }[]>`
        INSERT INTO public.registrations ("RegisteredAt", "Status", "ConferenceId", "AttendeeId")
        VALUES (${registrationTimestampNow}, 'CONFIRMED', ${conferenceId}, ${attendee.id})
        ON CONFLICT ("ConferenceId", "AttendeeId") DO NOTHING
        RETURNING "Id" AS id
      `;
      if (!registration) throw duplicateRegistration();
      return renderWritten(await this.graphLoader.loadWritten(transaction, 'registration', registration.id));
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }
}
