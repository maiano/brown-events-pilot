import { Module } from '@nestjs/common';
import { PrismaModule } from '../database/prisma.module.js';
import { RegistrationsModule } from '../registrations/registrations.module.js';
import { SessionsModule } from '../sessions/sessions.module.js';
import { GraphModule } from '../graph/graph.module.js';
import { ConferencesController } from './conferences.controller.js';
import { ConferencesService } from './conferences.service.js';

@Module({
  imports: [PrismaModule, GraphModule, RegistrationsModule, SessionsModule],
  controllers: [ConferencesController],
  providers: [ConferencesService],
})
export class ConferencesModule {}
