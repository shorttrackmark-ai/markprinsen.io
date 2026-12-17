export class ApiError extends Error {
  constructor(public status: number, public code: string, public data: Record<string, unknown> = {}) { super(code); }
  get errors(): Record<string, string> { return (this.data.errors as Record<string, string>) || {}; }
  get problems(): string[] { return (this.data.problems as string[]) || []; }
}

let onSignedOut: () => void = () => {};
export const setSignedOutHandler = (fn: () => void) => { onSignedOut = fn; };

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const init: RequestInit = { method, headers: { 'x-ordovia': '1' }, credentials: 'same-origin' };
  if (body !== undefined) { (init.headers as Record<string, string>)['content-type'] = 'application/json'; init.body = JSON.stringify(body); }
  let res: Response;
  try { res = await fetch('/api' + path, init); } catch { throw new ApiError(0, 'offline'); }
  const data = (res.headers.get('content-type') || '').includes('json') ? await res.json() : null;
  if (res.status === 401 && !path.startsWith('/auth/')) onSignedOut();
  if (!res.ok) throw new ApiError(res.status, data?.error || 'server', data || {});
  return data as T;
}

export const api = {
  get: <T = any>(p: string) => call<T>('GET', p),
  post: <T = any>(p: string, b: unknown = {}) => call<T>('POST', p, b),
  put: <T = any>(p: string, b: unknown = {}) => call<T>('PUT', p, b),
  del: <T = any>(p: string) => call<T>('DELETE', p),
};
