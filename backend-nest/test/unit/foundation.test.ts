import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.module.js';
import { PrismaService } from '../../src/database/prisma.service.js';

describe('NestJS foundation', () => {
  let app: Awaited<ReturnType<typeof createApp>>;

  beforeEach(async () => {
    vi.stubEnv('DATABASE_URL', 'postgresql://127.0.0.1:1/foundation_test?connect_timeout=1');
    app = await createApp();
  });

  afterEach(async () => {
    try {
      await app?.close();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('serves GET /health without an available database', async () => {
    await app.listen(0, '127.0.0.1');

    const response = await fetch(new URL('/health', await app.getUrl()));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ status: 'ok' });
  });

  it('registers one generated Prisma client', () => {
    const prisma = app.get(PrismaService);

    expect(typeof prisma.client.speaker.findMany).toBe('function');
    expect(app.get(PrismaService)).toBe(prisma);
  });
});
