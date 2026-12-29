import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { NEXT_SUNDAY, TODAY, TOMORROW, makeApp, validBooking } from './helpers.ts';

describe('GET /api/health', () => {
  it('returns ok with db status', async () => {
    const { app } = makeApp();
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok', db: 'ok' });
  });

  it('returns 503 when the database is down', async () => {
    const { app, db } = makeApp();
    db.close();
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(503);
    expect(res.body.db).toBe('down');
  });
});

describe('security headers', () => {
  it('sets CSP, nosniff, frame protection and hides x-powered-by', async () => {
    const { app } = makeApp();
    const res = await request(app).get('/api/health');
    expect(res.headers['content-security-policy']).toContain("default-src 'self'");
    expect(res.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    // Only the contacts map may be framed, and only from Google Maps.
    expect(res.headers['content-security-policy']).toContain(
      'frame-src https://www.google.com https://maps.google.com;',
    );
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['strict-transport-security']).toBeUndefined();
  });

  it('allows connections to Supabase in CSP only when configured', async () => {
    const off = await request(makeApp().app).get('/api/health');
    expect(off.headers['content-security-policy']).toContain("connect-src 'self';");
    const { app } = makeApp({ supabaseOrigin: 'https://abcd1234.supabase.co' });
    const res = await request(app).get('/api/health');
    expect(res.headers['content-security-policy']).toContain(
      "connect-src 'self' https://abcd1234.supabase.co wss://abcd1234.supabase.co https://script.google.com https://script.googleusercontent.com;",
    );
  });

  it('adds HSTS in production', async () => {
    const { app } = makeApp({ env: 'production' });
    const res = await request(app).get('/api/health');
    expect(res.headers['strict-transport-security']).toContain('max-age=31536000');
  });
});

describe('GET /api/services', () => {
  it('lists services with EUR prices', async () => {
    const { app } = makeApp();
    const res = await request(app).get('/api/services');
    expect(res.status).toBe(200);
    expect(res.body.services.length).toBeGreaterThan(3);
    expect(res.body.services[0]).toHaveProperty('priceFromEur');
  });
});

describe('GET /api/slots', () => {
  it('returns all slots as available for a free day', async () => {
    const { app } = makeApp();
    const res = await request(app).get(`/api/slots?date=${TOMORROW}`);
    expect(res.status).toBe(200);
    expect(res.body.slots).toHaveLength(5);
    expect(res.body.slots.every((s: { available: boolean }) => s.available)).toBe(true);
  });

  it('marks booked slots as unavailable', async () => {
    const { app } = makeApp();
    await request(app).post('/api/bookings').send(validBooking());
    const res = await request(app).get(`/api/slots?date=${TOMORROW}`);
    expect(res.body.slots.find((s: { time: string }) => s.time === '10:30').available).toBe(false);
  });

  it('takes the chosen service duration into account', async () => {
    const { app } = makeApp();
    await request(app)
      .post('/api/bookings')
      .send(validBooking({ time: '10:30', service: 'lash-lamination' })); // 10:30–11:30
    const res = await request(app).get(`/api/slots?date=${TOMORROW}&service=microblading`);
    const free = res.body.slots
      .filter((s: { available: boolean }) => s.available)
      .map((s: { time: string }) => s.time);
    // 09:00 + 2,5 ч. would run into 10:30; 10:30 is taken; 17:00 + 2,5 ч. ends after closing
    expect(free).toEqual(['13:00', '15:30']);
  });

  it('rejects an unknown service with 422', async () => {
    const { app } = makeApp();
    const res = await request(app).get(`/api/slots?date=${TOMORROW}&service=botox`);
    expect(res.status).toBe(422);
  });

  it.each([
    ['', 'invalid'],
    ['?date=2026-02-31', 'invalid'],
    [`?date=${TODAY}`, 'past'],
    [`?date=${NEXT_SUNDAY}`, 'closed'],
    ['?date=2027-06-01', 'too_far'],
    ['?date[]=x', 'invalid'],
  ])('rejects %s with 422', async (qs) => {
    const { app } = makeApp();
    const res = await request(app).get(`/api/slots${qs}`);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('invalid_date');
    expect(res.body.error.fields.date).toBeTruthy();
  });
});

describe('GET /api/slots/next', () => {
  it('returns the first free slot from tomorrow', async () => {
    const { app } = makeApp();
    const res = await request(app).get('/api/slots/next');
    expect(res.body).toEqual({ date: TOMORROW, time: '09:00' });
  });

  it('skips taken and overlapping slots (microblading 09:00–11:30 also blocks 10:30)', async () => {
    const { app } = makeApp({ bookingRateLimit: 100 });
    await request(app)
      .post('/api/bookings')
      .send(validBooking({ time: '09:00' }));
    const res = await request(app).get('/api/slots/next');
    expect(res.body).toEqual({ date: TOMORROW, time: '13:00' });
  });

  it('returns 404 when everything is booked', async () => {
    const { app, db } = makeApp();
    const spy = db.bookedBetween;
    db.bookedBetween = (from, to) => {
      const all: { date: string; time: string; service: string }[] = [];
      for (const r of spy(from, to)) all.push(r);
      // pretend every slot is taken
      const d = new Date(`${from}T00:00:00Z`);
      for (let i = 0; i < 70; i++) {
        const iso = new Date(d.getTime() + i * 86400000).toISOString().slice(0, 10);
        for (const t of ['09:00', '10:30', '13:00', '15:30', '17:00'])
          all.push({ date: iso, time: t, service: 'lash-lamination' });
      }
      return all;
    };
    const res = await request(app).get('/api/slots/next');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('no_slots');
  });
});

describe('POST /api/bookings', () => {
  it('creates a booking (201), normalises data and notifies the studio', async () => {
    const { app, db, notified } = makeApp();
    const res = await request(app).post('/api/bookings').send(validBooking());
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      status: 'pending',
      service: 'microblading',
      date: TOMORROW,
      time: '10:30',
    });
    expect(res.body.id).toMatch(/^[0-9a-f-]{36}$/);
    const [row] = db.listBookings();
    expect(row).toMatchObject({ phone: '+359888123456', name: 'Мария Иванова' });
    expect(notified).toEqual([res.body.id]);
  });

  it('does not log personal data', async () => {
    const { app, logs } = makeApp();
    await request(app).post('/api/bookings').send(validBooking());
    const all = logs.join('\n');
    expect(all).toContain('booking.created');
    expect(all).not.toContain('Мария');
    // The full number, not a fragment: a random id or timestamp in the log may contain "888".
    for (const phone of ['0888 123 456', '888123456']) expect(all).not.toContain(phone);
  });

  it('stores special characters safely (no SQL/HTML injection)', async () => {
    const { app, db } = makeApp();
    const message = `Robert'); DROP TABLE bookings;-- <img src=x onerror=alert(1)>`;
    const res = await request(app).post('/api/bookings').send(validBooking({ message }));
    expect(res.status).toBe(201);
    expect(db.listBookings()[0]!.message).toBe(message);
    expect(db.ping()).toBe(true);
  });

  it('returns 409 when the slot is already taken', async () => {
    const { app } = makeApp();
    expect((await request(app).post('/api/bookings').send(validBooking())).status).toBe(201);
    const res = await request(app)
      .post('/api/bookings')
      .send(validBooking({ name: 'Друга Клиентка' }));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('slot_taken');
    expect(res.body.error.fields.time).toBeTruthy();
  });

  it('returns 409 when the booking overlaps a longer procedure', async () => {
    const { app, db } = makeApp();
    expect(
      (
        await request(app)
          .post('/api/bookings')
          .send(validBooking({ time: '09:00' }))
      ).status,
    ).toBe(201);
    const res = await request(app)
      .post('/api/bookings')
      .send(validBooking({ time: '10:30', service: 'lash-lamination', name: 'Друга Клиентка' }));
    expect(res.status).toBe(409);
    expect(db.listBookings()).toHaveLength(1);
  });

  it('returns 409 when a long procedure would end after closing time', async () => {
    const { app } = makeApp();
    const res = await request(app)
      .post('/api/bookings')
      .send(validBooking({ time: '17:00', service: 'microblading' }));
    expect(res.status).toBe(409);
    const ok = await request(app)
      .post('/api/bookings')
      .send(validBooking({ time: '17:00', service: 'lash-lamination' }));
    expect(ok.status).toBe(201);
  });

  it('returns 422 with field errors for invalid input', async () => {
    const { app, db } = makeApp();
    const res = await request(app)
      .post('/api/bookings')
      .send(
        validBooking({
          name: '',
          phone: '123',
          service: 'x',
          date: NEXT_SUNDAY,
          time: '11:11',
          consent: false,
        }),
      );
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('validation_failed');
    expect(Object.keys(res.body.error.fields).sort()).toEqual([
      'consent',
      'date',
      'name',
      'phone',
      'service',
      'time',
    ]);
    expect(db.listBookings()).toHaveLength(0);
  });

  it.each([
    [TODAY, 'past'],
    ['2026-02-31', 'invalid'],
    ['2027-03-01', 'too_far'],
  ])('rejects date %s', async (date) => {
    const { app } = makeApp();
    const res = await request(app).post('/api/bookings').send(validBooking({ date }));
    expect(res.status).toBe(422);
    expect(res.body.error.fields.date).toBeTruthy();
  });

  it('returns 422 for an empty object', async () => {
    const { app } = makeApp();
    const res = await request(app).post('/api/bookings').send({});
    expect(res.status).toBe(422);
  });

  it('returns 400 for malformed JSON', async () => {
    const { app } = makeApp();
    const res = await request(app)
      .post('/api/bookings')
      .set('Content-Type', 'application/json')
      .send('{"name": ');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('invalid_json');
  });

  it('returns 400 for a JSON array body', async () => {
    const { app } = makeApp();
    const res = await request(app).post('/api/bookings').send([validBooking()]);
    expect(res.status).toBe(400);
  });

  it('returns 415 for non-JSON content types (basic CSRF protection)', async () => {
    const { app } = makeApp();
    const res = await request(app)
      .post('/api/bookings')
      .type('form')
      .send('name=Test&phone=0888123456');
    expect(res.status).toBe(415);
  });

  it('returns 413 for oversized payloads', async () => {
    const { app } = makeApp();
    const res = await request(app)
      .post('/api/bookings')
      .send(validBooking({ message: 'x'.repeat(20_000) }));
    expect(res.status).toBe(413);
  });

  it('silently accepts but does not store honeypot submissions', async () => {
    const { app, db, notified } = makeApp();
    const res = await request(app)
      .post('/api/bookings')
      .send(validBooking({ website: 'http://spam.example' }));
    expect(res.status).toBe(201);
    expect(res.body.id).toBeNull();
    expect(db.listBookings()).toHaveLength(0);
    expect(notified).toHaveLength(0);
  });

  it('maps other body-parser client errors to 4xx, not 500', async () => {
    const { app, logs } = makeApp();
    const res = await request(app)
      .post('/api/bookings')
      .set('Content-Type', 'application/json; charset=latin1')
      .send(JSON.stringify(validBooking()));
    expect(res.status).toBe(415);
    expect(res.body.error.code).toBe('bad_request');
    expect(logs.join()).not.toContain('request.failed');
  });

  it('does not count failed attempts (422/409) towards the rate limit', async () => {
    const { app } = makeApp({ bookingRateLimit: 2 });
    for (let i = 0; i < 5; i++) {
      expect(
        (
          await request(app)
            .post('/api/bookings')
            .send(validBooking({ phone: '1' }))
        ).status,
      ).toBe(422);
    }
    expect((await request(app).post('/api/bookings').send(validBooking())).status).toBe(201);
  });

  it('rate-limits repeated requests with 429', async () => {
    const { app } = makeApp({ bookingRateLimit: 2 });
    await request(app)
      .post('/api/bookings')
      .send(validBooking({ time: '09:00' }));
    await request(app)
      .post('/api/bookings')
      .send(validBooking({ time: '13:00' }));
    const res = await request(app)
      .post('/api/bookings')
      .send(validBooking({ time: '15:30' }));
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('rate_limited');
    expect(res.headers['ratelimit-policy'] ?? res.headers['ratelimit']).toBeDefined();
  });

  it('returns 500 with a generic message on unexpected errors', async () => {
    const { app, db, logs } = makeApp();
    db.createBooking = () => {
      throw new Error('disk full');
    };
    const res = await request(app).post('/api/bookings').send(validBooking());
    expect(res.status).toBe(500);
    expect(res.body.error.message).not.toContain('disk');
    expect(logs.join()).toContain('request.failed');
  });
});

describe('GET /api/bookings (admin)', () => {
  it('requires a valid bearer token', async () => {
    const { app } = makeApp({ adminToken: 'secret-token' });
    expect((await request(app).get('/api/bookings')).status).toBe(401);
    expect(
      (await request(app).get('/api/bookings').set('Authorization', 'Bearer wrong')).status,
    ).toBe(401);
  });

  it('is disabled when no admin token is configured', async () => {
    const { app } = makeApp({ adminToken: '' });
    const res = await request(app).get('/api/bookings').set('Authorization', 'Bearer ');
    expect(res.status).toBe(401);
  });

  it('lists bookings with a valid token', async () => {
    const { app } = makeApp({ adminToken: 'secret-token' });
    await request(app).post('/api/bookings').send(validBooking());
    const res = await request(app)
      .get('/api/bookings?limit=999')
      .set('Authorization', 'Bearer secret-token');
    expect(res.status).toBe(200);
    expect(res.body.bookings).toHaveLength(1);
    expect(res.body.limit).toBe(200);
  });
});

describe('unknown routes', () => {
  it('returns JSON 404 for unknown API routes', async () => {
    const { app } = makeApp();
    const res = await request(app).get('/api/nope');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('not_found');
  });
});

describe('static files', () => {
  it('caches only hashed files under /assets for a year, even if the deploy path contains "assets"', async () => {
    const { mkdtempSync, mkdirSync, writeFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const { tmpdir } = await import('node:os');
    const root = mkdtempSync(join(tmpdir(), 'assets-site-'));
    mkdirSync(join(root, 'assets'));
    writeFileSync(join(root, 'index.html'), '<!doctype html><title>x</title>');
    writeFileSync(join(root, '404.html'), '<!doctype html><title>404</title>');
    writeFileSync(join(root, 'assets', 'app-abc123.js'), 'console.log(1)');
    const { app } = makeApp({ staticDir: root });

    const html = await request(app).get('/');
    expect(html.status).toBe(200);
    expect(html.headers['cache-control']).toBe('public, max-age=300');

    const js = await request(app).get('/assets/app-abc123.js');
    expect(js.headers['cache-control']).toContain('immutable');

    const missing = await request(app).get('/nope');
    expect(missing.status).toBe(404);
    expect(missing.text).toContain('404');
  });
});
