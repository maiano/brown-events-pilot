import { Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';

@Injectable()
export class PrismaService implements OnApplicationShutdown {
  readonly client: PrismaClient;

  constructor() {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error('DATABASE_URL is required');
    }

    const url = URL.parse(connectionString);
    if (!url) {
      throw new Error('DATABASE_URL must be a valid URL');
    }
    const options = url.searchParams.getAll('options').at(-1);
    // Startup settings apply to every connection in the adapter pool.
    url.searchParams.set('options', `${options ? `${options} ` : ''}-c DateStyle=ISO,YMD -c TimeZone=UTC`);
    this.client = new PrismaClient({ adapter: new PrismaPg({ connectionString: url.href }) });
  }

  async onApplicationShutdown(): Promise<void> {
    await this.client.$disconnect();
  }
}
