import { Injectable } from '@nestjs/common';
import { GraphLoader } from '../graph/graph-loader.js';
import { renderGraphResponse } from '../graph/graph-response.js';

@Injectable()
export class SpeakersService {
  constructor(private readonly graphLoader: GraphLoader) {}

  async getAll(): Promise<string> {
    return renderGraphResponse(await this.graphLoader.loadSpeakers(), 'array');
  }
}
