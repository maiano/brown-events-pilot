import { Module } from '@nestjs/common';
import { GraphModule } from '../graph/graph.module.js';
import { SessionsController } from './sessions.controller.js';
import { SessionsService } from './sessions.service.js';

@Module({
  imports: [GraphModule],
  controllers: [SessionsController],
  providers: [SessionsService],
})
export class SessionsModule {}
