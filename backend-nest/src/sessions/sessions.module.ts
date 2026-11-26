import { Module } from '@nestjs/common';
import { PrismaModule } from '../database/prisma.module.js';
import { GraphModule } from '../graph/graph.module.js';
import { SessionsController } from './sessions.controller.js';
import { SessionsService } from './sessions.service.js';

@Module({
  imports: [PrismaModule, GraphModule],
  controllers: [SessionsController],
  exports: [SessionsService],
  providers: [SessionsService],
})
export class SessionsModule {}
