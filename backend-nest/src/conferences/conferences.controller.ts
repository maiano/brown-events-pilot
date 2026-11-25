import { Controller, Get, Header, Param, UseFilters } from '@nestjs/common';
import { HttpErrorFilter } from '../common/http-error.filter.js';
import { PathIdPipe } from '../common/path-id.pipe.js';
import { ConferencesService } from './conferences.service.js';

@Controller('api/conferences')
@UseFilters(HttpErrorFilter)
export class ConferencesController {
  constructor(private readonly conferences: ConferencesService) {}

  @Get(':id/sessions')
  @Header('Content-Type', 'application/json; charset=utf-8')
  getSessions(@Param('id', PathIdPipe) id: number): Promise<string> {
    return this.conferences.getSessions(id);
  }
}
