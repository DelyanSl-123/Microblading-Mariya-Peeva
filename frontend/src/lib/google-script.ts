/**
 * The admin's own Google account sends the e-mails and keeps the calendar: a small Google Apps
 * Script, published as a web app from that account (free, no domain and no server needed).
 * The admin page shows the script with its key, keeps the address of the web app and calls it
 * after every decision. See docs/supabase.md.
 */
import type { Delivery } from './appointments.ts';

export interface GoogleLink {
  url: string;
  secret: string;
}

export function parseGoogleLink(data: unknown): GoogleLink | null {
  const r = data as { url?: unknown; secret?: unknown } | null;
  if (typeof r?.url !== 'string' || typeof r.secret !== 'string') return null;
  return /^[0-9a-f]{64}$/.test(r.secret) ? { url: r.url, secret: r.secret } : null;
}

/**
 * Doing the same thing twice is safe: the script remembers which e-mails it sent and which event
 * belongs to an appointment, so a second try after a lost connection sends nothing again.
 */
const SCRIPT = String.raw`// Mariya Peeva PMU Studio: имейли до клиентките и записи в Google календара.
// Ключът е таен. Не споделяй този текст с никого.
const KEY = '__KEY__';
const KEEP_DAYS = 220;

function doGet() {
  return ContentService.createTextOutput('OK');
}

function doPost(e) {
  try {
    const p = JSON.parse(e.postData.contents);
    if (p.key !== KEY) return reply_({ ok: false, error: 'bad_key' });
    const calendar = CalendarApp.getDefaultCalendar();
    if (p.action === 'ping')
      return reply_({ ok: true, calendar: calendar.getName(), mails: MailApp.getRemainingDailyQuota() });
    if (p.action !== 'deliver') return reply_({ ok: false, error: 'bad_action' });

    const lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      const store = PropertiesService.getScriptProperties();
      forgetOld_(store);
      updateCalendar_(calendar, store, p);
      sendMail_(store, p);
    } finally {
      lock.releaseLock();
    }
    return reply_({ ok: true });
  } catch (err) {
    return reply_({ ok: false, error: 'failed', detail: String(err).slice(0, 300) });
  }
}

function updateCalendar_(calendar, store, p) {
  const name = 'event:' + p.id;
  const saved = store.getProperty(name);
  const start = new Date(p.start);
  const end = new Date(p.end);
  if (p.event) {
    if (saved) return;
    const event = calendar.createEvent(p.event.title, start, end, {
      description: p.event.description,
      location: p.event.location,
    });
    store.setProperty(name, Date.now() + '|' + event.getId());
    return;
  }
  if (!saved) return;
  const id = saved.slice(saved.indexOf('|') + 1);
  const event = calendar.getEventById(id);
  if (event) {
    try {
      event.deleteEvent();
    } catch (err) {
      // Already deleted by hand is fine; anything else is not.
      if (calendar.getEvents(start, end).some((x) => x.getId() === id)) throw err;
    }
  }
  store.deleteProperty(name);
}

function sendMail_(store, p) {
  const name = 'mail:' + p.id + ':' + p.status;
  if (store.getProperty(name)) return;
  MailApp.sendEmail({
    to: p.mail.to,
    subject: p.mail.subject,
    body: p.mail.text,
    htmlBody: p.mail.html,
    name: 'Mariya Peeva PMU Studio',
  });
  store.setProperty(name, Date.now() + '|');
}

function forgetOld_(store) {
  const limit = Date.now() - KEEP_DAYS * 24 * 60 * 60 * 1000;
  const all = store.getProperties();
  Object.keys(all).forEach((k) => {
    if (/^(event|mail):/.test(k) && Number(all[k].split('|')[0]) < limit) store.deleteProperty(k);
  });
}

function reply_(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}
`;

export const googleScript = (secret: string): string => SCRIPT.replace('__KEY__', secret);

export class GoogleError extends Error {}

const UNREACHABLE =
  'Google скриптът не отговаря. Провери интернета и дали при публикуването е избрано „Who has access: Anyone“.';

interface Answer {
  ok?: boolean;
  error?: string;
  detail?: string;
  calendar?: string;
  mails?: number;
}

async function call(link: GoogleLink, body: object, fetchImpl: typeof fetch): Promise<Answer> {
  let answer: Answer | null;
  try {
    // text/plain: a "simple" request, because Apps Script cannot answer a CORS preflight.
    const res = await fetchImpl(link.url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ key: link.secret, ...body }),
      credentials: 'omit',
      signal: AbortSignal.timeout(60_000),
    });
    answer = (await res.json()) as Answer | null;
  } catch {
    // An error or sign-in page of Google is HTML without CORS headers: it ends up here as well.
    throw new GoogleError(UNREACHABLE);
  }
  if (answer?.ok === true) return answer;
  if (answer?.error === 'bad_key')
    throw new GoogleError(
      'Ключът в Google скрипта е друг. Копирай скрипта отново и публикувай нова версия.',
    );
  throw new GoogleError(
    `Google върна грешка${answer?.detail ? `: ${answer.detail}` : ''}. Опитай отново след малко.`,
  );
}

type Fetch = typeof fetch;
const browserFetch: Fetch = (...args) => fetch(...args);

export async function pingGoogle(link: GoogleLink, fetchImpl: Fetch = browserFetch) {
  const a = await call(link, { action: 'ping' }, fetchImpl);
  return { calendar: a.calendar ?? '', mails: a.mails ?? 0 };
}

export async function deliver(
  link: GoogleLink,
  delivery: Delivery,
  fetchImpl: Fetch = browserFetch,
): Promise<void> {
  await call(link, { action: 'deliver', ...delivery }, fetchImpl);
}
