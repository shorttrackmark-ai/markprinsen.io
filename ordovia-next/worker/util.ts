// Small helpers for the Worker and the Durable Objects.
import { sha256 } from '../shared/audit';

export class HttpError extends Error {
  constructor(public status: number, message: string, public extra?: Record<string, unknown>) { super(message); }
}
export const now = () => new Date().toISOString().slice(0, 19).replace('T', ' ');
export const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers } });
export const parse = <T>(s: unknown, fb: T): T => { try { return s == null ? fb : JSON.parse(String(s)); } catch { return fb; } };

// ---------------------------------------------------------------- SQLite inside a Durable Object
type Bind = string | number | null | ArrayBuffer;
export class Sql {
  constructor(private storage: DurableObjectStorage) {}
  all<T = Record<string, unknown>>(q: string, ...b: unknown[]): T[] { return this.storage.sql.exec(q, ...(b.map(norm) as Bind[])).toArray() as T[]; }
  one<T = Record<string, unknown>>(q: string, ...b: unknown[]): T | null { return (this.all<T>(q, ...b)[0] ?? null); }
  value<T = unknown>(q: string, ...b: unknown[]): T | null { const r = this.one(q, ...b); return r ? (Object.values(r)[0] as T) : null; }
  run(q: string, ...b: unknown[]): number { const c = this.storage.sql.exec(q, ...(b.map(norm) as Bind[])); c.toArray(); return c.rowsWritten; }
  /** INSERT … RETURNING id */
  insert(q: string, ...b: unknown[]): number { return Number(this.one<{ id: number }>(q + ' RETURNING id', ...b)!.id); }
  /** Everything inside fn commits together, or not at all. */
  tx<T>(fn: () => T): T { return this.storage.transactionSync(fn); }
  exec(script: string) { this.storage.sql.exec(script); }
}
const norm = (v: unknown) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v !== null && typeof v === 'object' && !(v instanceof ArrayBuffer) ? JSON.stringify(v) : v);

// ---------------------------------------------------------------- secrets
const enc = new TextEncoder();
const b64 = (u: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(u)));
const unb64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
export const b64u = (u: ArrayBuffer | Uint8Array) => b64(u).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const fromB64u = (s: string) => unb64(s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '='));
export const randomToken = (bytes = 32) => [...crypto.getRandomValues(new Uint8Array(bytes))].map(b => b.toString(16).padStart(2, '0')).join('');
export const tokenHash = (t: string) => sha256('ordovia-session:' + t);

const ITER = 100_000;
export async function hashPassword(pw: string, saltB64?: string): Promise<string> {
  const salt = saltB64 ? unb64(saltB64) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITER }, key, 256);
  return `pbkdf2$${ITER}$${b64(salt)}$${b64(bits)}`;
}
export async function verifyPassword(pw: string, stored: string | null | undefined): Promise<boolean> {
  const [kind, , salt, hash] = String(stored || 'pbkdf2$1$AAAAAAAAAAAAAAAAAAAAAA==$x').split('$');
  if (kind !== 'pbkdf2' || !salt) return false;
  const again = (await hashPassword(pw, salt)).split('$')[3];
  let diff = again.length ^ hash.length;
  for (let i = 0; i < Math.min(again.length, hash.length); i++) diff |= again.charCodeAt(i) ^ hash.charCodeAt(i);
  return diff === 0;
}

// ---------------------------------------------------------------- cookies
export const COOKIE_SESSION = 'ov_s';
export const COOKIE_TENANT = 'ov_t';
export const COOKIE_MS = 'ov_ms';
export function cookie(name: string, value: string, maxAge: number, secure: boolean) {
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
}
export function readCookie(req: Request, name: string): string | null {
  const m = (req.headers.get('cookie') || '').match(new RegExp('(?:^|;\\s*)' + name + '=([^;]+)'));
  return m ? decodeURIComponent(m[1]) : null;
}
export const isSecure = (url: URL) => url.protocol === 'https:';
export const validEmail = (e: unknown) => typeof e === 'string' && /^[^@\s]{1,64}@[^@\s]{1,190}\.[a-z]{2,}$/i.test(e.trim());
