import { Catch, HttpException, Logger, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Prisma } from '../generated/prisma/client.js';
import { pathIdDecodeError } from './path-id-decode-error.js';
import { bodyParserFailure, fieldError, isWriteRequest, UnsupportedWriteMediaType } from './request-validation.js';
import { duplicateRegistration, notFound } from './write-response.js';

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' ? value as Record<string, unknown> : undefined;
}

function constraintFailure(error: unknown) {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return;
  const meta = record(error.meta);
  const cause = record(record(meta?.driverAdapterError)?.cause);
  const constraint = record(cause?.constraint);
  let identity = constraint?.index;
  let state = cause?.originalCode;
  if (error.code === 'P2002') {
    state = '23505';
    identity ??= meta?.target;
    if (identity === undefined && cause?.table === 'registrations' &&
        Array.isArray(constraint?.fields) && constraint.fields.join(',') === 'ConferenceId,AttendeeId') {
      identity = 'UQ_registrations_ConferenceId_AttendeeId';
    }
  } else if (error.code === 'P2003') {
    state = '23503';
    identity ??= meta?.field_name;
  } else if (error.code === 'P2010') {
    state ??= meta?.code;
    // Raw SQL errors may expose only the SQLSTATE and PostgreSQL's primary message.
    // Accept the exact quoted constraint token and never return the message.
    if (identity === undefined && typeof meta?.message === 'string') {
      identity = /violates (?:foreign key|unique) constraint "([^"]+)"(?:$|\s)/.exec(meta.message)?.[1];
    }
  } else {
    return;
  }
  if (state === '23505' && identity === 'UQ_registrations_ConferenceId_AttendeeId') return duplicateRegistration();
  if (state !== '23503') return;
  switch (identity) {
    case 'FK_sessions_speakers_SpeakerId':
      return fieldError('speakerId', 'must reference an existing speaker');
    case 'FK_sessions_rooms_RoomId':
      return fieldError('roomId', 'must reference an existing room');
    case 'FK_sessions_conferences_ConferenceId':
    case 'FK_registrations_conferences_ConferenceId':
      return notFound();
  }
}

const internalError = {
  statusCode: 500, code: 'INTERNAL_SERVER_ERROR', message: 'An unexpected error occurred',
};

export function normalizeAdapterError(
  error: unknown, request: IncomingMessage & { readonly path: string },
  _response: ServerResponse, next: (error: unknown) => void,
) {
  next(pathIdDecodeError(error, request) ?? bodyParserFailure(error) ?? error);
}

function safeHttpError(error: HttpException) {
  switch (error.getStatus()) {
    case 400: {
      const body = error.getResponse();
      return record(body)?.code === 'VALIDATION_ERROR' ? body : fieldError('body', 'is invalid').getResponse();
    }
    case 404: return notFound().getResponse();
    case 409: return duplicateRegistration().getResponse();
    case 415: return new UnsupportedWriteMediaType().getResponse();
  }
}

@Catch()
export class HttpErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpErrorFilter.name);

  constructor(private readonly adapterHost: HttpAdapterHost) {}

  catch(exception: unknown, host: ArgumentsHost) {
    const context = host.switchToHttp();
    const response = context.getResponse();
    const { httpAdapter } = this.adapterHost;
    if (httpAdapter.isHeadersSent(response)) {
      httpAdapter.end(response);
      return;
    }
    const mapped = isWriteRequest(context.getRequest()) ? constraintFailure(exception) ?? exception : exception;
    if (mapped instanceof HttpException) {
      const body = safeHttpError(mapped);
      if (body) {
        httpAdapter.reply(response, body, mapped.getStatus());
        return;
      }
    }
    this.logger.error(internalError.code);
    httpAdapter.reply(response, internalError, 500);
  }
}
