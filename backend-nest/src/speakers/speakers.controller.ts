import { Body, Controller, Get, Header, Post } from '@nestjs/common';
import { SpeakerDto } from './speaker.dto.js';
import { SpeakersService } from './speakers.service.js';

@Controller('api/speakers')
export class SpeakersController {
  constructor(private readonly speakers: SpeakersService) {}

  @Get()
  @Header('Content-Type', 'application/json; charset=utf-8')
  getAll(): Promise<string> {
    return this.speakers.getAll();
  }

  @Post()
  @Header('Content-Type', 'application/json; charset=utf-8')
  create(@Body() body: SpeakerDto): Promise<string> {
    return this.speakers.create(body);
  }
}
