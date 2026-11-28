export interface Config {
  env: 'development' | 'production' | 'test';
  port: number;
  databasePath: string;
  adminToken: string;
  resend: { apiKey: string; to: string; from: string };
  bookingRateLimit: number;
  bookingRateWindowMs: number;
  siteUrl: string;
  /** Directory with the built frontend (served in production). Empty = do not serve. */
  staticDir: string;
  trustProxy: boolean;
}

function int(value: string | undefined, fallback: number): number {
  const n = Number.parseInt(value ?? '', 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const nodeEnv =
    env.NODE_ENV === 'production' || env.NODE_ENV === 'test' ? env.NODE_ENV : 'development';
  return {
    env: nodeEnv,
    port: int(env.PORT, 3000),
    databasePath: env.DATABASE_PATH || './data/bookings.db',
    adminToken: env.ADMIN_TOKEN ?? '',
    resend: {
      apiKey: env.RESEND_API_KEY ?? '',
      to: env.NOTIFY_EMAIL_TO ?? '',
      from: env.NOTIFY_EMAIL_FROM ?? '',
    },
    bookingRateLimit: int(env.BOOKING_RATE_LIMIT, 5),
    bookingRateWindowMs: int(env.BOOKING_RATE_WINDOW_MS, 15 * 60 * 1000),
    siteUrl: env.SITE_URL || 'http://localhost:3000',
    staticDir: env.STATIC_DIR ?? '',
    trustProxy: env.TRUST_PROXY === 'true',
  };
}
