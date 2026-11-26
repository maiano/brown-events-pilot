import { Controller, Get, Header, Param, UseFilters } from '@nestjs/common';
import { HttpErrorFilter } from '../common/http-error.filter.js';
import { PathIdPipe } from '../common/path-id.pipe.js';
import { RegistrationsService } from '../registrations/registrations.service.js';
import { ConferencesService } from './conferences.service.js';

@Controller('api/conferences')
@UseFilters(HttpErrorFilter)
export class ConferencesController {
  constructor(
    private readonly conferences: ConferencesService,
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
}
