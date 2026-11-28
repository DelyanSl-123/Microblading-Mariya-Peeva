export interface ApiErrorBody {
  error: { code: string; message: string; fields?: Record<string, string> };
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public fields: Record<string, string> = {},
  ) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      ...init,
      headers: { Accept: 'application/json', ...(init?.headers ?? {}) },
    });
  } catch {
    throw new ApiError(0, 'network', 'Няма връзка със сървъра. Провери интернета и опитай отново.');
  }
  const body = (await res.json().catch(() => null)) as T | ApiErrorBody | null;
  if (!res.ok) {
    const err = (body as ApiErrorBody | null)?.error;
    throw new ApiError(
      res.status,
      err?.code ?? 'unknown',
      err?.message ?? 'Възникна грешка. Опитай отново.',
      err?.fields,
    );
  }
  return body as T;
}

export interface SlotsResponse {
  date: string;
  slots: { time: string; available: boolean }[];
}

export const api = {
  slots: (date: string, service = '') =>
    request<SlotsResponse>(
      `/api/slots?date=${encodeURIComponent(date)}${service ? `&service=${encodeURIComponent(service)}` : ''}`,
    ),
  nextSlot: (service = '') =>
    request<{ date: string; time: string }>(
      `/api/slots/next${service ? `?service=${encodeURIComponent(service)}` : ''}`,
    ),
  createBooking: (payload: Record<string, unknown>) =>
    request<{ id: string | null; status: string; date: string; time: string }>('/api/bookings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
};
