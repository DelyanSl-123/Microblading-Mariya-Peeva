import { test as base, expect, type Page } from '@playwright/test';

/** Fails the test on any console error or uncaught page error. */
export const test = base.extend<{ consoleErrors: string[]; freeSlotsMock: void }>({
  // The home page reads the public calendar from Supabase; answer it with demo slots unless a
  // test routes it itself (routes added later take precedence).
  freeSlotsMock: [
    async ({ page }, use) => {
      await page.route(`${SUPABASE_URL}/rest/v1/rpc/free_slots`, (route) =>
        route.request().method() === 'OPTIONS'
          ? route.fulfill({ status: 204, headers: CORS })
          : route.fulfill({
              status: 200,
              headers: { ...CORS, 'content-type': 'application/json' },
              body: JSON.stringify(demoFreeSlots()),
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
// REST calls in the browser, so account flows are tested without a real project.

export const SUPABASE_URL = process.env.VITE_SUPABASE_URL || 'http://127.0.0.1:54321';
export const AUTH_STORAGE_KEY = 'mp-auth';

export interface MockUser {
  id: string;
  email: string;
  role: 'client' | 'admin';
  full_name: string;
  phone: string | null;
}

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
};

const b64url = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');

export function fakeJwt(user: MockUser): string {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url({
    sub: user.id,
    email: user.email,
    role: 'authenticated',
    aud: 'authenticated',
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
    created_at: '2026-11-30T10:00:00Z',
    updated_at: '2026-11-30T10:00:00Z',
  };
}

export function sessionFor(user: MockUser) {
  return {
    access_token: fakeJwt(user),
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    refresh_token: `refresh-${user.id}`,
    user: authUser(user),
  };
}

/** Stores a signed-in session before any page script runs. */
export async function signInAs(page: Page, user: MockUser) {
  await page.addInitScript(
    ([key, value]) => localStorage.setItem(key!, value!),
    [AUTH_STORAGE_KEY, JSON.stringify(sessionFor(user))],
  );
}

// ------------------------------------------------------------------------------ booking data

/** Studio-local (Europe/Sofia) today + `days`, as YYYY-MM-DD. */
export function studioDay(days: number): string {
  const d = new Date(Date.now() + days * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Sofia' }).format(d);
}

/** UTC ISO string of a Sofia wall-clock time (handles summer/winter time). */
export function sofiaIso(date: string, time: string): string {
  for (const offset of [2, 3]) {
    const guess = new Date(`${date}T${time}:00+0${offset}:00`);
    const local = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Sofia',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(guess);
    if (local === time) return guess.toISOString();
  }
  throw new Error(`cannot convert ${date} ${time}`);
}

export interface DemoSlot {
  slot_id: number;
  starts_at: string;
}

/** Free slots 2, 3, 6 and 10 days ahead at 09:00 / 13:00 / 15:30 (ids 101…). */
export function demoFreeSlots(): DemoSlot[] {
  const out: DemoSlot[] = [];
  let id = 101;
  for (const day of [2, 3, 6, 10])
    for (const time of ['09:00', '13:00', '15:30'])
      out.push({ slot_id: id++, starts_at: sofiaIso(studioDay(day), time) });
  return out;
}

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
  if (path.startsWith('/auth/v1/token')) return { status: 200, body: sessionFor(user) };
  if (path.startsWith('/auth/v1/user') && method === 'GET')
    return { status: 200, body: authUser(user) };
  if (path.startsWith('/auth/v1/user') && method === 'PUT')
    return { status: 200, body: authUser(user) };
  if (path.startsWith('/auth/v1/logout')) return { status: 204 };
  if (path.startsWith('/auth/v1/signup'))
    return { status: 200, body: { ...authUser(user), email_confirmed_at: null } };
  if (path.startsWith('/auth/v1/recover') || path.startsWith('/auth/v1/resend'))
    return { status: 200, body: {} };
  if (path.startsWith('/rest/v1/profiles') && method === 'GET')
    return {
      status: 200,
      body: { full_name: user.full_name, phone: user.phone, role: user.role },
    };
  if (path.startsWith('/rest/v1/profiles') && method === 'PATCH') return { status: 204 };
  if (path.startsWith('/rest/v1/rpc/free_slots')) return { status: 200, body: demoFreeSlots() };
  if (path.startsWith('/rest/v1/rpc/my_bookings')) return { status: 200, body: [] };
  if (path.startsWith('/rest/v1/rpc/admin_schedule')) return { status: 200, body: [] };
  if (path.startsWith('/rest/v1/rpc/admin_procedures')) return { status: 200, body: [] };
  if (path.startsWith('/rest/v1/rpc/admin_vouchers')) return { status: 200, body: [] };
  if (path.startsWith('/rest/v1/client_preferences') && method === 'GET')
    return { status: 200, body: [] };
  if (path.startsWith('/rest/v1/client_preferences') && method === 'POST') return { status: 201 };
  if (path.startsWith('/rest/v1/rpc/book_slot'))
    return { status: 200, body: { id: 1, status: 'pending' } };
  return { status: 404, body: { message: `unmocked ${method} ${path}` } };
}

/** Error body in the shape GoTrue returns, e.g. authError(400, 'invalid_credentials'). */
export const authError = (status: number, code: string) => ({
  status,
  body: { code: status, error_code: code, msg: code },
});
