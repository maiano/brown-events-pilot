import { Module } from '@nestjs/common';
import { PrismaModule } from '../database/prisma.module.js';
import { GraphModule } from '../graph/graph.module.js';
import { SpeakersController } from './speakers.controller.js';
import { SpeakersService } from './speakers.service.js';

@Module({
  imports: [PrismaModule, GraphModule],
  controllers: [SpeakersController],
  providers: [SpeakersService],
})
export class SpeakersModule {}
