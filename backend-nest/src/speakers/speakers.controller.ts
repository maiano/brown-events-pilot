import { Controller, Get, Header, UseFilters } from '@nestjs/common';
import { HttpErrorFilter } from '../common/http-error.filter.js';
import { SpeakersService } from './speakers.service.js';

@Controller('api/speakers')
@UseFilters(HttpErrorFilter)
export class SpeakersController {
  constructor(private readonly speakers: SpeakersService) {}

  @Get()
  @Header('Content-Type', 'application/json; charset=utf-8')
  getAll(): Promise<string> {
    return this.speakers.getAll();
  }
}
