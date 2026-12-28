import { Logger } from '@nestjs/common';
import { env } from '@tf/config';
import { closeDb } from '@tf/db';
import { createApp } from './app';

async function main() {
  process.env.APP_NAME = 'tender-finder-api';
  const app = await createApp();
  app.enableShutdownHooks();
  await app.listen(env().API_PORT, '0.0.0.0');
  Logger.log(`API on http://localhost:${env().API_PORT}`, 'api');
  process.on('SIGTERM', () => void closeDb());
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
