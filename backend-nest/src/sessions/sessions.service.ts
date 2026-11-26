import { Injectable } from '@nestjs/common';
import { GraphLoader } from '../graph/graph-loader.js';
import { renderGraphResponse } from '../graph/graph-response.js';

@Injectable()
export class SessionsService {
  constructor(private readonly graphLoader: GraphLoader) {}

  async getById(id: number): Promise<string> {
    return renderGraphResponse(await this.graphLoader.loadSession(id), 'detail');
  }
}
