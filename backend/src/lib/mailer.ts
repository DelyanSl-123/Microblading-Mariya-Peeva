import type { Logger } from './logger.ts';
import type { BookingRow } from '../db.ts';
import { findService } from './services.ts';

export interface Mailer {
  notifyNewBooking(booking: BookingRow): Promise<void>;
}

const escapeHtml = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );

/**
 * Sends a notification to the studio via the Resend HTTP API.
 * Disabled (no-op) when the API key or addresses are not configured.
 * Failures are logged and never break the booking request.
 */
export function createResendMailer(
  cfg: { apiKey: string; to: string; from: string },
  logger: Logger,
  fetchImpl: typeof fetch = fetch,
): Mailer {
  const enabled = Boolean(cfg.apiKey && cfg.to && cfg.from);
  return {
    async notifyNewBooking(b) {
      if (!enabled) return;
      const service = findService(b.service)?.name ?? b.service;
      const html = `<h2>Нова заявка за час</h2>
<p><b>Име:</b> ${escapeHtml(b.name)}<br><b>Телефон:</b> ${escapeHtml(b.phone)}<br>
<b>Услуга:</b> ${escapeHtml(service)}<br><b>Дата и час:</b> ${b.date} ${b.time}</p>
${b.message ? `<p><b>Съобщение:</b> ${escapeHtml(b.message)}</p>` : ''}`;
      try {
        const res = await fetchImpl('https://api.resend.com/emails', {
          method: 'POST',
          headers: { Authorization: `Bearer ${cfg.apiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            from: cfg.from,
            to: [cfg.to],
            subject: `Нова заявка: ${service}, ${b.date} ${b.time}`,
            html,
          }),
          signal: AbortSignal.timeout(5000),
        });
        if (!res.ok) logger.warn('booking.notify_failed', { bookingId: b.id, status: res.status });
        else logger.info('booking.notified', { bookingId: b.id });
      } catch (err) {
        logger.warn('booking.notify_error', { bookingId: b.id, error: (err as Error).name });
      }
    },
  };
}
