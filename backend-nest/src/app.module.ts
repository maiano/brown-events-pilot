import 'reflect-metadata';
import { Controller, Get, Module, type OnModuleInit } from '@nestjs/common';
import { HttpAdapterHost, NestFactory } from '@nestjs/core';
import { handlePathIdDecodeError } from './common/path-id-decode-error.js';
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
})
export class AppModule implements OnModuleInit {
  constructor(private readonly adapterHost: HttpAdapterHost) {}

  onModuleInit() {
    // Nest mounts the controller routes before this hook and its fallback handlers after it.
    this.adapterHost.httpAdapter.use(handlePathIdDecodeError);
  }
}

export function createApp() {
  return NestFactory.create(AppModule, { abortOnError: false });
}
