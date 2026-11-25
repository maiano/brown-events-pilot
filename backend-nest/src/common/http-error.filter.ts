import { Catch, HttpException, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';

@Catch()
export class HttpErrorFilter implements ExceptionFilter {
  constructor(private readonly adapterHost: HttpAdapterHost) {}

  catch(exception: unknown, host: ArgumentsHost) {
    const status = exception instanceof HttpException ? exception.getStatus() : 500;
    const response = host.switchToHttp().getResponse();
    const body = status === 400 && exception instanceof HttpException
      ? exception.getResponse()
      : { statusCode: 500, code: 'INTERNAL_SERVER_ERROR', message: 'An unexpected error occurred' };
    this.adapterHost.httpAdapter.reply(response, body, status === 400 ? 400 : 500);
  }
}
