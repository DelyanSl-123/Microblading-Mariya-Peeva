import { describe, expect, it, vi } from 'vitest';
import { createResendMailer } from '../src/lib/mailer.ts';
import { createLogger } from '../src/lib/logger.ts';
import type { BookingRow } from '../src/db.ts';

const booking: BookingRow = {
  id: 'b1',
  name: '<b>Мария</b>',
  phone: '+359888123456',
  service: 'microblading',
  date: '2026-12-03',
  time: '10:30',
  message: 'Здравей & благодаря',
  status: 'pending',
  created_at: '2026-12-02T08:00:00Z',
};
const cfg = { apiKey: 're_test', to: 'studio@example.com', from: 'site@example.com' };

describe('createResendMailer', () => {
  it('is a no-op when not configured', async () => {
    const fetchMock = vi.fn();
    await createResendMailer(
      { apiKey: '', to: '', from: '' },
      createLogger('error'),
      fetchMock,
    ).notifyNewBooking(booking);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('posts an escaped HTML e-mail to Resend', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }));
    const logs: string[] = [];
    await createResendMailer(
      cfg,
      createLogger('debug', (l) => logs.push(l)),
      fetchMock,
    ).notifyNewBooking(booking);
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://api.resend.com/emails');
    const body = JSON.parse(init.body);
    expect(body.to).toEqual(['studio@example.com']);
    expect(body.subject).toContain('Микроблейдинг');
    expect(body.html).toContain('&lt;b&gt;Мария&lt;/b&gt;');
    expect(body.html).toContain('Здравей &amp; благодаря');
    expect(logs.join()).toContain('booking.notified');
  });

  it('logs but does not throw when Resend fails', async () => {
    const logs: string[] = [];
    const logger = createLogger('debug', (l) => logs.push(l));
    const failing = vi.fn().mockResolvedValue(new Response('{}', { status: 500 }));
    await expect(
      createResendMailer(cfg, logger, failing).notifyNewBooking(booking),
    ).resolves.toBeUndefined();
    const throwing = vi.fn().mockRejectedValue(new TypeError('network'));
    await expect(
      createResendMailer(cfg, logger, throwing).notifyNewBooking(booking),
    ).resolves.toBeUndefined();
    expect(logs.join()).toContain('booking.notify_failed');
    expect(logs.join()).toContain('booking.notify_error');
    expect(logs.join()).not.toContain('Мария');
  });
});
