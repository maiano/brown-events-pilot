import { Body, Controller, Get, Header, Param, Post, Put } from '@nestjs/common';
import { RegistrationDto } from '../registrations/registration.dto.js';
import { SessionDto } from '../sessions/session.dto.js';
import { SessionsService } from '../sessions/sessions.service.js';
import { CreateConferenceDto, ReplaceConferenceDto } from './conference.dto.js';
import { PathIdPipe } from '../common/path-id.pipe.js';
import { RegistrationsService } from '../registrations/registrations.service.js';
import { ConferencesService } from './conferences.service.js';
import { documentOperation, examples } from '../openapi/swagger.js';

@Controller('api/conferences')
export class ConferencesController {
  constructor(
    private readonly conferences: ConferencesService,
    private readonly sessions: SessionsService,
    private readonly registrations: RegistrationsService,
  ) {}

  @Get()
  @documentOperation({
    summary: 'List conferences', description: 'All conferences in ascending ID order with their reachable graphs.',
    schema: 'ConferenceList', success: examples.conferenceList, examples: { empty: { summary: 'No conferences', value: [] } },
  })
  @Header('Content-Type', 'application/json; charset=utf-8')
  getAll(): Promise<string> {
    return this.conferences.getAll();
  }

  @Get(':id')
  @documentOperation({
    summary: 'Get a conference', description: 'Returns the full reachable conference graph.',
    id: 101, missing: true, schema: 'Conference', success: examples.conferenceGraph,
  })
  @Header('Content-Type', 'application/json; charset=utf-8')
  getById(@Param('id', PathIdPipe) id: number): Promise<string> {
    return this.conferences.getById(id);
  }

  @Get(':id/sessions')
  @documentOperation({
    summary: 'List sessions for a conference', description: 'Roots are sessions owned by the URL conference, sorted by ID. Nested relationships can reach other conferences.',
    id: 101, schema: 'SessionListEnvelope', success: { data: [examples.sessionGraph, examples.unlinkedSessionGraph] },
    examples: { empty: { summary: 'Unknown parent or no sessions', value: { data: [] } } },
  })
  @Header('Content-Type', 'application/json; charset=utf-8')
  getSessions(@Param('id', PathIdPipe) id: number): Promise<string> {
    return this.conferences.getSessions(id);
  }

  @Get(':id/registrations')
  @documentOperation({
    summary: 'List registrations for a conference', description: 'Roots are registrations for the URL conference, sorted by ID, with reachable conference and attendee data.',
    id: 101, schema: 'RegistrationList', success: [examples.registrationGraph],
    examples: { empty: { summary: 'Unknown parent or no registrations', value: [] } },
  })
  @Header('Content-Type', 'application/json; charset=utf-8')
  getRegistrations(@Param('id', PathIdPipe) id: number): Promise<string> {
    return this.registrations.getForConference(id);
  }

  @Post()
  @documentOperation({
    summary: 'Create a conference', description: 'Returns the created conference with empty sessions and registrations. Required fields reject null.',
    schema: 'CreatedConference', success: examples.createdConference,
    write: { status: 201, type: CreateConferenceDto, input: examples.conferenceInput, invalid: ['title', 'title is required'] },
  })
  @Header('Content-Type', 'application/json; charset=utf-8')
  create(@Body() body: CreateConferenceDto): Promise<string> {
    return this.conferences.create(body);
  }

  @Put(':id')
  @documentOperation({
    summary: 'Replace a conference', description: 'The URL selects the conference. Required fields reject null. Omitting or sending null for description, location, venue, maxAttendees, organizerName or website clears it. Returns the committed graph.',
    id: 101, missing: true, schema: 'Conference', success: examples.replacedConference,
    write: { status: 200, type: ReplaceConferenceDto, input: examples.replacedConferenceInput, invalid: ['status', 'status is required'] },
  })
  @Header('Content-Type', 'application/json; charset=utf-8')
  replace(@Param('id', PathIdPipe) id: number, @Body() body: ReplaceConferenceDto): Promise<string> {
    return this.conferences.replace(id, body);
  }

  @Post(':id/sessions')
  @documentOperation({
    summary: 'Create a session for a conference', description: 'The URL supplies conference ownership. Optional speaker and room IDs must refer to existing rows when supplied and non-null. The immediate response retains persisted IDs and has three null navigations.',
    id: 101, missing: true, schema: 'CreatedSessionEnvelope', success: { data: examples.createdSession },
    write: { status: 201, type: SessionDto, input: { ...examples.sessionInput, speakerId: 301, roomId: 401 }, invalid: ['capacity', 'capacity must be a positive signed 32-bit integer'] },
  })
  @Header('Content-Type', 'application/json; charset=utf-8')
  addSession(@Param('id', PathIdPipe) id: number, @Body() body: SessionDto): Promise<string> {
    return this.sessions.create(id, body);
  }

  @Post(':id/register')
  @documentOperation({
    summary: 'Register an attendee for a conference', description: 'Reuses persisted identity on an exact email match. The immediate response has a null root conference, the persisted attendee and the new registration as a cycle-null entry in the attendee registrations array. Prior entries can expand.',
    id: 102, missing: true, conflict: true, schema: 'CreatedRegistration', success: examples.createdRegistration,
    examples: { newAttendee: { summary: 'First registration for an attendee', value: examples.newAttendeeRegistration } },
    write: { status: 201, type: RegistrationDto, input: examples.registrationInput, invalid: ['email', 'email must be a valid email address'] },
  })
  @Header('Content-Type', 'application/json; charset=utf-8')
  register(@Param('id', PathIdPipe) id: number, @Body() body: RegistrationDto): Promise<string> {
    return this.registrations.register(id, body);
  }
}
