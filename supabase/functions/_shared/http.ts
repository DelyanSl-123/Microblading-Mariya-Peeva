/** Small helpers for the Edge Functions (Deno): JSON responses and calls to the database. */

export function json(status: number, body: unknown, headers: HeadersInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...headers,
    },
  });
}

export const env = (name: string): string => Deno.env.get(name)?.trim() ?? '';

/** Structured log line without personal data. */
export function log(
  level: 'info' | 'warn' | 'error',
  event: string,
  data: Record<string, unknown> = {},
) {
  console[level](JSON.stringify({ level, event, ...data }));
}

export class RpcError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

/**
 * Calls a database function as service_role. SUPABASE_URL and the service key are provided to
 * every Edge Function by Supabase; they never reach the browser.
 */
export async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const url = env('SUPABASE_URL');
  const key = env('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) throw new RpcError('server_not_configured', 500);
  const headers: Record<string, string> = {
    apikey: key,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  // Legacy JWT keys also go in Authorization; new sb_secret_ keys only in apikey.
  if (key.split('.').length === 3) headers.Authorization = `Bearer ${key}`;
  const res = await fetch(`${url}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(args),
  });
  const text = await res.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    // keep null
  }
  if (!res.ok) {
    const message = (body as { message?: string } | null)?.message ?? `http_${res.status}`;
    throw new RpcError(message, res.status);
  }
  return body as T;
}
