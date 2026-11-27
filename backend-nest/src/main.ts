import { createApp } from './app.module.js';
import { setupSwagger } from './openapi/swagger.js';

const port = Number(process.env.PORT ?? '5000');
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be an integer between 1 and 65535');
}

const app = await createApp();
app.enableShutdownHooks(['SIGINT', 'SIGTERM']);

try {
  setupSwagger(app);
  await app.listen(port, '0.0.0.0');
} catch (error) {
  await app.close();
  throw error;
}
