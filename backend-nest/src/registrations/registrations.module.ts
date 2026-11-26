import { Module } from '@nestjs/common';
import { GraphModule } from '../graph/graph.module.js';
import { RegistrationsService } from './registrations.service.js';

@Module({
  imports: [GraphModule],
  exports: [RegistrationsService],
  providers: [RegistrationsService],
})
export class RegistrationsModule {}
