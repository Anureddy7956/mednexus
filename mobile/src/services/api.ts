/**
 * Client for the MedNexus backend. The app only knows the public API URL and the
 * signed-in user's token. All AI keys stay on the server.
 */
export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? '').replace(/\/$/, '');

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public code = 'error',
  ) {
    super(message);
  }
}

let token: string | null = null;
let onUnauthorized: (() => void) | null = null;

export const setApiToken = (t: string | null) => {
  token = t;
};
export const setUnauthorizedHandler = (fn: () => void) => {
  onUnauthorized = fn;
};
export const authHeaders = (): Record<string, string> => (token ? { Authorization: `Bearer ${token}` } : {});

async function handle<T>(res: Response): Promise<T> {
  if (res.status === 204) return undefined as T;
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401) onUnauthorized?.();
    throw new ApiError(body.message ?? `Request failed (${res.status})`, res.status, body.error);
  }
  return body as T;
}

async function send<T>(method: string, path: string, body?: unknown, timeoutMs = 20000): Promise<T> {
  if (!API_URL) throw new ApiError('Server address not set. Add EXPO_PUBLIC_API_URL to mobile/.env', 0, 'config');
  try {
    const res = await fetch(`${API_URL}${path}`, {
      method,
      headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...authHeaders() },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
    return await handle<T>(res);
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError('Cannot reach MedNexus. Check your internet connection.', 0, 'network');
  }
}

export const api = {
  get: <T>(path: string) => send<T>('GET', path),
  post: <T>(path: string, body: unknown = {}, timeoutMs?: number) => send<T>('POST', path, body, timeoutMs),
  patch: <T>(path: string, body: unknown) => send<T>('PATCH', path, body),
  put: <T>(path: string, body: unknown) => send<T>('PUT', path, body),
  del: <T>(path: string) => send<T>('DELETE', path),

  /** Multipart upload of a local file (photo or voice recording). */
  async upload<T>(path: string, file: { uri: string; name: string; type: string }, fields: Record<string, string> = {}): Promise<T> {
    if (!API_URL) throw new ApiError('Server address not set', 0, 'config');
    const fd = new FormData();
    if (file.uri.startsWith('blob:') || file.uri.startsWith('data:')) {
      fd.append('file', await (await fetch(file.uri)).blob(), file.name); // web
    } else {
      fd.append('file', file as unknown as Blob); // React Native file descriptor
    }
    for (const [k, v] of Object.entries(fields)) fd.append(k, v);
    try {
      const res = await fetch(`${API_URL}${path}`, { method: 'POST', headers: authHeaders(), body: fd, signal: AbortSignal.timeout(90000) });
      return await handle<T>(res);
    } catch (e) {
      if (e instanceof ApiError) throw e;
      throw new ApiError('Upload failed. Check your internet connection.', 0, 'network');
    }
  },
};

/** Image URLs from the API are either signed S3 URLs (absolute) or authenticated local paths. */
export const imageSource = (url: string) => (url.startsWith('http') ? { uri: url } : { uri: `${API_URL}${url}`, headers: authHeaders() });

export const qs = (params: Record<string, string | undefined>) => {
  const p = Object.entries(params).filter(([, v]) => v);
  return p.length ? `?${p.map(([k, v]) => `${k}=${encodeURIComponent(v!)}`).join('&')}` : '';
};
