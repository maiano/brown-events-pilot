import { Body, Controller, Get, Header, Param, Put } from '@nestjs/common';
import { SessionDto } from './session.dto.js';
import { PathIdPipe } from '../common/path-id.pipe.js';
import { SessionsService } from './sessions.service.js';

@Controller('api/sessions')
export class SessionsController {
  constructor(private readonly sessions: SessionsService) {}

  @Get(':id')
  @Header('Content-Type', 'application/json; charset=utf-8')
  getById(@Param('id', PathIdPipe) id: number): Promise<string> {
    return this.sessions.getById(id);
  }

  @Put(':id')
  @Header('Content-Type', 'application/json; charset=utf-8')
  replace(@Param('id', PathIdPipe) id: number, @Body() body: SessionDto): Promise<string> {
    return this.sessions.replace(id, body);
  }
}
