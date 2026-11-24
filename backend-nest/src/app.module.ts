import 'reflect-metadata';
import { Controller, Get, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { PrismaModule } from './database/prisma.module.js';

@Controller()
class HealthController {
  @Get('health')
  getHealth() {
    return { status: 'ok' };
  }
}

@Module({
  imports: [PrismaModule],
  controllers: [HealthController],
})
export class AppModule {}

export function createApp() {
  return NestFactory.create(AppModule, { abortOnError: false });
}
