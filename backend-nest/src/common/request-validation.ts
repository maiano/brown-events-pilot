import {
  BadRequestException, UnsupportedMediaTypeException, ValidationPipe, type ArgumentMetadata, type ValidationError,
} from '@nestjs/common';
import { Allow, isEmail, ValidateBy, ValidateIf, type ValidationArguments } from 'class-validator';
import { isUtf8 } from 'node:buffer';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { MIMEType } from 'node:util';
import { normalizeTimestamp, TimestampInputError } from './timestamps.js';

type FieldError = { field: string; message: string };

export function validationError(errors: FieldError[]) {
  return new BadRequestException({
    statusCode: 400, code: 'VALIDATION_ERROR', message: 'Request validation failed', errors,
  });
}

export function fieldError(field: string, reason: string) {
  return validationError([{ field, message: `${field} ${reason}` }]);
}

export class WriteValidationPipe extends ValidationPipe {
  constructor() {
    super({
      transform: true,
      transformOptions: { enableImplicitConversion: false },
      whitelist: true,
      forbidNonWhitelisted: true,
      exceptionFactory: (errors: ValidationError[]) => validationError(errors.map(({ property, constraints }) => ({
        field: property,
        message: constraints?.whitelistValidation ? 'Field is not allowed' : Object.values(constraints ?? {})[0] ?? 'Invalid value',
      }))),
    });
  }

  override transform(value: unknown, metadata: ArgumentMetadata) {
    if (metadata.type !== 'body' || !metadata.metatype || !('fields' in metadata.metatype)) return Promise.resolve(value);
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      throw fieldError('body', 'must be a JSON object');
    }
    const allowed = metadata.metatype.fields as readonly string[];
    const unknown = Object.keys(value).filter((key) => !allowed.includes(key));
    if (unknown.length) {
      throw validationError(unknown.map((field) => ({ field, message: 'Field is not allowed' })));
    }
    return super.transform(value, metadata);
  }
}

type Presence = 'required' | 'nullable' | 'omittable';

function field(
  name: string, presence: Presence, check: (value: unknown) => string | undefined,
  range?: (args: ValidationArguments) => string | undefined,
): PropertyDecorator {
  const reason = (value: unknown, args: ValidationArguments) => value === undefined ? 'is required'
    : value === null ? 'must not be null' : check(value) ?? range?.(args);
  return (target, key) => {
    ValidateIf((_, value) => presence === 'required' ||
      (value !== undefined && (presence !== 'nullable' || value !== null)))(target, key);
    ValidateBy({
      name,
      validator: {
        validate: (value, args) => reason(value, args!) === undefined,
        defaultMessage: (args) => args ? `${args.property} ${reason(args.value, args)}` : 'Invalid value',
      },
    })(target, key);
  };
}

function blankReason(value: string) {
  return value.length === 0 ? 'must not be empty' : !value.trim() ? 'must not be blank' : undefined;
}

function storedTextReason(value: string) {
  // With the Unicode flag, a valid surrogate pair is a single code point outside the surrogate range.
  return /[\u0000\uD800-\uDFFF]/u.test(value) ? 'must be valid Unicode text without NUL characters' : undefined;
}

export const textField = (presence: Presence, nonblank = false) => field('textField', presence, (value) => {
  if (typeof value !== 'string') return 'must be a string';
  return storedTextReason(value) ?? (nonblank ? blankReason(value) : undefined);
});

export const intField = (presence: Presence) => field('intField', presence, (value) =>
  typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 2_147_483_647
    ? undefined : 'must be a positive signed 32-bit integer');

export const emailField = (presence: Presence) => field('emailField', presence, (value) => {
  if (typeof value !== 'string') return 'must be a string';
  return storedTextReason(value) ?? blankReason(value) ??
    (value === value.trim() && isEmail(value) ? undefined : 'must be a valid email address');
});

function normalized(value: unknown): string | undefined {
  try {
    return normalizeTimestamp(value);
  } catch (error) {
    if (error instanceof TimestampInputError) return undefined;
    throw error;
  }
}

export function timestampField(startField?: string) {
  return field('timestampField', 'required', (value) => normalized(value) ? undefined
    : 'must be a finite ISO date or date-time in the supported range', ({ object, value }) => {
    if (!startField) return;
    const start = normalized((object as Record<string, unknown>)[startField]);
    if (start && normalizeTimestamp(value) < start) return `must be at or after ${startField}`;
  });
}

export { Allow as ignoredField };

type Request = IncomingMessage & { readonly path: string; rawBody?: Buffer };
type Next = (error?: unknown) => void;

const writeRoutes: Record<string, RegExp> = {
  POST: /^\/api\/(?:conferences(?:\/[^/]+\/(?:sessions|register))?|speakers)\/?$/i,
  PUT: /^\/api\/(?:conferences|sessions)\/[^/]+\/?$/i,
};

// A parameter is a token name and either a token or quoted value. Express's MIME parser skips malformed parameters.
const jsonMediaType =
  /^application\/json[ \t]*(?:;[ \t]*(?:[!#$%&'*+.^_`|~\w-]+=(?:[!#$%&'*+.^_`|~\w-]+|"(?:[^"\\]|\\.)*")[ \t]*)?)*$/i;

export function isWriteRequest(request: Request): boolean {
  return Object.hasOwn(writeRoutes, request.method ?? '') && writeRoutes[request.method!]!.test(request.path);
}

function shouldValidateWriteBody(request: Request) {
  if (!isWriteRequest(request)) return false;
  // Let Express report an undecodable route parameter before checking the body.
  try {
    decodeURIComponent(request.path);
    return true;
  } catch {
    return false;
  }
}

export function validateWriteBodyHeaders(request: Request, _response: ServerResponse, next: Next) {
  if (!shouldValidateWriteBody(request)) return next();
  if (!jsonMediaType.test(request.headers['content-type'] ?? '')) {
    return next(new UnsupportedWriteMediaType());
  }
  if (!request.headers['transfer-encoding'] && Number(request.headers['content-length'] ?? 0) === 0) {
    return next(fieldError('body', 'must be a JSON object'));
  }
  next();
}

export function validateParsedWriteBody(request: Request, _response: ServerResponse, next: Next) {
  // Express parses an empty chunked body as {}. Its captured byte length distinguishes the two.
  const raw = request.rawBody;
  delete request.rawBody;
  if (!raw || !shouldValidateWriteBody(request)) return next();
  if (raw.length === 0) return next(fieldError('body', 'must be a JSON object'));
  const charset = new MIMEType(request.headers['content-type']!).params.get('charset')?.toLowerCase() ?? 'utf-8';
  if (charset === 'utf-8' && !isUtf8(raw)) return next(fieldError('body', 'must contain valid UTF-8'));
  next();
}

export class UnsupportedWriteMediaType extends UnsupportedMediaTypeException {
  constructor() {
    super({ statusCode: 415, code: 'UNSUPPORTED_MEDIA_TYPE', message: 'Content-Type must be application/json' });
  }
}

export function bodyParserFailure(error: unknown) {
  if (!(error instanceof Error) || !('type' in error)) return;
  switch (error.type) {
    case 'entity.parse.failed':
      return fieldError('body', 'contains malformed JSON');
    case 'entity.too.large':
      return fieldError('body', 'exceeds the supported size');
    case 'request.aborted':
    case 'request.size.invalid':
      return fieldError('body', 'is incomplete');
    case 'charset.unsupported':
    case 'encoding.unsupported':
      return new UnsupportedWriteMediaType();
  }
}
