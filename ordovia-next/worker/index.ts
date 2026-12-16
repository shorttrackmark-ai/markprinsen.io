// Ordovia Next – the Worker in front of everything.
// It signs people in (password or Microsoft), finds their company, and hands each /api call to that company's TenantDO.
import { DirectoryDO } from './directory';
import { TenantDO } from './tenant';
import { HttpError, randomToken, json, readCookie, cookie, isSecure, validEmail, COOKIE_SESSION, COOKIE_TENANT, COOKIE_MS } from './util';
import { msEnabled, newAttempt, authorizeUrl, exchangeCode, verifyIdToken, type MsEnv } from './msauth';

export { DirectoryDO, TenantDO };

interface Env extends MsEnv {
  ASSETS: Fetcher;
  TENANT: DurableObjectNamespace<TenantDO>;
  DIRECTORY: DurableObjectNamespace<DirectoryDO>;
  DATA_REGION?: string;
}

const SESSION_AGE = 14 * 86400;
const region = <T extends Rpc.DurableObjectBranded | undefined>(env: Env, ns: DurableObjectNamespace<T>) => (env.DATA_REGION === 'local' ? ns : ns.jurisdiction('eu'));
const directory = (env: Env) => { const ns = region(env, env.DIRECTORY); return ns.get(ns.idFromName('directory')); };
const tenant = (env: Env, id: string) => { const ns = region(env, env.TENANT); return ns.get(ns.idFromName(id)); };
/** Who is asking, without storing the address itself: a hash of the IP address. */
async function visitor(req: Request): Promise<string> {
  const ip = req.headers.get('cf-connecting-ip') || 'unknown';
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('ordovia-try:' + ip));
  return [...new Uint8Array(h)].slice(0, 12).map(x => x.toString(16).padStart(2, '0')).join('');
}
const DEMO_DAYS = 3;
const TENANT_RE = /^[0-9a-f]{16}$/;

function signedIn(url: URL, tenantId: string, token: string, extra: Record<string, unknown> = {}, redirect?: string) {
  const s = isSecure(url);
  const headers = new Headers({ 'cache-control': 'no-store' });
  headers.append('set-cookie', cookie(COOKIE_TENANT, tenantId, SESSION_AGE, s));
  headers.append('set-cookie', cookie(COOKIE_SESSION, token, SESSION_AGE, s));
  if (redirect) { headers.set('location', redirect); headers.append('set-cookie', cookie(COOKIE_MS, '', 0, s)); return new Response(null, { status: 302, headers }); }
  headers.set('content-type', 'application/json');
  return new Response(JSON.stringify({ ok: true, ...extra }), { headers });
}

async function body(req: Request): Promise<Record<string, unknown>> {
  try { return (await req.json()) as Record<string, unknown>; } catch { throw new HttpError(400, 'Invalid JSON'); }
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    try {
      // CSRF: every state-changing call must carry our own header, which a foreign site cannot send without a CORS preflight.
      if (req.method !== 'GET' && req.headers.get('x-ordovia') !== '1') throw new HttpError(403, 'Missing request header');
      const p = url.pathname;

      if (p === '/api/auth/config') return json({ microsoft: msEnabled(env) });

      if (p === '/api/auth/signup' && req.method === 'POST') {
        const b = await body(req);
        const company = String(b.company || '').trim(), name = String(b.name || '').trim(), email = String(b.email || '').trim().toLowerCase(), password = String(b.password || '');
        const errors: Record<string, string> = {};
        if (!company) errors.company = 'required';
        if (!name) errors.name = 'required';
        if (!validEmail(email)) errors.email = 'email';
        if (password.length < 10) errors.password = 'minlen:10';
        if (Object.keys(errors).length) throw new HttpError(422, 'invalid', { errors });
        const dir = directory(env);
        const id = await dir.createTenant(company);
        const { token } = await tenant(env, id).init({ company, name, email, password, demo: !!b.demo, lang: b.lang === 'en' ? 'en' : 'nl' });
        await dir.addLogin(email, id);
        if (b.demo) for (const e of ['anna', 'bram', 'carla', 'daan', 'eva']) await dir.addLogin(`${e}@example.com`, id);
        return signedIn(url, id, token);
      }

      // "Try it": a throw-away demo company, no sign-up. The visitor becomes its administrator; it is deleted after DEMO_DAYS.
      if (p === '/api/auth/try' && req.method === 'POST') {
        const b = await body(req);
        const dir = directory(env);
        const who = await visitor(req);
        if (!(await dir.tryAllowed(who))) throw new HttpError(429, 'too_many');
        const nl = b.lang !== 'en';
        const company = nl ? 'Proefbedrijf' : 'Trial company';
        const id = await dir.createTenant(company, true);
        const { token } = await tenant(env, id).init({ company, name: nl ? 'Jij (proef)' : 'You (trial)', email: `try-${id}@example.invalid`, password: randomToken(), demo: true, lang: nl ? 'nl' : 'en', try: true });
        return signedIn(url, id, token);
      }

      if (p === '/api/auth/login' && req.method === 'POST') {
        const b = await body(req);
        const email = String(b.email || '').trim(), password = String(b.password || '');
        let list: { id: string; name: string }[] = [...(await directory(env).tenantsFor(email))];
        if (b.tenant) list = list.filter(t => t.id === b.tenant);
        // Try each company this address belongs to; the password decides (the same person may have different passwords per company).
        const ok: { id: string; name: string; token: string }[] = [];
        for (const t of list) { const r = await tenant(env, t.id).login(email, password); if (r) ok.push({ ...t, token: r.token }); }
        if (!ok.length) { await new Promise(r => setTimeout(r, 400)); throw new HttpError(401, 'wrong_login'); }
        if (ok.length > 1 && !b.tenant) return json({ choose: ok.map(({ id, name }) => ({ id, name })) });
        return signedIn(url, ok[0].id, ok[0].token);
      }

      if (p === '/api/auth/logout' && req.method === 'POST') {
        const t = readCookie(req, COOKIE_TENANT), s = readCookie(req, COOKIE_SESSION);
        if (t && s && TENANT_RE.test(t)) await tenant(env, t).logout(s);
        const headers = new Headers({ 'content-type': 'application/json' });
        headers.append('set-cookie', cookie(COOKIE_SESSION, '', 0, isSecure(url)));
        return new Response('{"ok":true}', { headers });
      }

      // ---------------- Microsoft
      if (p === '/api/auth/ms/start') {
        if (!msEnabled(env)) throw new HttpError(404, 'microsoft_off');
        const mode = url.searchParams.get('mode') === 'link' ? 'link' : 'login';
        const a = await newAttempt();
        const headers = new Headers({ location: authorizeUrl(env, url.origin + '/api/auth/ms/callback', a), 'cache-control': 'no-store' });
        headers.append('set-cookie', cookie(COOKIE_MS, [a.state, a.nonce, a.verifier, mode].join('.'), 600, isSecure(url)));
        return new Response(null, { status: 302, headers });
      }
      if (p === '/api/auth/ms/callback') {
        const back = (q: string) => new Response(null, { status: 302, headers: { location: '/#/' + q, 'set-cookie': cookie(COOKIE_MS, '', 0, isSecure(url)) } });
        const [state, nonce, verifier, mode] = (readCookie(req, COOKIE_MS) || '').split('.');
        if (!state || url.searchParams.get('state') !== state || !url.searchParams.get('code')) return back('login?ms=failed');
        let id;
        try { id = await verifyIdToken(env, await exchangeCode(env, url.origin + '/api/auth/ms/callback', url.searchParams.get('code')!, verifier), nonce); }
        catch { return back('login?ms=failed'); }
        const dir = directory(env);
        if (mode === 'link') {
          const t = readCookie(req, COOKIE_TENANT), s = readCookie(req, COOKIE_SESSION);
          if (!t || !s || !TENANT_RE.test(t)) return back('login?ms=failed');
          const r = await tenant(env, t).msSignIn(id, { mode: 'link', sessionToken: s });
          if (r.error) return back('login?ms=failed');
          await dir.linkMsUser(id.tid, id.oid, t);
          if (r.linkedOrg && !(await dir.linkMsOrg(id.tid, t))) return back('settings?ms=taken');
          return back('settings?ms=linked');
        }
        const t = await dir.tenantForMs(id.tid, id.oid);
        if (!t) return back('login?ms=unknown');
        const r = await tenant(env, t).msSignIn(id, { mode: 'login' });
        if (!r.token) return back('login?ms=unknown');
        await dir.linkMsUser(id.tid, id.oid, t);
        return signedIn(url, t, r.token, {}, '/#/');
      }

      // ---------------- everything else belongs to one company
      const t = readCookie(req, COOKIE_TENANT);
      if (!t || !TENANT_RE.test(t)) return json({ error: 'signin' }, 401);
      const res = await tenant(env, t).fetch(req);
      // keep the directory in step with logins and company names
      if (res.ok && req.method !== 'GET' && (/^\/api\/admin\/people(\/\d+)?$/.test(p) || p === '/api/admin/settings')) {
        const out = (await res.clone().json()) as { email?: string; previousEmail?: string | null; company?: string };
        const dir = directory(env);
        if (out.email) { if (out.previousEmail && out.previousEmail !== out.email) await dir.removeLogin(out.previousEmail, t); await dir.addLogin(out.email, t); }
        if (out.company) await dir.renameTenant(t, out.company);
      }
      return res;
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message, ...(e.extra || {}) }, e.status);
      console.error(e);
      return json({ error: 'server' }, 500);
    }
  },

  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    const dir = directory(env);
    // remove trial companies after DEMO_DAYS days
    for (const id of await dir.expiredDemos(DEMO_DAYS)) { try { if (await tenant(env, id).wipe()) await dir.removeTenant(id); } catch (e) { console.warn('demo purge failed', id, e); } }
    const ids = await dir.allTenants();
    ctx.waitUntil(Promise.all(ids.map(id => tenant(env, id).tick().catch((e: unknown) => console.warn('tick failed', id, e)))));
  },
} satisfies ExportedHandler<Env>;
