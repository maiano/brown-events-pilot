import { Module } from '@nestjs/common';
import { PrismaModule } from '../database/prisma.module.js';
import { GraphLoader } from './graph-loader.js';

@Module({
  imports: [PrismaModule],
  providers: [GraphLoader],
  exports: [GraphLoader],
})
export class GraphModule {}
