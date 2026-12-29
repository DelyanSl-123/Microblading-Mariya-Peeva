import express, { type ErrorRequestHandler, type Request } from 'express';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { existsSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { timingSafeEqual } from 'node:crypto';
import type { Config } from './config.ts';
import { SlotTakenError, type Database } from './db.ts';
import { HttpError } from './lib/errors.ts';
import type { Logger } from './lib/logger.ts';
import type { Mailer } from './lib/mailer.ts';
import { SERVICES, findService } from './lib/services.ts';
import {
  BOOKING_HORIZON_DAYS,
  DEFAULT_DURATION_MINUTES,
  SLOT_TIMES,
  addDays,
  checkBookableDate,
  freeSlots,
  studioToday,
  type Appointment,
} from './lib/slots.ts';
import { bookingSchema, fieldErrors } from './lib/validation.ts';

export interface AppDeps {
  config: Config;
  db: Database;
  logger: Logger;
  mailer: Mailer;
  /** Injectable clock for deterministic tests. */
  now?: () => Date;
}

const DATE_MESSAGES = {
  invalid: 'Невалидна дата. Използвай формат ГГГГ-ММ-ДД.',
  past: 'Може да запазиш час най-рано за утре.',
  too_far: `Може да запазиш час до ${BOOKING_HORIZON_DAYS} дни напред.`,
  closed: 'В неделя студиото почива. Избери друг ден.',
} as const;

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

const durationOf = (serviceId: string) =>
  findService(serviceId)?.durationMinutes ?? DEFAULT_DURATION_MINUTES;

/** Optional `service` query parameter → appointment duration; 422 for an unknown service. */
function requestedDuration(value: unknown): number {
  if (value === undefined || value === '') return DEFAULT_DURATION_MINUTES;
  const service = typeof value === 'string' ? findService(value) : undefined;
  if (!service)
    throw new HttpError(422, 'invalid_service', 'Непозната услуга.', {
      service: 'Непозната услуга.',
    });
  return service.durationMinutes;
}

const toAppointments = (rows: { time: string; service: string }[]): Appointment[] =>
  rows.map((r) => ({ time: r.time, durationMinutes: durationOf(r.service) }));

export function createApp({ config, db, logger, mailer, now = () => new Date() }: AppDeps) {
  const app = express();
  app.disable('x-powered-by');
  if (config.trustProxy) app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'"],
          // Photos the admin uploads are served from Supabase Storage.
          imgSrc: [
            "'self'",
            'data:',
            'blob:',
            ...(config.supabaseOrigin ? [config.supabaseOrigin] : []),
          ],
          fontSrc: ["'self'"],
          // Supabase REST/Auth over https and Realtime over wss, only when configured.
          connectSrc: [
            "'self'",
            ...(config.supabaseOrigin
              ? [
                  config.supabaseOrigin,
                  config.supabaseOrigin.replace(/^http/, 'ws'),
                  // Admin page: the Google Apps Script for e-mails and calendar (it redirects there).
                  'https://script.google.com',
                  'https://script.googleusercontent.com',
                ]
              : []),
          ],
          // Contacts map: Google Maps, created only after the visitor clicks "Покажи картата".
          frameSrc: ['https://www.google.com', 'https://maps.google.com'],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
          frameAncestors: ["'none'"],
          ...(config.env === 'production' ? { upgradeInsecureRequests: [] } : {}),
        },
      },
      strictTransportSecurity:
        config.env === 'production' ? { maxAge: 31536000, includeSubDomains: true } : false,
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
      crossOriginEmbedderPolicy: false,
    }),
  );
  app.use((_req, res, next) => {
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  const api = express.Router();
  api.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  api.get('/health', (_req, res) => {
    let dbOk = false;
    try {
      dbOk = db.ping();
    } catch {
      dbOk = false;
    }
    res.status(dbOk ? 200 : 503).json({
      status: dbOk ? 'ok' : 'degraded',
      db: dbOk ? 'ok' : 'down',
      uptimeSeconds: Math.round(process.uptime()),
    });
  });

  api.get('/services', (_req, res) => {
    res.json({ services: SERVICES });
  });

  api.get('/slots', (req, res) => {
    const date = typeof req.query.date === 'string' ? req.query.date : '';
    const check = checkBookableDate(date, studioToday(now()));
    if (!check.ok) {
      throw new HttpError(422, 'invalid_date', DATE_MESSAGES[check.reason], {
        date: DATE_MESSAGES[check.reason],
      });
    }
    const duration = requestedDuration(req.query.service);
    const free = new Set(freeSlots(duration, toAppointments(db.bookedOn(date))));
    res.json({ date, slots: SLOT_TIMES.map((time) => ({ time, available: free.has(time) })) });
  });

  api.get('/slots/next', (req, res) => {
    const duration = requestedDuration(req.query.service);
    const today = studioToday(now());
    const from = addDays(today, 1);
    const to = addDays(today, BOOKING_HORIZON_DAYS);
    const byDate = new Map<string, { time: string; service: string }[]>();
    for (const r of db.bookedBetween(from, to))
      byDate.set(r.date, [...(byDate.get(r.date) ?? []), r]);
    for (let d = from; d <= to; d = addDays(d, 1)) {
      if (!checkBookableDate(d, today).ok) continue;
      const [time] = freeSlots(duration, toAppointments(byDate.get(d) ?? []));
      if (time) return void res.json({ date: d, time });
    }
    throw new HttpError(404, 'no_slots', 'Няма свободни часове в следващите седмици.');
  });

  const bookingLimiter = rateLimit({
    windowMs: config.bookingRateWindowMs,
    limit: config.bookingRateLimit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    // Only successful bookings count, so typos (422) or a taken slot (409) never lock a client out.
    skipFailedRequests: true,
    handler: (_req, res) => {
      res.status(429).json({
        error: { code: 'rate_limited', message: 'Твърде много заявки. Опитай отново по-късно.' },
      });
    },
  });

  const requireJson: express.RequestHandler = (req, _res, next) => {
    // Only JSON is accepted: plain HTML forms from other sites cannot send it without CORS preflight.
    if (!req.is('application/json')) {
      throw new HttpError(415, 'unsupported_media_type', 'Заявката трябва да е JSON.');
    }
    next();
  };

  api.post(
    '/bookings',
    bookingLimiter,
    requireJson,
    express.json({ limit: '10kb' }),
    async (req: Request, res) => {
      const body: unknown = req.body;
      if (typeof body !== 'object' || body === null || Array.isArray(body)) {
        throw new HttpError(400, 'invalid_body', 'Невалидно тяло на заявката.');
      }
      // Honeypot: pretend success for bots without storing anything.
      const hp = (body as Record<string, unknown>).website;
      if (typeof hp === 'string' && hp.length > 0) {
        logger.info('booking.honeypot');
        return void res.status(201).json({ id: null, status: 'pending' });
      }
      const parsed = bookingSchema.safeParse(body);
      const errors = parsed.success ? {} : fieldErrors(parsed.error);
      const rawDate = (body as Record<string, unknown>).date;
      if (!('date' in errors) && typeof rawDate === 'string') {
        const check = checkBookableDate(rawDate, studioToday(now()));
        if (!check.ok) errors.date = DATE_MESSAGES[check.reason];
      }
      if (!parsed.success || Object.keys(errors).length > 0) {
        throw new HttpError(422, 'validation_failed', 'Моля, провери въведените данни.', errors);
      }
      try {
        const booking = db.createBooking(parsed.data, durationOf, now());
        logger.info('booking.created', {
          bookingId: booking.id,
          service: booking.service,
          date: booking.date,
        });
        void mailer.notifyNewBooking(booking);
        res.status(201).json({
          id: booking.id,
          status: booking.status,
          service: booking.service,
          date: booking.date,
          time: booking.time,
        });
      } catch (err) {
        if (err instanceof SlotTakenError) {
          throw new HttpError(
            409,
            'slot_taken',
            'Този час вече е зает или се застъпва с друга процедура. Моля, избери друг.',
            {
              time: 'Този час не е свободен за избраната услуга.',
            },
          );
        }
        throw err;
      }
    },
  );

  api.get('/bookings', (req, res) => {
    const header = req.get('authorization') ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!config.adminToken || !token || !safeEqual(token, config.adminToken)) {
      throw new HttpError(401, 'unauthorized', 'Нужна е оторизация.');
    }
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
    const offset = Math.max(Number(req.query.offset) || 0, 0);
    res.json({ bookings: db.listBookings(limit, offset), limit, offset });
  });

  api.use((_req, _res) => {
    throw new HttpError(404, 'not_found', 'Ресурсът не е намерен.');
  });

  app.use('/api', api);

  if (config.staticDir && existsSync(config.staticDir)) {
    app.use(
      express.static(config.staticDir, {
        index: 'index.html',
        setHeaders(res, path) {
          // Only hashed build files directly under <staticDir>/assets are immutable.
          if (relative(config.staticDir, path).startsWith(`assets${sep}`))
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          else res.setHeader('Cache-Control', 'public, max-age=300');
        },
      }),
    );
    app.use((_req, res) => {
      res.status(404).sendFile(join(config.staticDir, '404.html'), (err) => {
        if (err) res.status(404).type('text').send('Not found');
      });
    });
  }

  const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
    if (err instanceof HttpError) {
      return void res.status(err.status).json({
        error: {
          code: err.code,
          message: err.message,
          ...(err.fields ? { fields: err.fields } : {}),
        },
      });
    }
    const e = err as { type?: string; status?: number };
    if (e.type === 'entity.parse.failed') {
      return void res
        .status(400)
        .json({ error: { code: 'invalid_json', message: 'Невалиден JSON.' } });
    }
    if (e.type === 'entity.too.large') {
      return void res
        .status(413)
        .json({ error: { code: 'payload_too_large', message: 'Заявката е твърде голяма.' } });
    }
    if (typeof e.status === 'number' && e.status >= 400 && e.status < 500) {
      return void res
        .status(e.status)
        .json({ error: { code: 'bad_request', message: 'Невалидна заявка.' } });
    }
    logger.error('request.failed', {
      method: req.method,
      path: req.path,
      error: (err as Error)?.message,
    });
    res
      .status(500)
      .json({ error: { code: 'internal_error', message: 'Възникна грешка. Опитай отново.' } });
  };
  app.use(errorHandler);

  return app;
}
