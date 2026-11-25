import { Prisma, type PrismaClient } from '../generated/prisma/client.js';
import { PrismaService } from './prisma.service.js';
import { timestampParameter } from './timestamp-projections.js';

const speakers = [
  {
    firstName: 'Alice', lastName: 'Novak',
    bio: 'Principal Engineer at CloudScale. 15 years in distributed systems.',
    email: 'alice.novak@example.com',
  },
  {
    firstName: 'Ben', lastName: 'Okafor',
    bio: "Author of 'Pragmatic .NET'. Microsoft MVP.",
    email: 'ben.okafor@example.com',
  },
  {
    firstName: 'Chloe', lastName: 'Tanaka',
    bio: 'Staff SRE at Observio. Reliability evangelist.',
    email: 'chloe.tanaka@example.com',
  },
];

const rooms = [
  { name: 'Hall A', capacity: 300, location: 'Ground Floor' },
  { name: 'Room 101', capacity: 80, location: 'First Floor' },
  { name: 'Room 202', capacity: 50, location: 'Second Floor' },
  { name: 'Workshop', capacity: 30, location: 'Basement' },
];

const conferences = [
  {
    title: '.NET Summit 2024',
    description: 'The premier .NET conference for enterprise developers. Three tracks covering ASP.NET Core, EF Core, and cloud-native patterns.',
    location: 'Prague, Czech Republic', venue: 'Prague Convention Centre',
    startDate: '2024-10-14', endDate: '2024-10-16', status: 'COMPLETED',
    maxAttendees: 600, organizerName: 'DotNet Crew', website: 'https://dotnetsummit.example.com',
  },
  {
    title: 'CloudOps Days',
    description: 'Kubernetes, observability, platform engineering, and SRE practices for modern infrastructure teams.',
    location: 'Amsterdam, Netherlands', venue: 'Beurs van Berlage',
    startDate: '2025-03-05', endDate: '2025-03-06', status: 'UPCOMING',
    maxAttendees: 400, organizerName: 'Infra Guild', website: null,
  },
  {
    title: 'Data & AI Forum',
    description: 'Machine learning, vector databases, and LLM integrations for the working software engineer.',
    location: 'Warsaw, Poland', venue: 'Warsaw Expo Centre',
    startDate: '2025-06-18', endDate: '2025-06-19', status: 'UPCOMING',
    maxAttendees: 250, organizerName: 'DataFlow Community', website: null,
  },
];

const sessions = [
  {
    title: 'EF Core Performance Deep Dive',
    description: 'Query profiling, batching strategies, and caching patterns for production EF Core applications.',
    startTime: '2024-10-14T10:00:00', endTime: '2024-10-14T11:00:00',
    capacity: 300, conferenceIndex: 0, speakerIndex: 0, roomIndex: 0,
  },
  {
    title: 'ASP.NET Core Minimal APIs in Practice',
    description: 'When to use minimal APIs over controllers, and how to structure them for production applications.',
    startTime: '2024-10-14T11:30:00', endTime: '2024-10-14T12:30:00',
    capacity: 80, conferenceIndex: 0, speakerIndex: 1, roomIndex: 1,
  },
  {
    title: 'Async .NET in Practice',
    description: 'Writing correct and efficient asynchronous code in .NET: patterns, pitfalls, and real-world examples.',
    startTime: '2024-10-15T09:00:00', endTime: '2024-10-15T10:00:00',
    capacity: 50, conferenceIndex: 0, speakerIndex: 1, roomIndex: 2,
  },
  {
    title: 'Kubernetes for .NET Developers',
    description: "Manifests, health checks, graceful shutdown, and resource limits — from a developer's perspective.",
    startTime: '2025-03-05T10:00:00', endTime: '2025-03-05T11:00:00',
    capacity: 200, conferenceIndex: 1, speakerIndex: 2, roomIndex: 0,
  },
  {
    title: 'OpenTelemetry End-to-End',
    description: 'Traces, metrics, logs. Instrumenting a real microservices application from zero to Grafana dashboard.',
    startTime: '2025-03-05T14:00:00', endTime: '2025-03-05T15:00:00',
    capacity: 80, conferenceIndex: 1, speakerIndex: 2, roomIndex: 1,
  },
  {
    title: 'Building RAG Systems with .NET',
    description: 'Vector embeddings, semantic search, and retrieval-augmented generation using Microsoft.Extensions.AI.',
    startTime: '2025-06-18T10:00:00', endTime: '2025-06-18T11:30:00',
    capacity: 120, conferenceIndex: 2, speakerIndex: 0, roomIndex: 0,
  },
  {
    title: 'EF Core + pgvector: Vector Search in Postgres',
    description: 'Storing and querying vector embeddings inside PostgreSQL using the pgvector extension and EF Core.',
    startTime: '2025-06-18T14:00:00', endTime: '2025-06-18T15:00:00',
    capacity: 50, conferenceIndex: 2, speakerIndex: 1, roomIndex: 2,
  },
];

export async function seedDemo(prisma: PrismaClient): Promise<'seeded' | 'skipped'> {
  // A failure between insert groups must roll back the entire demo dataset.
  // Otherwise a retry would see the partial rows and skip, leaving an incomplete demo.
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`
      LOCK TABLE public.attendees, public.conferences, public.registrations,
                 public.rooms, public.sessions, public.speakers
      IN SHARE ROW EXCLUSIVE MODE
    `;
    const [{ occupied }] = await tx.$queryRaw<Array<{ occupied: boolean }>>`
      SELECT EXISTS (SELECT 1 FROM public.attendees)
          OR EXISTS (SELECT 1 FROM public.conferences)
          OR EXISTS (SELECT 1 FROM public.registrations)
          OR EXISTS (SELECT 1 FROM public.rooms)
          OR EXISTS (SELECT 1 FROM public.sessions)
          OR EXISTS (SELECT 1 FROM public.speakers) AS occupied
    `;
    if (occupied) return 'skipped';

    const speakerIds: number[] = [];
    for (const data of speakers) {
      const { id } = await tx.speaker.create({ data, select: { id: true } });
      speakerIds.push(id);
    }

    const roomIds: number[] = [];
    for (const data of rooms) {
      const { id } = await tx.room.create({ data, select: { id: true } });
      roomIds.push(id);
    }

    const conferenceIds: number[] = [];
    for (const conference of conferences) {
      const [{ Id }] = await tx.$queryRaw<Array<{ Id: number }>>`
        INSERT INTO public.conferences (
          "Title", "Description", "Location", "Venue", "StartDate", "EndDate",
          "Status", "MaxAttendees", "OrganizerName", "Website"
        ) VALUES (
          ${conference.title}, ${conference.description}, ${conference.location}, ${conference.venue},
          ${timestampParameter(conference.startDate)}, ${timestampParameter(conference.endDate)},
          ${conference.status}, ${conference.maxAttendees}, ${conference.organizerName}, ${conference.website}
        ) RETURNING "Id"
      `;
      conferenceIds.push(Id);
    }

    for (const session of sessions) {
      await tx.$executeRaw`
        INSERT INTO public.sessions (
          "Title", "Description", "StartTime", "EndTime", "Capacity", "ConferenceId", "SpeakerId", "RoomId"
        ) VALUES (
          ${session.title}, ${session.description},
          ${timestampParameter(session.startTime)}, ${timestampParameter(session.endTime)},
          ${session.capacity}, ${conferenceIds[session.conferenceIndex]},
          ${speakerIds[session.speakerIndex]}, ${roomIds[session.roomIndex]}
        )
      `;
    }
    return 'seeded';
  }, {
    // Recheck using a fresh snapshot after a preceding seed releases the lock.
    isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
    timeout: 30_000,
  });
}

async function runDemoSeed(): Promise<void> {
  const prisma = new PrismaService();
  try {
    const result = await seedDemo(prisma.client);
    console.log(result === 'seeded'
      ? 'Demo seed complete.'
      : 'Demo seed skipped: at least one application table already contains data.');
  } finally {
    await prisma.onApplicationShutdown();
  }
}

if (import.meta.main) {
  try {
    await runDemoSeed();
  } catch (error) {
    const code = error instanceof Prisma.PrismaClientKnownRequestError ? ` (${error.code})` : '';
    console.error(`Demo seed failed${code}. Check DATABASE_URL and that the database migration has been applied.`);
    process.exitCode = 1;
  }
}
