// @vitest-environment node
import { runInNewContext } from 'node:vm';
import { beforeEach, describe, expect, it } from 'vitest';
import { deliver, googleScript, parseGoogleLink, pingGoogle } from '../src/lib/google-script.ts';
import { deliveryFor, type Appointment, type Decision } from '../src/lib/appointments.ts';

const KEY = 'ab'.repeat(32);
const link = { url: 'https://script.google.com/macros/s/AKfycbxDemo12345/exec', secret: KEY };
const appt: Appointment = {
  id: 'a1',
  createdAt: '2026-12-29T10:00:00Z',
  startsAt: '2026-12-31T08:00:00Z',
  name: 'Ана Иванова',
  phone: '+359888123456',
  email: 'ana@test.bg',
  procedure: '',
  status: 'pending',
  seen: true,
  notified: false,
};

/** The script runs for real, against small stand-ins for the Google services. */
function fakeGoogle() {
  const events = new Map<string, { title: string; start: Date; end: Date }>();
  const mails: { to: string; subject: string }[] = [];
  const props = new Map<string, string>();
  const g = { events, mails, props, mailFails: false, fetch: null as unknown as typeof fetch };
  const eventOf = (id: string) => ({
    getId: () => id,
    deleteEvent: () => {
      if (!events.delete(id)) throw new Error('no such event');
    },
  });
  const calendar = {
    getName: () => 'Мария',
    createEvent: (title: string, start: Date, end: Date) => {
      const id = `ev${events.size + 1}@google.com`;
      events.set(id, { title, start, end });
      return eventOf(id);
    },
    getEventById: (id: string) => eventOf(id), // Google returns deleted events as well
    getEvents: () => [...events.keys()].map(eventOf),
  };
  const context: Record<string, unknown> = {
    CalendarApp: { getDefaultCalendar: () => calendar },
    MailApp: {
      getRemainingDailyQuota: () => 100,
      sendEmail: (m: { to: string; subject: string }) => {
        if (g.mailFails) throw new Error('quota');
        mails.push(m);
      },
    },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k: string) => props.get(k) ?? null,
        setProperty: (k: string, v: string) => props.set(k, v),
        deleteProperty: (k: string) => props.delete(k),
        getProperties: () => Object.fromEntries(props),
      }),
    },
    ContentService: {
      MimeType: { JSON: 'json' },
      createTextOutput: (text: string) => ({ text, setMimeType: () => ({ text }) }),
    },
  };
  runInNewContext(googleScript(KEY), context);
  g.fetch = (async (_url: string, init: RequestInit) => {
    const doPost = context.doPost as (e: object) => { text: string };
    return new Response(doPost({ postData: { contents: init.body } }).text);
  }) as unknown as typeof fetch;
  return g;
}

describe('the Google script', () => {
  let g: ReturnType<typeof fakeGoogle>;
  beforeEach(() => (g = fakeGoogle()));
  const send = (status: Decision) =>
    deliver(link, deliveryFor(appt, status, 'https://studio.bg/'), g.fetch);

  it('answers a check with the name of the calendar', async () =>
    expect(await pingGoogle(link, g.fetch)).toEqual({ calendar: 'Мария', mails: 100 }));

  it('refuses another key and sends nothing', async () => {
    await expect(
      deliver({ ...link, secret: 'cd'.repeat(32) }, deliveryFor(appt, 'confirmed', ''), g.fetch),
    ).rejects.toThrow(/Ключът/);
    expect(g.mails).toHaveLength(0);
  });

  it('confirmed: one event of an hour and one e-mail, also when it is sent twice', async () => {
    await send('confirmed');
    await send('confirmed');
    expect([...g.events.values()]).toHaveLength(1);
    const [ev] = [...g.events.values()];
    expect(ev!.title).toContain('Ана Иванова');
    expect(ev!.end.getTime() - ev!.start.getTime()).toBe(3_600_000);
    expect(g.mails.map((m) => m.to)).toEqual(['ana@test.bg']);
  });

  it('cancelled: the event goes away and a second e-mail is sent', async () => {
    await send('confirmed');
    await send('cancelled');
    expect(g.events.size).toBe(0);
    expect(g.mails).toHaveLength(2);
  });

  it('cancelled after the event was deleted by hand still sends the e-mail', async () => {
    await send('confirmed');
    g.events.clear();
    await send('cancelled');
    expect(g.mails).toHaveLength(2);
  });

  it('rejected: only an e-mail', async () => {
    await send('rejected');
    expect(g.events.size).toBe(0);
    expect(g.mails).toHaveLength(1);
  });

  it('a failed e-mail is reported and the next try does not double the event', async () => {
    g.mailFails = true;
    await expect(send('confirmed')).rejects.toThrow(/quota/);
    g.mailFails = false;
    await send('confirmed');
    expect(g.events.size).toBe(1);
    expect(g.mails).toHaveLength(1);
  });

  it('forgets what it sent more than 220 days ago', async () => {
    g.props.set('mail:old:confirmed', `${Date.now() - 221 * 86_400_000}|`);
    await send('confirmed');
    expect([...g.props.keys()].sort()).toEqual(['event:a1', 'mail:a1:confirmed']);
  });
});

it('a page that is not the script (sign-in, error) is explained', async () => {
  await expect(
    pingGoogle(link, (async () => new Response('<html>')) as typeof fetch),
  ).rejects.toThrow(/Anyone/);
});

it('parseGoogleLink takes only a complete answer', () => {
  expect(parseGoogleLink({ url: '', secret: KEY })).toEqual({ url: '', secret: KEY });
  expect(parseGoogleLink({ url: '', secret: "';alert(1)//" })).toBeNull();
  expect(parseGoogleLink(null)).toBeNull();
});
