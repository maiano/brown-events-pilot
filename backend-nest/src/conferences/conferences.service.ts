import { Injectable } from '@nestjs/common';
import { GraphLoader } from '../graph/graph-loader.js';
import { renderGraphResponse } from '../graph/graph-response.js';

@Injectable()
export class ConferencesService {
  constructor(private readonly graphLoader: GraphLoader) {}

  async getAll(): Promise<string> {
    return renderGraphResponse(await this.graphLoader.loadConferences(), 'array');
  }

  async getById(id: number): Promise<string> {
    return renderGraphResponse(await this.graphLoader.loadConference(id), 'detail');
  }

  async getSessions(id: number): Promise<string> {
    return renderGraphResponse(await this.graphLoader.loadConferenceSessions(id), 'sessions-envelope');
  }
}
