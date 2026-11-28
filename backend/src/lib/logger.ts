/**
 * Minimal structured JSON logger. Never pass personal data (names, phones, e-mails) to it.
 */
type Level = 'debug' | 'info' | 'warn' | 'error';
const order: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };

export function createLogger(minLevel: Level = 'info', sink: (line: string) => void = console.log) {
  const log = (level: Level, msg: string, meta: Record<string, unknown> = {}) => {
    if (order[level] < order[minLevel]) return;
    sink(JSON.stringify({ time: new Date().toISOString(), level, msg, ...meta }));
  };
  return {
    debug: (m: string, meta?: Record<string, unknown>) => log('debug', m, meta),
    info: (m: string, meta?: Record<string, unknown>) => log('info', m, meta),
    warn: (m: string, meta?: Record<string, unknown>) => log('warn', m, meta),
    error: (m: string, meta?: Record<string, unknown>) => log('error', m, meta),
  };
}

export type Logger = ReturnType<typeof createLogger>;
