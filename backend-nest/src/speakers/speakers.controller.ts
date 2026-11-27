import { Body, Controller, Get, Header, Post } from '@nestjs/common';
import { SpeakerDto } from './speaker.dto.js';
import { SpeakersService } from './speakers.service.js';
import { documentOperation, examples } from '../openapi/swagger.js';

@Controller('api/speakers')
export class SpeakersController {
  constructor(private readonly speakers: SpeakersService) {}

  @Get()
  @documentOperation({
    summary: 'List speakers', description: 'All speakers in ascending ID order with their reachable graphs.',
    schema: 'SpeakerList', success: examples.speakerList, examples: { empty: { summary: 'No speakers', value: [] } },
  })
  @Header('Content-Type', 'application/json; charset=utf-8')
  getAll(): Promise<string> {
    return this.speakers.getAll();
  }

  @Post()
  @documentOperation({
    summary: 'Create a speaker', description: 'Returns the created speaker with an empty sessions array.',
    schema: 'CreatedSpeaker', success: examples.createdSpeaker,
    write: { status: 201, type: SpeakerDto, input: examples.speakerInput, invalid: ['firstName', 'firstName is required'] },
  })
  @Header('Content-Type', 'application/json; charset=utf-8')
  create(@Body() body: SpeakerDto): Promise<string> {
    return this.speakers.create(body);
  }
}
