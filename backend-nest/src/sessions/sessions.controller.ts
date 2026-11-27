import { Body, Controller, Get, Header, Param, Put } from '@nestjs/common';
import { SessionDto } from './session.dto.js';
import { PathIdPipe } from '../common/path-id.pipe.js';
import { SessionsService } from './sessions.service.js';
import { documentOperation, examples } from '../openapi/swagger.js';

@Controller('api/sessions')
export class SessionsController {
  constructor(private readonly sessions: SessionsService) {}

  @Get(':id')
  @documentOperation({
    summary: 'Get a session', description: 'Returns the full reachable graph for the selected session.',
    id: 201, missing: true, schema: 'SessionDetail', success: examples.sessionGraph,
  })
  @Header('Content-Type', 'application/json; charset=utf-8')
  getById(@Param('id', PathIdPipe) id: number): Promise<string> {
    return this.sessions.getById(id);
  }

  @Put(':id')
  @documentOperation({
    summary: 'Replace a session', description: 'The URL selects the session and its conference ownership stays fixed. Omitting or sending null for description, speakerId or roomId clears it. Non-null speaker and room IDs must exist. Returns the committed graph.',
    id: 201, missing: true, schema: 'SessionDetail', success: examples.replacedSession,
    examples: { cleared: { summary: 'Speaker and room links cleared', value: examples.clearedSession } },
    write: { status: 200, type: SessionDto, input: examples.replacedSessionInput, invalid: ['capacity', 'capacity must be a positive signed 32-bit integer'] },
  })
  @Header('Content-Type', 'application/json; charset=utf-8')
  replace(@Param('id', PathIdPipe) id: number, @Body() body: SessionDto): Promise<string> {
    return this.sessions.replace(id, body);
  }
}
