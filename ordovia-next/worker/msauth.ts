// Sign in with Microsoft (Entra ID work/school accounts): OpenID Connect code flow with PKCE.
// A Microsoft account is recognised by tenant id + object id (tid, oid). An e-mail address in a token is only trusted
// inside a Microsoft organisation that an Ordovia administrator has explicitly linked to their company.
import { HttpError, b64u, fromB64u } from './util';

export interface MsEnv { MS_CLIENT_ID?: string; MS_CLIENT_SECRET?: string; MS_AUTHORITY?: string }
export interface MsIdentity { tid: string; oid: string; name: string; email: string }

export const msEnabled = (env: MsEnv) => !!(env.MS_CLIENT_ID && env.MS_CLIENT_SECRET);
const authority = (env: MsEnv) => (env.MS_AUTHORITY || 'https://login.microsoftonline.com/organizations').replace(/\/$/, '');

export async function newAttempt() {
  const rnd = (n: number) => b64u(crypto.getRandomValues(new Uint8Array(n)));
  const verifier = rnd(48);
  const challenge = b64u(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  return { state: rnd(24), nonce: rnd(24), verifier, challenge };
}

export function authorizeUrl(env: MsEnv, redirectUri: string, a: { state: string; nonce: string; challenge: string }) {
  const q = new URLSearchParams({
    client_id: env.MS_CLIENT_ID!, response_type: 'code', redirect_uri: redirectUri, response_mode: 'query',
    scope: 'openid profile email', state: a.state, nonce: a.nonce, code_challenge: a.challenge, code_challenge_method: 'S256', prompt: 'select_account',
  });
  return `${authority(env)}/oauth2/v2.0/authorize?${q}`;
}

export async function exchangeCode(env: MsEnv, redirectUri: string, code: string, verifier: string, fetcher: typeof fetch = fetch): Promise<string> {
  const r = await fetcher(`${authority(env)}/oauth2/v2.0/token`, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env.MS_CLIENT_ID!, client_secret: env.MS_CLIENT_SECRET!, grant_type: 'authorization_code', code, redirect_uri: redirectUri, code_verifier: verifier }),
  });
  const d = (await r.json().catch(() => ({}))) as { id_token?: string };
  if (!r.ok || !d.id_token) throw new HttpError(400, 'Microsoft did not accept the sign-in.');
  return d.id_token;
}

let keyCache: { at: number; keys: JsonWebKey[] & { kid?: string }[] } = { at: 0, keys: [] };
async function keys(env: MsEnv, fetcher: typeof fetch, fresh = false) {
  if (!fresh && keyCache.keys.length && Date.now() - keyCache.at < 3_600_000) return keyCache.keys;
  const r = await fetcher(`${authority(env)}/discovery/v2.0/keys`);
  const d = (await r.json()) as { keys?: (JsonWebKey & { kid?: string })[] };
  keyCache = { at: Date.now(), keys: d.keys || [] };
  return keyCache.keys;
}

/** Signature (RS256 via Microsoft's published keys), issuer, audience, expiry and nonce must all be right. */
export async function verifyIdToken(env: MsEnv, token: string, nonce: string, fetcher: typeof fetch = fetch, nowMs = Date.now()): Promise<MsIdentity> {
  const bad = () => new HttpError(400, 'The Microsoft sign-in could not be verified.');
  const parts = String(token || '').split('.');
  if (parts.length !== 3) throw bad();
  let header: { alg?: string; kid?: string }, claims: Record<string, unknown>;
  try { header = JSON.parse(new TextDecoder().decode(fromB64u(parts[0]))); claims = JSON.parse(new TextDecoder().decode(fromB64u(parts[1]))); } catch { throw bad(); }
  if (header.alg !== 'RS256' || !header.kid) throw bad();
  let jwk = (await keys(env, fetcher)).find(k => (k as { kid?: string }).kid === header.kid);
  if (!jwk) jwk = (await keys(env, fetcher, true)).find(k => (k as { kid?: string }).kid === header.kid);
  if (!jwk) throw bad();
  const key = await crypto.subtle.importKey('jwk', { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  if (!(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, fromB64u(parts[2]), new TextEncoder().encode(parts[0] + '.' + parts[1])))) throw bad();
  const t = Math.floor(nowMs / 1000);
  const tid = String(claims.tid || '').toLowerCase();
  if (claims.aud !== env.MS_CLIENT_ID) throw bad();
  if (!/^[0-9a-f-]{36}$/.test(tid) || claims.iss !== `https://login.microsoftonline.com/${claims.tid}/v2.0`) throw bad();
  if (!claims.exp || (claims.exp as number) < t - 60 || (claims.nbf && (claims.nbf as number) > t + 60)) throw bad();
  if (!nonce || claims.nonce !== nonce) throw bad();
  if (!claims.oid) throw bad();
  const email = String(claims.email || claims.preferred_username || '').toLowerCase().slice(0, 200);
  return { tid, oid: String(claims.oid).toLowerCase(), name: String(claims.name || email || 'Microsoft user').slice(0, 120), email };
}
