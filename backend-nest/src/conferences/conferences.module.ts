import { Module } from '@nestjs/common';
import { RegistrationsModule } from '../registrations/registrations.module.js';
import { GraphModule } from '../graph/graph.module.js';
import { ConferencesController } from './conferences.controller.js';
import { ConferencesService } from './conferences.service.js';

@Module({
  imports: [GraphModule, RegistrationsModule],
  controllers: [ConferencesController],
  providers: [ConferencesService],
})
export class ConferencesModule {}
