import { Controller, Get, Header, Param, UseFilters } from '@nestjs/common';
import { HttpErrorFilter } from '../common/http-error.filter.js';
import { PathIdPipe } from '../common/path-id.pipe.js';
import { SessionsService } from './sessions.service.js';

@Controller('api/sessions')
@UseFilters(HttpErrorFilter)
export class SessionsController {
  constructor(private readonly sessions: SessionsService) {}

  @Get(':id')
  @Header('Content-Type', 'application/json; charset=utf-8')
  getById(@Param('id', PathIdPipe) id: number): Promise<string> {
    return this.sessions.getById(id);
  }
}
