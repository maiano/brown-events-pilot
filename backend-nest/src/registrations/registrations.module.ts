import { Module } from '@nestjs/common';
import { PrismaModule } from '../database/prisma.module.js';
import { GraphModule } from '../graph/graph.module.js';
import { RegistrationsService } from './registrations.service.js';

@Module({
  imports: [PrismaModule, GraphModule],
  exports: [RegistrationsService],
  providers: [RegistrationsService],
})
export class RegistrationsModule {}
