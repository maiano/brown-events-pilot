import { applyDecorators, type INestApplication, type Type } from '@nestjs/common';
import { ApiBody, ApiOperation, ApiParam, ApiResponse, DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { CreateConferenceDto, ReplaceConferenceDto } from '../conferences/conference.dto.js';
import { RegistrationDto } from '../registrations/registration.dto.js';
import { SessionDto } from '../sessions/session.dto.js';
import { SpeakerDto } from '../speakers/speaker.dto.js';
import { errorNames, errors, positiveInt, ref, responseSchemas } from './response-schemas.js';

export const swaggerPath = '/swagger';
export const swaggerJsonPath = '/swagger/v1/swagger.json';

export function setupSwagger(app: INestApplication) {
  const config = new DocumentBuilder()
    .setTitle('BrownEvents API')
    .setVersion('1')
    .setOpenAPIVersion('3.1.0')
    .setDescription('Conference, session, speaker and conference registration operations.')
    .build();
  const document = SwaggerModule.createDocument(app, config);
  // Swagger scans Nest routes, including the infrastructure health controller.
  delete document.paths['/health'];
  const schemas = { ...document.components?.schemas, ...responseSchemas };
  // Swagger 12.1.2 does not expose additionalProperties in ApiSchemaOptions.
  for (const { name } of [CreateConferenceDto, ReplaceConferenceDto, RegistrationDto, SessionDto, SpeakerDto]) {
    const schema = schemas[name];
    if (!schema || '$ref' in schema) throw new Error(`Expected a generated write DTO schema for ${name}`);
    schema.additionalProperties = false;
  }
  document.components = {
    ...document.components, schemas,
  };
  SwaggerModule.setup(swaggerPath, app, document, {
    jsonDocumentUrl: swaggerJsonPath, swaggerUrl: swaggerJsonPath, raw: ['json'],
  });
}

// Values and relationships from the M3 cold write fixtures and M5 readback.
// Examples use M2 persisted timestamp strings and include explicit cycle placeholders.
const conferenceInput = { title: 'Conference A', startDate: '2026-12-10', endDate: '2026-12-11' };
const sessionInput = { title: 'Session A', startTime: '2026-12-10T10:00', endTime: '2026-12-10T11:00', capacity: 10 };
const speakerInput = { firstName: 'Previous', lastName: 'Speaker' };
const registrationInput = {
  firstName: 'Submitted', lastName: 'Name', email: 'shared@example.invalid',
  phone: '', company: '', dietaryRequirements: '', sessionId: 202,
};

const conference = {
  id: 101, title: 'Conference A', startDate: '2026-12-10T09:00:00.123456', endDate: '2026-12-10T18:00:00.654321',
  description: null, location: null, venue: null, status: 'UPCOMING', maxAttendees: null, organizerName: null, website: null,
};
const speaker = { id: 301, ...speakerInput, bio: null, email: null };
const room = { id: 401, name: 'Previous Room', capacity: 20, location: null };
const session = {
  ...sessionInput, id: 201, description: null, conferenceId: 101, speakerId: 301, roomId: 401,
  startTime: '2026-12-10T10:00:00.123456', endTime: '2026-12-10T11:00:00.654321',
};
const attendee = { id: 501, firstName: 'Original', lastName: 'Attendee', email: registrationInput.email };
const registration = {
  id: 601, registeredAt: '2026-11-10T15:00:00.123456', status: 'CONFIRMED', conferenceId: 101, attendeeId: 501,
};
const linkedSession = {
  ...session, conference: null, speaker: { ...speaker, sessions: [null] }, room: { ...room, sessions: [null] },
};
const unlinkedSession = {
  ...session, id: 203, title: 'Session Without Links', startTime: '2026-12-10T12:00:00', endTime: '2026-12-10T13:00:00',
  conference: null, speakerId: null, roomId: null, speaker: null, room: null,
};
const linkedRegistration = { ...registration, conference: null, attendee: { ...attendee, registrations: [null] } };
const conferenceGraph = {
  ...conference, sessions: [linkedSession, unlinkedSession], registrations: [linkedRegistration],
};
const sessionGraph = { ...linkedSession, conference: { ...conferenceGraph, sessions: [null, unlinkedSession] } };
const unlinkedSessionGraph = {
  ...unlinkedSession, conference: { ...conferenceGraph, sessions: [linkedSession, null] },
};
const registrationConference = { ...conferenceGraph, registrations: [null] };
const registrationGraph = { ...linkedRegistration, conference: registrationConference };
const createdRegistration = {
  ...registration, id: 1, registeredAt: '2026-12-01T12:00:00.123456', conferenceId: 102, conference: null,
  attendee: { ...attendee, registrations: [
    null, { ...registration, conference: registrationConference, attendee: null },
  ] },
};
const createdConference = {
  ...conference, id: 1, startDate: '2026-12-10T00:00:00', endDate: '2026-12-11T00:00:00', sessions: [], registrations: [],
};
const createdSession = {
  ...linkedSession, id: 1, startTime: '2026-12-10T10:00:00', endTime: '2026-12-10T11:00:00',
  speaker: null, room: null,
};
const replacedConferenceInput = {
  title: 'Updated Conference A', status: 'active',
  startDate: '2026-12-10T11:00:00.1234567+02:00', endDate: conference.endDate,
};
const replacedSessionInput = {
  ...sessionInput, title: 'Updated Session A', capacity: 19, startTime: session.startTime, endTime: session.endTime,
  speakerId: 302, roomId: 402,
};
const replacementSpeaker = { ...speaker, id: 302, firstName: 'Replacement' };
const replacementRoom = { ...room, id: 402, name: 'Replacement Room', capacity: 30 };
const otherSession = {
  ...session, id: 202, title: 'Session B', conferenceId: 102, speakerId: 302, roomId: 402,
  startTime: '2026-12-11T10:00:00.123456', endTime: '2026-12-11T11:00:00.654321',
};
const otherConference = {
  ...conference, id: 102, title: 'Conference B', startDate: '2026-12-11T09:00:00.123456',
  endDate: '2026-12-11T18:00:00.654321', sessions: [null],
  registrations: [{
    ...registration, id: 602, conferenceId: 102, attendeeId: 502, registeredAt: '2026-11-11T16:00:00.654321',
    conference: null, attendee: {
      ...attendee, id: 502, firstName: 'Other', email: 'other@example.invalid', registrations: [null],
    },
  }],
};
const otherSessionGraph = { ...otherSession, conference: otherConference };
const otherLinkedSession = {
  ...otherSession, conference: null,
  speaker: { ...replacementSpeaker, sessions: [null] }, room: { ...replacementRoom, sessions: [null] },
};

type Examples = Record<string, { summary: string; value: unknown }>;
type Operation = {
  summary: string;
  description: string;
  schema: keyof typeof responseSchemas;
  success: unknown;
  examples?: Examples;
  id?: number;
  missing?: boolean;
  conflict?: boolean;
  write?: { status: 200 | 201; type: Type<unknown>; input: Record<string, unknown>; invalid: [string, string] };
};

const sample = (summary: string, value: unknown) => ({ summary, value });

export function documentOperation({
  summary, description, schema, success, examples, id, missing, conflict, write,
}: Operation) {
  const status = write?.status ?? 200;
  const decorators = [
    ApiOperation({ summary, description }),
    ApiResponse({ status, description: summary, content: {
      'application/json': { schema: ref(schema), examples: { success: sample(summary, success), ...examples } },
    } }),
    errorResponse(500, 'Unexpected failure.'),
  ];
  if (id !== undefined) {
    decorators.push(ApiParam({
      name: 'id', required: true, schema: positiveInt, example: id,
      description: 'Positive signed 32-bit ID. The URL segment must contain decimal digits.',
    }));
  }
  if (write) {
    decorators.push(ApiBody({
      type: write.type, required: true, examples: { request: sample(summary, write.input) },
      description: 'Use the declared JSON types. Values are never implicitly coerced. Server-owned IDs, ownership ' +
        'overrides (including conferenceId), navigation objects and unrecognized keys produce field errors.',
    }), errorResponse(415, 'The write body requires application/json and a supported charset and encoding.'));
  }
  if (id !== undefined || write) {
    const validation = (field: string, message: string) => ({ ...errors[400], errors: [{ field, message }] });
    const badRequests: Examples = {};
    if (id !== undefined) {
      badRequests.invalidId = sample('Invalid path ID', validation('id', 'id must be a positive signed 32-bit integer'));
    }
    if (write) {
      badRequests.malformedJson = sample('Malformed JSON', validation('body', 'body contains malformed JSON'));
      badRequests.validation = sample('Invalid field', validation(...write.invalid));
    }
    decorators.push(errorResponse(400, 'Invalid path, body or field value, as applicable.', badRequests));
  }
  if (missing) decorators.push(errorResponse(404, 'The requested resource or write parent does not exist.'));
  if (conflict) decorators.push(errorResponse(409, 'The attendee is already registered for this conference.'));
  return applyDecorators(...decorators);
}

function errorResponse(status: keyof typeof errors, description: string, examples?: Examples) {
  return ApiResponse({ status, description, content: {
    'application/json': {
      schema: ref(errorNames[status]), examples: examples ?? { error: sample(description, errors[status]) },
    },
  } });
}

export const examples = {
  conferenceInput, sessionInput, speakerInput, registrationInput, replacedConferenceInput, replacedSessionInput,
  conferenceGraph, conferenceList: [conferenceGraph, { ...otherConference, sessions: [otherLinkedSession] }], sessionGraph, unlinkedSessionGraph, registrationGraph, createdRegistration,
  createdConference, createdSession,
  newAttendeeRegistration: {
    id: 3, registeredAt: '2026-11-23T23:22:49.041146', status: 'CONFIRMED', conferenceId: 4, attendeeId: 2,
    conference: null, attendee: {
      id: 2, firstName: 'Fixture', lastName: 'Attendee', email: 'repeat@example.invalid', registrations: [null],
    },
  },
  speakerList: [
    { ...speaker, sessions: [{ ...sessionGraph, speaker: null }] },
    { ...replacementSpeaker, sessions: [{ ...otherLinkedSession, conference: otherConference, speaker: null }] },
  ],
  createdSpeaker: { ...speaker, id: 1, sessions: [] },
  replacedConference: { ...conferenceGraph, title: replacedConferenceInput.title, status: 'ACTIVE' },
  replacedSession: {
    ...sessionGraph, ...replacedSessionInput,
    speaker: { ...replacementSpeaker, sessions: [
      null, { ...otherSessionGraph, speaker: null, room: { ...replacementRoom, sessions: [null, null] } },
    ] },
    room: { ...replacementRoom, sessions: [
      null, { ...otherSessionGraph, room: null, speaker: { ...replacementSpeaker, sessions: [null, null] } },
    ] },
  },
  clearedSession: {
    ...sessionGraph, title: 'Cleared Session A', capacity: replacedSessionInput.capacity,
    speakerId: null, roomId: null, speaker: null, room: null,
  },
};
