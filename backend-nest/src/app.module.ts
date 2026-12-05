import 'reflect-metadata';
import { Controller, Get, Module, type INestApplication, type OnModuleInit } from '@nestjs/common';
import type { CorsOptions } from '@nestjs/common/interfaces/external/cors-options.interface';
import { APP_FILTER, HttpAdapterHost, NestFactory } from '@nestjs/core';
import { HttpErrorFilter, normalizeAdapterError } from './common/http-error.filter.js';
import { validateParsedWriteBody, validateWriteBodyHeaders, WriteValidationPipe } from './common/request-validation.js';
import { ConferencesModule } from './conferences/conferences.module.js';
import { SessionsModule } from './sessions/sessions.module.js';
import { SpeakersModule } from './speakers/speakers.module.js';
import { PrismaModule } from './database/prisma.module.js';

@Controller()
class HealthController {
  @Get('health')
  getHealth() {
    return { status: 'ok' };
  }
}

@Module({
  imports: [PrismaModule, ConferencesModule, SessionsModule, SpeakersModule],
  controllers: [HealthController],
  providers: [{ provide: APP_FILTER, useClass: HttpErrorFilter }],
})
export class AppModule implements OnModuleInit {
  constructor(private readonly adapterHost: HttpAdapterHost) {}

  onModuleInit() {
    // Preserve Express error details before Nest's fallback maps them to HttpExceptions.
    this.adapterHost.httpAdapter.use(normalizeAdapterError);
  }
}

interface ExpressApplication extends INestApplication {
  useBodyParser(type: 'json', options: { strict: boolean }): void;
  useBodyParser(type: 'urlencoded', options: { extended: boolean }): void;
}

export async function createApp(cors?: CorsOptions) {
  const app = await NestFactory.create<ExpressApplication>(AppModule, {
    abortOnError: false, bodyParser: false, rawBody: true,
  });
  if (cors) app.enableCors(cors);
  app.use(validateWriteBodyHeaders);
  app.useBodyParser('json', { strict: false });
  app.useBodyParser('urlencoded', { extended: true });
  app.use(validateParsedWriteBody);
  app.useGlobalPipes(new WriteValidationPipe());
  return app;
}
