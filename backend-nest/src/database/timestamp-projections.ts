import { normalizeTimestamp } from '../common/timestamps.js';
import { Prisma } from '../generated/prisma/client.js';

// Use these fixed table aliases in SELECT and in INSERT/UPDATE targets with RETURNING.
export const conferenceTimestampProjection = Prisma.sql`
  c."StartDate"::text AS "startDate", c."EndDate"::text AS "endDate"`;
export const sessionTimestampProjection = Prisma.sql`
  s."StartTime"::text AS "startTime", s."EndTime"::text AS "endTime"`;
export const registrationTimestampProjection = Prisma.sql`
  r."RegisteredAt"::text AS "registeredAt"`;
export const registrationTimestampNow = Prisma.sql`CURRENT_TIMESTAMP AT TIME ZONE 'UTC'`;

export function timestampParameter(input: unknown): Prisma.Sql {
  return Prisma.sql`${normalizeTimestamp(input)}::text::timestamp(6)`;
}
