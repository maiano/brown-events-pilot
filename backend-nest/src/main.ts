import { writeSync } from 'node:fs';
import { createApp } from './app.module.js';
import { PrismaService } from './database/prisma.service.js';
import { schemaMismatch } from './database/schema-readiness.js';
import { setupSwagger } from './openapi/swagger.js';

const port = Number(process.env.PORT ?? '5000');
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be an integer between 1 and 65535');
}

const allowedOrigins = (process.env.CORS_ALLOWED_ORIGINS ?? 'http://localhost:5173')
  .split(',').map((origin) => origin.trim()).filter(Boolean);
const app = await createApp({
  origin: allowedOrigins,
  methods: ['GET', 'HEAD', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type'],
});
app.enableShutdownHooks(['SIGINT', 'SIGTERM']);

if (process.env.CHECK_DATABASE_ON_STARTUP === 'true') {
  function refuseStartup(reason: string): never {
    writeSync(2, `Database startup verification failed: ${reason}\n`);
    process.exit(1);
  }

  // Bound startup even if the connection cannot be established or the catalog query stalls.
  const deadline = setTimeout(() => refuseStartup('database verification timed out'), 10_000);
  try {
    const mismatch = await schemaMismatch(app.get(PrismaService).client);
    if (mismatch) refuseStartup(mismatch);
  } catch {
    refuseStartup('could not query the database catalog');
  } finally {
    clearTimeout(deadline);
  }
}

try {
  setupSwagger(app);
  await app.listen(port, '0.0.0.0');
} catch (error) {
  await app.close();
  throw error;
}
