import type { OpenAPIObject } from '@nestjs/swagger';

type Schemas = NonNullable<NonNullable<OpenAPIObject['components']>['schemas']>;
export type Schema = Schemas[string];

export const positiveInt = { type: 'integer', format: 'int32', minimum: 1, maximum: 2_147_483_647 } as const;
export const text = {
  type: 'string',
  pattern: '^[^\\u0000\\uD800-\\uDFFF]*(?![\\s\\S])',
  description: 'Valid Unicode text without NUL or unpaired surrogates.',
} as const;
export const nonblank = { ...text, pattern: '(?=^[^\\u0000\\uD800-\\uDFFF]*(?![\\s\\S]))\\S',
  description: 'Nonblank Unicode text without NUL or unpaired surrogates.' };
export const email = {
  ...text, format: 'email', description: 'Valid email as submitted, without surrounding whitespace, NUL or unpaired surrogates.',
};
const year = '(?!0000)\\d{4}';
const date = `${year}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\\d|3[01])`;
const time = '(?:[01]\\d|2[0-3]):[0-5]\\d';
const seconds = '[0-5]\\d';
const offset = '(?:Z|[+-](?:(?:0\\d|1[0-3]):[0-5]\\d|14:00))';
const end = '(?![\\s\\S])';

export const inputTimestamp = {
  type: 'string',
  pattern: `^${date}(?:T${time}(?::${seconds}(?:\\.\\d{1,7})?)?${offset}?)?${end}`,
  description: 'Finite ISO calendar date or date-time, years 0001–9999. Date-only means midnight. Seconds may be omitted. ' +
    'Offset-less calendar fields are preserved. Z or a numeric offset (up to ±14:00) converts to UTC before storage. ' +
    'Calendar values and the resulting UTC year are checked. Fractions require seconds and allow one to seven digits. ' +
    'The seventh digit is truncated to stored microsecond precision.',
  example: '2026-12-10T11:00:00.1234567+02:00',
} as const;

const divisibleByFour = '(?:0[48]|[2468][048]|[13579][26])';
// Century years are leap years only when the century itself is divisible by four.
const leapYear = `(?:\\d{2}${divisibleByFour}|${divisibleByFour}00)`;
const calendarDate = `(?:${year}-(?:(?:0[13578]|1[02])-(?:0[1-9]|[12]\\d|3[01])|` +
  `(?:0[469]|11)-(?:0[1-9]|[12]\\d|30)|02-(?:0[1-9]|1\\d|2[0-8]))|${leapYear}-02-29)`;
const timestamp: Schema = {
  type: 'string',
  pattern: `^${calendarDate}T${time}:${seconds}(?:\\.\\d{0,5}[1-9])?${end}`,
  description: 'Persisted finite Gregorian timestamp as YYYY-MM-DDTHH:mm:ss[.fraction], without an offset or Z. ' +
    'Preserves all stored microsecond precision. Trailing fractional zeroes are trimmed.',
  example: '2026-12-10T09:00:00.123456',
};

const integer = { type: 'integer', format: 'int32', minimum: -2_147_483_648, maximum: 2_147_483_647 } as const;
const string = { type: 'string' } as const;
const nullValue = { type: 'null' } as const;
export const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
export const nullable = (schema: Schema) => ({ anyOf: [schema, nullValue] });
const array = (items: Schema): Schema => ({ type: 'array', items });
const object = (properties: Record<string, Schema>): Schema => ({
  type: 'object', properties, required: Object.keys(properties), additionalProperties: false,
});
const singular = (name: string): Schema => ({
  ...nullable(ref(name)), description: 'Null if absent or if the entity already occurs on this serialization path.',
});
const navigation = (name: string): Schema => ({
  type: 'array', items: nullable(ref(name)),
  description: 'Empty when there are no related rows. Null items mark active-path cycles. Entities may recur on separate branches.',
});
const emptyArray = { type: 'array', maxItems: 0 } as const;
const currentRegistrationCycle = { type: 'array', contains: nullValue, maxContains: 1 };
const refine = (name: string, properties: Record<string, Schema>): Schema => ({
  allOf: [ref(name), { type: 'object', properties }],
});

function committedSessionLink(navigation: 'speaker' | 'room', entity: 'Speaker' | 'Room'): Schema {
  const foreignKey = `${navigation}Id`;
  // The base Session schema already requires both fields.
  return {
    type: 'object',
    anyOf: [
      { type: 'object', properties: { [foreignKey]: nullValue, [navigation]: nullValue } },
      { type: 'object', properties: { [foreignKey]: integer, [navigation]: ref(entity) } },
    ],
  };
}

export const errors = {
  400: { statusCode: 400, code: 'VALIDATION_ERROR', message: 'Request validation failed' },
  404: { statusCode: 404, code: 'NOT_FOUND', message: 'Resource not found' },
  409: { statusCode: 409, code: 'DUPLICATE_REGISTRATION', message: 'Attendee is already registered for this conference' },
  415: { statusCode: 415, code: 'UNSUPPORTED_MEDIA_TYPE', message: 'Content-Type must be application/json' },
  500: { statusCode: 500, code: 'INTERNAL_SERVER_ERROR', message: 'An unexpected error occurred' },
} as const;

export const errorNames = {
  400: 'ValidationError', 404: 'NotFound', 409: 'DuplicateRegistration', 415: 'UnsupportedMediaType', 500: 'InternalServerError',
} as const;

function errorSchema({ statusCode, code, message }: (typeof errors)[keyof typeof errors], fields?: Record<string, Schema>) {
  return object({
    statusCode: { type: 'integer', const: statusCode },
    code: { ...string, const: code },
    message: { ...string, const: message },
    ...fields,
  });
}

export const responseSchemas: Schemas = {
  Conference: object({
    id: integer, title: string, description: nullable(string), location: nullable(string), venue: nullable(string),
    startDate: timestamp, endDate: timestamp, status: string, maxAttendees: nullable(integer),
    organizerName: nullable(string), website: nullable(string), sessions: navigation('Session'),
    registrations: navigation('Registration'),
  }),
  Session: object({
    id: integer, title: string, description: nullable(string), startTime: timestamp, endTime: timestamp,
    capacity: integer, conferenceId: integer, speakerId: nullable(integer), roomId: nullable(integer),
    conference: singular('Conference'), speaker: singular('Speaker'), room: singular('Room'),
  }),
  Speaker: object({ id: integer, firstName: string, lastName: string, bio: nullable(string), email: nullable(string),
    sessions: navigation('Session') }),
  Room: object({ id: integer, name: string, capacity: integer, location: nullable(string), sessions: navigation('Session') }),
  Attendee: object({ id: integer, firstName: string, lastName: string, email: string, registrations: navigation('Registration') }),
  Registration: object({
    id: integer, registeredAt: timestamp, status: string, conferenceId: integer, attendeeId: integer,
    conference: singular('Conference'), attendee: singular('Attendee'),
  }),
  ConferenceList: array(ref('Conference')),
  SpeakerList: array(ref('Speaker')),
  RegistrationList: array(ref('RegistrationDetail')),
  RegistrationDetail: refine('Registration', { conference: ref('Conference'), attendee: ref('Attendee') }),
  SessionDetail: {
    description: 'Committed root session. Speaker and room are null exactly when their foreign keys are null.',
    allOf: [
      refine('Session', { conference: ref('Conference') }),
      committedSessionLink('speaker', 'Speaker'),
      committedSessionLink('room', 'Room'),
    ],
  },
  SessionListEnvelope: object({ data: array(ref('SessionDetail')) }),
  CreatedConference: refine('Conference', { sessions: emptyArray, registrations: emptyArray }),
  CreatedSpeaker: refine('Speaker', { sessions: emptyArray }),
  CreatedSession: refine('Session', { conference: nullValue, speaker: nullValue, room: nullValue }),
  CreatedSessionEnvelope: object({ data: ref('CreatedSession') }),
  CreatedRegistration: refine('Registration', {
    conference: nullValue, attendee: refine('Attendee', { registrations: currentRegistrationCycle }),
    status: { const: 'CONFIRMED' },
  }),
  [errorNames[400]]: errorSchema(errors[400], {
    errors: { type: 'array', minItems: 1, items: object({ field: string, message: string }) },
  }),
  [errorNames[404]]: errorSchema(errors[404]),
  [errorNames[409]]: errorSchema(errors[409]),
  [errorNames[415]]: errorSchema(errors[415]),
  [errorNames[500]]: errorSchema(errors[500]),
};
