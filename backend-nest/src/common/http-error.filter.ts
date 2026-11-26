import { Catch, HttpException, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';

@Catch()
export class HttpErrorFilter implements ExceptionFilter {
  constructor(private readonly adapterHost: HttpAdapterHost) {}

  catch(exception: unknown, host: ArgumentsHost) {
    const status = exception instanceof HttpException ? exception.getStatus() : 500;
    const response = host.switchToHttp().getResponse();
    const isKnownError = exception instanceof HttpException && (status === 400 || status === 404);
    const body = isKnownError
      ? exception.getResponse()
      : { statusCode: 500, code: 'INTERNAL_SERVER_ERROR', message: 'An unexpected error occurred' };
    this.adapterHost.httpAdapter.reply(response, body, isKnownError ? status : 500);
  }
}
