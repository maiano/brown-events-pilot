import { Injectable } from '@nestjs/common';
import { GraphLoader } from '../graph/graph-loader.js';
import { renderGraphResponse } from '../graph/graph-response.js';

@Injectable()
export class RegistrationsService {
  constructor(private readonly graphLoader: GraphLoader) {}

  async getForConference(id: number): Promise<string> {
    return renderGraphResponse(await this.graphLoader.loadConferenceRegistrations(id), 'array');
  }
}
