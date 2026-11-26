import { Body, Controller, Get, Header, Param, Post, Put } from '@nestjs/common';
import { RegistrationDto } from '../registrations/registration.dto.js';
import { SessionDto } from '../sessions/session.dto.js';
import { SessionsService } from '../sessions/sessions.service.js';
import { CreateConferenceDto, ReplaceConferenceDto } from './conference.dto.js';
import { PathIdPipe } from '../common/path-id.pipe.js';
import { RegistrationsService } from '../registrations/registrations.service.js';
import { ConferencesService } from './conferences.service.js';

@Controller('api/conferences')
export class ConferencesController {
  constructor(
    private readonly conferences: ConferencesService,
    private readonly sessions: SessionsService,
    private readonly registrations: RegistrationsService,
  ) {}

  @Get()
  @Header('Content-Type', 'application/json; charset=utf-8')
  getAll(): Promise<string> {
    return this.conferences.getAll();
  }

  @Get(':id')
  @Header('Content-Type', 'application/json; charset=utf-8')
  getById(@Param('id', PathIdPipe) id: number): Promise<string> {
    return this.conferences.getById(id);
  }

  @Get(':id/sessions')
  @Header('Content-Type', 'application/json; charset=utf-8')
  getSessions(@Param('id', PathIdPipe) id: number): Promise<string> {
    return this.conferences.getSessions(id);
  }

  @Get(':id/registrations')
  @Header('Content-Type', 'application/json; charset=utf-8')
  getRegistrations(@Param('id', PathIdPipe) id: number): Promise<string> {
    return this.registrations.getForConference(id);
  }

  @Post()
  @Header('Content-Type', 'application/json; charset=utf-8')
  create(@Body() body: CreateConferenceDto): Promise<string> {
    return this.conferences.create(body);
  }

  @Put(':id')
  @Header('Content-Type', 'application/json; charset=utf-8')
  replace(@Param('id', PathIdPipe) id: number, @Body() body: ReplaceConferenceDto): Promise<string> {
    return this.conferences.replace(id, body);
  }

  @Post(':id/sessions')
  @Header('Content-Type', 'application/json; charset=utf-8')
  addSession(@Param('id', PathIdPipe) id: number, @Body() body: SessionDto): Promise<string> {
    return this.sessions.create(id, body);
  }

  @Post(':id/register')
  @Header('Content-Type', 'application/json; charset=utf-8')
  register(@Param('id', PathIdPipe) id: number, @Body() body: RegistrationDto): Promise<string> {
    return this.registrations.register(id, body);
  }
}
