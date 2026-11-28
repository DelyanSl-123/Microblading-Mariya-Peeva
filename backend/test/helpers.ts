import { createApp } from '../src/app.ts';
import { loadConfig, type Config } from '../src/config.ts';
import { openDatabase } from '../src/db.ts';
import { createLogger } from '../src/lib/logger.ts';
import type { Mailer } from '../src/lib/mailer.ts';

/** Fixed "now": Wednesday 2026-12-02 10:00 Europe/Sofia. */
export const FIXED_NOW = new Date('2026-12-02T08:00:00Z');
export const TODAY = '2026-12-02';
export const TOMORROW = '2026-12-03'; // Thursday
export const NEXT_SUNDAY = '2026-12-06';

export function makeApp(overrides: Partial<Config> = {}) {
  const config = { ...loadConfig({ NODE_ENV: 'test' }), databasePath: ':memory:', ...overrides };
  const db = openDatabase(':memory:');
  const logs: string[] = [];
  const logger = createLogger('debug', (l) => logs.push(l));
  const notified: string[] = [];
  const mailer: Mailer = {
    notifyNewBooking: async (b) => {
      notified.push(b.id);
    },
  };
  const app = createApp({ config, db, logger, mailer, now: () => FIXED_NOW });
  return { app, db, logs, notified, config };
}

export const validBooking = (over: Record<string, unknown> = {}) => ({
  name: 'Мария Иванова',
  phone: '0888 123 456',
  service: 'microblading',
  date: TOMORROW,
  time: '10:30',
  message: '',
  consent: true,
  ...over,
});
