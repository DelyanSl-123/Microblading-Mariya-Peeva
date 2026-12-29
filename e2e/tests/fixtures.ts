import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test as base, expect, type Page } from '@playwright/test';

/** Fails the test on any console error or uncaught page error. */
export const test = base.extend<{
  consoleErrors: string[];
  workDaysMock: void;
  siteContentMock: void;
}>({
  // The home page asks Supabase for the admin's latest content. By default the request fails,
  // so the page keeps what the build rendered (the built-in content); tests route it themselves.
  siteContentMock: [
    async ({ page }, use) => {
      await page.route(`${SUPABASE_URL}/rest/v1/rpc/site_content`, (route) =>
        route.request().method() === 'OPTIONS'
          ? route.fulfill({ status: 204, headers: CORS })
          : route.fulfill({
              status: 503,
              headers: { ...CORS, 'content-type': 'application/json' },
              body: '{"message":"unavailable"}',
            }),
      );
      await use();
    },
    { auto: true },
  ],
  // The home page reads the free hours from Supabase; answer with demo days unless a test
  // routes it itself (routes added later take precedence).
  workDaysMock: [
    async ({ page }, use) => {
      await page.route(`${SUPABASE_URL}/rest/v1/rpc/list_open_hours`, (route) =>
        route.request().method() === 'OPTIONS'
          ? route.fulfill({ status: 204, headers: CORS })
          : route.fulfill({
              status: 200,
              headers: { ...CORS, 'content-type': 'application/json' },
              body: JSON.stringify(demoOpenHours()),
            }),
      );
      await use();
    },
    { auto: true },
  ],
  consoleErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on('console', (m) => {
        // HTTP 4xx responses are expected in negative tests; only real JS errors fail the test.
        if (m.type() === 'error' && !m.text().startsWith('Failed to load resource'))
          errors.push(m.text());
      });
      page.on('pageerror', (e) => errors.push(e.message));
      await use(errors);
      expect(errors, 'no console errors').toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };

export const isMobile = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768;

export async function expectNoHorizontalScroll(page: Page) {
  const { scroll, client } = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(scroll).toBeLessThanOrEqual(client);
}

// ------------------------------------------------------------------------------ Supabase mock
// The E2E build points the frontend at a fake Supabase URL; these helpers answer its Auth and
// REST calls in the browser, so the admin flows are tested without a real project.

export const SUPABASE_URL = process.env.VITE_SUPABASE_URL || 'http://127.0.0.1:54321';
export const AUTH_STORAGE_KEY = 'mp-auth';

export interface MockUser {
  id: string;
  email: string;
  role: 'client' | 'admin';
  full_name: string;
  phone: string | null;
  /** Google Authenticator set up (a verified TOTP factor). */
  mfa?: boolean;
}

export type Aal = 'aal1' | 'aal2';

/** The code the mocked Supabase accepts; any other 6 digits are "wrong". */
export const GOOD_CODE = '123456';
export const DEMO_SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
const DEMO_QR_SVG = readFileSync(resolve(__dirname, 'demo-qr.svg'), 'utf8');

export const CLIENT: MockUser = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'ana@test.bg',
  role: 'client',
  full_name: 'Ана Иванова',
  phone: '0888123456',
};

export const ADMIN: MockUser = {
  id: '33333333-3333-4333-8333-333333333333',
  email: 'maria@test.bg',
  role: 'admin',
  full_name: 'Мария Пеева',
  phone: null,
  mfa: true,
};

/** The admin before Google Authenticator is set up. */
export const ADMIN_NO_MFA: MockUser = { ...ADMIN, mfa: false };

const b64url = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');

export function fakeJwt(user: MockUser, aal: Aal = 'aal2'): string {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url({
    sub: user.id,
    email: user.email,
    role: 'authenticated',
    aud: 'authenticated',
    aal,
    exp,
  })}.c2lnbmF0dXJl`;
}

export function authUser(user: MockUser) {
  return {
    id: user.id,
    aud: 'authenticated',
    role: 'authenticated',
    email: user.email,
    email_confirmed_at: '2026-11-30T10:00:00Z',
    app_metadata: { provider: 'email', providers: ['email'] },
    user_metadata: { full_name: user.full_name },
    identities: [],
    factors: user.mfa
      ? [
          {
            id: 'factor-1',
            friendly_name: 'Телефон 01.12.2026 10:00:00',
            factor_type: 'totp',
            status: 'verified',
            created_at: '2026-12-01T10:00:00Z',
            updated_at: '2026-12-01T10:00:00Z',
          },
        ]
      : [],
    created_at: '2026-11-30T10:00:00Z',
    updated_at: '2026-11-30T10:00:00Z',
  };
}

export function sessionFor(user: MockUser, aal: Aal = 'aal2') {
  return {
    access_token: fakeJwt(user, aal),
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    refresh_token: `refresh-${user.id}`,
    user: authUser(user),
  };
}

/** Stores a signed-in session before any page script runs. */
export async function signInAs(page: Page, user: MockUser, aal: Aal = 'aal2') {
  await page.addInitScript(
    ([key, value]) => localStorage.setItem(key!, value!),
    [AUTH_STORAGE_KEY, JSON.stringify(sessionFor(user, aal))],
  );
}

// ------------------------------------------------------------------------------ work days

/** Studio-local (Europe/Sofia) today + `days`, as YYYY-MM-DD. */
export function studioDay(days: number): string {
  const d = new Date(Date.now() + days * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Sofia' }).format(d);
}

/** Demo work days: 1, 2, 3, 6, 8 and 10 days ahead. */
export function demoWorkDays(): string[] {
  return [1, 2, 3, 6, 8, 10].map(studioDay);
}

/** Free hours of the demo work days; the third one is full. */
export function demoOpenHours(): { day: string; hours: number[] }[] {
  return demoWorkDays().map((day, i) => ({ day, hours: i === 2 ? [] : [10, 11, 14, 18] }));
}

/** What the admin sees: the same days with all open hours; 12:00 on the first one is booked. */
export function demoWorkHours(): { day: string; hours: number[]; booked: number[] }[] {
  return demoWorkDays().map((day, i) => ({
    day,
    hours: [10, 11, 12, 14, 18],
    booked: i === 0 ? [12] : [],
  }));
}

export const GOOGLE_KEY = 'ab'.repeat(32);

/** PostgREST error body as returned for a RAISE in a database function. */
export const dbError = (status: number, message: string, code = 'P0001') => ({
  status,
  body: { code, message, details: null, hint: null },
});

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
  'access-control-expose-headers': '*',
};

export interface SupabaseCall {
  method: string;
  path: string;
  body: Record<string, unknown> | null;
}

type Handler = (call: SupabaseCall) => { status: number; body?: unknown } | undefined;

/**
 * Routes every request to the fake Supabase URL. `handler` may answer a call; otherwise the
 * defaults below are used (signed-in user = `user`). Returns the list of calls for assertions.
 */
export async function mockSupabase(
  page: Page,
  { user = CLIENT, handler }: { user?: MockUser; handler?: Handler } = {},
): Promise<SupabaseCall[]> {
  const calls: SupabaseCall[] = [];
  await page.route(`${SUPABASE_URL}/**`, async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const url = new URL(req.url());
    let body: Record<string, unknown> | null = null;
    try {
      body = req.postDataJSON();
    } catch {
      body = null;
    }
    const call = { method: req.method(), path: `${url.pathname}${url.search}`, body };
    calls.push(call);

    // Public Storage files (uploaded photos): any small image will do.
    if (url.pathname.startsWith('/storage/v1/object/public/'))
      return route.fulfill({
        status: 200,
        headers: CORS,
        contentType: 'image/png',
        body: DEMO_PNG,
      });

    const custom = handler?.(call);
    const answer = custom ?? defaultAnswer(call, user);
    return route.fulfill({
      status: answer.status,
      headers: { ...CORS, 'content-type': 'application/json' },
      body: answer.body === undefined ? '' : JSON.stringify(answer.body),
    });
  });
  return calls;
}

function defaultAnswer(call: SupabaseCall, user: MockUser): { status: number; body?: unknown } {
  const { method, path } = call;
  // Password sign-in gives aal1; the code (verify) brings the session to aal2.
  if (path.startsWith('/auth/v1/token?grant_type=password'))
    return { status: 200, body: sessionFor(user, 'aal1') };
  if (path.startsWith('/auth/v1/token')) return { status: 200, body: sessionFor(user) };
  if (path === '/auth/v1/factors' && method === 'POST')
    return {
      status: 200,
      body: {
        id: 'factor-new',
        type: 'totp',
        friendly_name: call.body?.friendly_name,
        totp: {
          qr_code: DEMO_QR_SVG,
          secret: DEMO_SECRET,
          uri: `otpauth://totp/Mariya%20Peeva%20PMU:${user.email}?secret=${DEMO_SECRET}`,
        },
      },
    };
  if (/^\/auth\/v1\/factors\/[\w-]+\/challenge$/.test(path))
    return {
      status: 200,
      body: { id: 'challenge-1', type: 'totp', expires_at: Math.floor(Date.now() / 1000) + 300 },
    };
  if (/^\/auth\/v1\/factors\/[\w-]+\/verify$/.test(path))
    return call.body?.code === GOOD_CODE
      ? { status: 200, body: sessionFor(user, 'aal2') }
      : authError(422, 'mfa_verification_failed');
  if (path.startsWith('/auth/v1/factors/') && method === 'DELETE')
    return { status: 200, body: { id: path.split('/').pop() } };
  if (path.startsWith('/auth/v1/user') && method === 'GET')
    return { status: 200, body: authUser(user) };
  if (path.startsWith('/auth/v1/user') && method === 'PUT')
    return { status: 200, body: authUser(user) };
  if (path.startsWith('/auth/v1/logout')) return { status: 204 };
  if (path.startsWith('/auth/v1/recover')) return { status: 200, body: {} };
  if (path.startsWith('/rest/v1/profiles') && method === 'GET')
    return {
      status: 200,
      body: { full_name: user.full_name, phone: user.phone, role: user.role },
    };
  if (path.startsWith('/rest/v1/rpc/list_open_hours'))
    return { status: 200, body: demoOpenHours() };
  if (path.startsWith('/rest/v1/rpc/admin_work_hours'))
    return { status: 200, body: demoWorkHours() };
  if (path.startsWith('/rest/v1/rpc/admin_list_appointments')) return { status: 200, body: [] };
  if (path.startsWith('/rest/v1/rpc/admin_mark_appointments_seen')) return { status: 204 };
  if (path.startsWith('/rest/v1/rpc/admin_google_link'))
    return { status: 200, body: { url: '', secret: GOOGLE_KEY } };
  if (path.startsWith('/rest/v1/rpc/site_content')) return { status: 200, body: demoContent() };
  if (path.startsWith('/rest/v1/rpc/admin_save_')) return { status: 204 };
  if (path.startsWith('/rest/v1/rpc/admin_update_photo')) return { status: 204 };
  if (path.startsWith('/rest/v1/rpc/admin_order_photos')) return { status: 204 };
  if (path.startsWith('/rest/v1/rpc/admin_add_photo')) return { status: 200, body: 101 };
  if (path.startsWith('/rest/v1/rpc/admin_delete_photo')) {
    const photo = demoContent().photos.find((p) => p.id === call.body?.p_id);
    return { status: 200, body: photo?.path ?? 'uploads/00000000000000000000000000000000' };
  }
  if (path.startsWith('/storage/v1/object/site-photos/') && method === 'POST')
    return { status: 200, body: { Key: path.slice('/storage/v1/object/'.length), Id: 'x' } };
  if (path.startsWith('/storage/v1/object/site-photos') && method === 'DELETE')
    return { status: 200, body: [] };
  if (path.startsWith('/rest/v1/rpc/admin_list_consultations')) return { status: 200, body: [] };
  if (path.startsWith('/rest/v1/rpc/admin_list_history'))
    return { status: 200, body: demoHistory() };
  if (path.startsWith('/rest/v1/rpc/admin_history_entry')) {
    const entry = demoHistoryEntry(Number(call.body?.p_id));
    return entry ? { status: 200, body: entry } : dbError(404, 'not_found', 'P0002');
  }
  if (path.startsWith('/rest/v1/rpc/admin_restore_history')) {
    const item = demoHistory().find((h) => h.id === Number(call.body?.p_id));
    return item ? { status: 200, body: item.section } : dbError(404, 'not_found', 'P0002');
  }
  if (path.startsWith('/rest/v1/rpc/admin_set_work_hours')) return { status: 204 };
  return { status: 404, body: { message: `unmocked ${method} ${path}` } };
}

/** Error body in the shape GoTrue returns, e.g. authError(400, 'invalid_credentials'). */
export const authError = (status: number, code: string) => ({
  status,
  body: { code: status, error_code: code, msg: code },
});

// ------------------------------------------------------------------------------ site content

/** A 1×1 PNG served for uploaded photos. */
export const DEMO_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==',
  'base64',
);

export const DEMO_UPLOAD = 'uploads/0123456789abcdef0123456789abcdef';

/** What public.site_content() returns in the admin tests. */
export function demoContent() {
  return {
    hero: {
      line1: '[serif][b]Микроблейдинг и микропигментация на вежди[/b][/serif]',
      line2: '[accent]Не за да бъдеш различна, а за да бъдеш себе си![/accent]',
      ctaMain: 'Запиши час',
      ctaAlt: 'Процедури',
      yearsLabel: 'години опит',
    },
    sections: ['results', 'reviews', 'marquee', 'about', 'faq', 'booking'],
    titles: {} as Record<string, string>,
    reviews: [
      { author: 'Ана Петрова', rating: 5, date: '2026-11-20', text: 'Прекрасни вежди!' },
      { author: 'Бети', rating: 4, date: '2026-10-01', text: 'Много съм доволна.' },
    ],
    photos: [
      { id: 1, path: 'builtin/ba-01', alt: 'Вежди преди и след – резултат 1' },
      { id: 2, path: 'builtin/ba-02', alt: 'Вежди преди и след – резултат 2' },
      { id: 3, path: DEMO_UPLOAD, alt: 'Качена снимка' },
    ],
    prices: [
      {
        title: 'Перманентен грим',
        category: 'brows',
        items: [
          { name: 'PhiBrows микроблейдинг', price: '249 €', procedure: 'mikrobleyding' },
          { name: 'Ретуш', price: '79 €', procedure: 'retush' },
        ],
      },
      {
        title: 'Процедури за мигли',
        category: 'lashes',
        items: [
          {
            name: 'Ламиниране + боядисване',
            price: '59 €',
            procedure: 'laminirane-na-migli',
            description: 'Повдигнати мигли до 8 седмици.\nБез удължаване.',
          },
        ],
      },
    ],
    // separate from the prices (client, 14 Dec); the same names, so the pages match up
    procedures: [
      { name: 'PhiBrows микроблейдинг', category: 'brows', slug: 'mikrobleyding' },
      { name: 'Ретуш', category: 'brows', slug: 'retush', sectionOf: ['mikrobleyding'] },
      { name: 'Ламиниране + боядисване', category: 'lashes', slug: 'laminirane-na-migli' },
    ] as {
      name: string;
      category: string;
      slug?: string;
      sectionOf?: string[];
      photoAlts?: Record<string, string>;
      bold?: boolean;
      pageTitle?: string;
      price?: string;
      duration?: string;
      lasting?: string;
      details?: string;
      cover?: string;
      photos?: string[];
      blocks?: { title?: string; text: string; collapse?: boolean; accent?: boolean }[];
    }[],
    about: {
      quote: '„Естествената красота е най-хубава.“',
      intro: '',
      points: [{ title: 'Индивидуален подход', text: 'Форма и нюанс според чертите ти' }],
    },
    faq: [
      { question: 'Боли ли процедурата?', answer: 'Почти не – използвам локален анестетик.' },
      { question: 'Колко трае ефектът?', answer: 'Между 12 и 24 месеца.' },
    ],
  };
}

// ------------------------------------------------------------------------------ history

/** History of changes, newest first (admin_list_history). */
export function demoHistory() {
  return [
    { id: 41, section: 'prices', changedAt: '2026-12-16T06:19:59Z', by: 'maria@test.bg' },
    { id: 40, section: 'procedures', changedAt: '2026-12-14T19:05:00Z', by: 'maria@test.bg' },
    { id: 39, section: 'faq', changedAt: '2026-12-13T08:00:00Z', by: null },
  ];
}

const demoProcedure = (over: Record<string, unknown> = {}) => ({
  id: 2,
  name: 'Hairstroke',
  category: 'brows',
  bold: false,
  details: 'Машинна техника „косъм по косъм“.',
  cover: 'uploads/0123456789abcdef0123456789abcdef',
  photos: ['uploads/1123456789abcdef0123456789abcdef', 'uploads/2123456789abcdef0123456789abcdef'],
  blocks: [{ title: 'Трайност', text: '1–2 години' }],
  position: 2,
  ...over,
});

/** admin_history_entry: the state before and after a change. */
export function demoHistoryEntry(id: number) {
  const item = demoHistory().find((h) => h.id === id);
  if (!item) return null;
  const states: Record<string, { before: unknown; after: unknown }> = {
    prices: {
      before: {
        price_groups: [{ id: 1, title: 'Вежди', category: 'brows', position: 1 }],
        price_items: [
          {
            id: 1,
            group_id: 1,
            name: 'Микроблейдинг',
            price: '249 €',
            description: '',
            bold: true,
            position: 1,
          },
        ],
      },
      after: {
        price_groups: [{ id: 5, title: 'Перманентен грим', category: 'brows', position: 1 }],
        price_items: [
          {
            id: 9,
            group_id: 5,
            name: 'Микроблейдинг',
            price: '249 €',
            description: 'Ръчна техника',
            bold: true,
            position: 1,
          },
        ],
      },
    },
    procedures: {
      before: { procedures: [demoProcedure()] },
      after: { procedures: [demoProcedure({ details: '', photos: [], blocks: [] })] },
    },
    faq: {
      before: { faq_items: [{ id: 1, question: 'Боли ли?', answer: 'Почти не.', position: 1 }] },
      after: { faq_items: [] },
    },
  };
  return { ...item, ...states[item.section] };
}
