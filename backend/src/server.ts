import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { createApp } from './app.ts';
import { loadConfig } from './config.ts';
import { openDatabase } from './db.ts';
import { createLogger } from './lib/logger.ts';
import { createResendMailer } from './lib/mailer.ts';

const here = dirname(fileURLToPath(import.meta.url));
const config = loadConfig();
if (!config.staticDir) config.staticDir = resolve(here, '../../frontend/dist');

const logger = createLogger(config.env === 'production' ? 'info' : 'debug');
const db = openDatabase(config.databasePath);
const mailer = createResendMailer(config.resend, logger);
const app = createApp({ config, db, logger, mailer });

const server = app.listen(config.port, () => {
  logger.info('server.started', { port: config.port, env: config.env });
});

function shutdown(signal: string) {
  logger.info('server.stopping', { signal });
  server.close(() => {
    db.close();
    process.exit(0);
  });
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
