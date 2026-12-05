import { Injectable } from '@nestjs/common';
import { renderCreated } from '../common/write-response.js';
import { PrismaService } from '../database/prisma.service.js';
import type { SpeakerDto } from './speaker.dto.js';
import { GraphLoader } from '../graph/graph-loader.js';
import { renderGraphResponse } from '../graph/graph-response.js';

@Injectable()
export class SpeakersService {
  constructor(private readonly graphLoader: GraphLoader, private readonly prisma: PrismaService) {}

  async getAll(): Promise<string> {
    return renderGraphResponse(await this.graphLoader.loadSpeakers(), 'array');
  }
  async create(input: SpeakerDto): Promise<string> {
    const payload = await this.prisma.client.speaker.create({
      data: { firstName: input.firstName, lastName: input.lastName, bio: input.bio ?? null, email: input.email ?? null },
    });
    return renderCreated({ kind: 'speaker', id: payload.id, payload });
  }
}
