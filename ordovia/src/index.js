// Ordovia API – Cloudflare Worker on D1.
// Every rule that matters (who may see/do what, form calculations and checks, the process engine)
// runs here on the server. The browser only renders.
import {
  FB, HttpError, now, parse, slugify, qi, all, first, run, Tx,
  hashPassword, verifyPassword, sha256, randomToken, COOKIE, EXAMPLE_COOKIE, MODE_COOKIE, sessionCookie, readCookie,
  loadDirectory, loadForms, recordLabel, formViewSQL,
  canViewForm, canAddForm, tagRule, assertSelect, tabular,
  STATUSES, cleanStatus, reviewDueAt, likePattern,
} from './lib.js';
import { advance, startNode, mergeFormData } from './engine.js';
import { extractJSON, planBundle, resolve, FIELD_TYPES } from './bundle.js';
import { TEMPLATES, PACKS } from './templates.js';
import { seedDemo, resetDemo, DEMO_ADMIN, DEMO_PASSWORD } from './seed.js';
import {
  TENANT_COOKIE, controlDB, tenantDB, tenantStub, tenantFiles, tenantHint, isLegacyCredential, createTenant, claimEmail, releaseEmail, tenantOfEmail,
  listTenants, legacyTenantId, importLegacy, syncIdentities, deleteTenant,
} from './tenancy.js';
import { isExampleAddress, TENANT_ID } from './control.js';
import { billingOn, billingState, assertWritable, seatLimit, billingPage, startCheckout, startPortal, verifySignature, handleEvent, recordUsage } from './billing.js';
import { TRIAL_DAYS, TIERS, tierOf } from './plans.js';
import { localize, trText } from './localize.js';
import { snapshot, restoreSnapshot, exportZip } from './backup.js';
import { msOn, newAttempt, authorizeUrl, exchangeCode, verifyIdToken } from './msauth.js';
import { stripe } from './billing.js';
import { diffForm, diffFlow, mergeRetired, typeCompatible } from './revisions.js';
import { issueToken, openToken, useToken, mailLink, limitCheck, limitHit, limitClear, clientIp } from './accounts.js';
export { TenantDO, ControlDO } from './tenant-do.js';

const SESSION_DAYS = 14;
const NEEDS_HOME = 'Choose an area first: every active item belongs to a department, so nothing is left loose.';
const routes = [];
const route = (method, path, handler, opts = {}) => {
  const keys = [];
  const re = new RegExp('^' + path.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ method, re, keys, handler, opts });
};

// ---------------------------------------------------------------- request context
class Ctx {
  constructor(req, env, exec) {
    this.req = req; this.env = env; this.exec = exec;
    // The example lives in its own database (DB_DEMO) beside the real one, under the same address. A browser is in the example when it chose so.
    const path = new URL(req.url).pathname;
    this.demo = !!env.DB_DEMO && (path.startsWith('/api/demo/') || readCookie(req, MODE_COOKIE) === 'example');
    this.db = this.demo ? env.DB_DEMO : env.DB; this.files = this.demo ? env.FILES_DEMO : env.FILES;
    this.cookieName = this.demo ? EXAMPLE_COOKIE : COOKIE;
    this.url = new URL(req.url); this.user = null; this.cookies = []; this.tenantId = null;
    if (!this.demo) { this.db = null; this.files = null; }
    this._dir = null; this._forms = null; this._settings = null; this._body = undefined; this.noteInfo = null;
  }
  /** Work out which company this call belongs to (cookie, or the id inside an API token / public form link). */
  async init() {
    if (this.demo) return;
    const hint = tenantHint(this.req, this.url, readCookie(this.req, TENANT_COOKIE));
    if (hint) return this.useTenant(hint.id);
    if (isLegacyCredential(this.req, this.url)) {   // a token or link from before there were companies: it belongs to the first workspace
      const lid = await legacyTenantId(this.env);
      if (lid) this.useTenant(lid);
      else if (this.env.DB) { this.db = this.env.DB; this.files = this.env.FILES; }
    }
  }
  useTenant(id) { this.tenantId = id; this.db = tenantDB(this.env, id); this.files = tenantFiles(this.env, id); this._dir = this._forms = this._settings = null; }
  tenantCookie() { return sessionCookie(this.tenantId, 365 * 86400, TENANT_COOKIE); }
  async dir() { return this._dir || (this._dir = await loadDirectory(this.db)); }
  async forms() { if (!this._forms) { const list = await loadForms(this.db); await linkOptions(this.db, list); this._forms = list; } return this._forms; }
  async formsMap() { return new Map((await this.forms()).map(f => [f.id, f])); }
  async form(id) { const f = (await this.forms()).find(x => x.id === Number(id)); if (!f) throw new HttpError(404, 'Form not found'); return f; }
  async settings() {
    if (!this._settings) this._settings = Object.fromEntries((await all(this.db, 'SELECT key, value FROM settings')).map(r => [r.key, r.value]));
    return this._settings;
  }
  async body() { if (this._body === undefined) { try { this._body = await this.req.json(); } catch { throw new HttpError(400, 'Invalid JSON body'); } } return this._body; }
  /** What the audit log should say about this change (name of the thing, and a short detail). */
  note(name, detail) { this.noteInfo = { name, detail }; }
  /** Local editing: an administrator, the owner of the process / form, or the owner of its department may change it (not create, delete or hand it over). */
  async canEditItem(kind, id) {
    if (!this.user) return false; if (this.user.is_admin) return true;
    const row = await first(this.db, `SELECT owner_id, area_id FROM ${kind === 'flow' ? 'flows' : 'forms'} WHERE id = ?`, Number(id));
    if (!row) return false;
    if (row.owner_id && row.owner_id === this.user.id) return true;
    return !!(row.area_id && await first(this.db, 'SELECT 1 FROM areas WHERE id = ? AND owner_id = ?', row.area_id, this.user.id));
  }
  async requireEditor(kind, id) { if (!(await this.canEditItem(kind, id))) throw new HttpError(403, 'Only an administrator, the owner of this ' + (kind === 'flow' ? 'process' : 'form') + ' or the owner of its department can change it'); }
  requireAdmin() { if (!this.user || !this.user.is_admin) throw new HttpError(403, 'Administrators only'); }
}

const reply = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers },
});

/** Uploads that never became part of a record or a document (the form was abandoned) are removed after a day. */
async function cleanLooseFiles(db, bucket) {
  try {
    const old = await all(db, 'SELECT id, key FROM files WHERE attached_at IS NULL AND created_at < ? LIMIT 100', new Date(Date.now() - 86400000).toISOString().slice(0, 19).replace('T', ' '));
    for (const f of old) { if (bucket) await bucket.delete(f.key); await run(db, 'DELETE FROM files WHERE id = ?', f.id); }
  } catch (e) { console.warn('file cleanup failed', e.message); }
}

export default {
  async fetch(req, env, exec) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    const c = new Ctx(req, env, exec);
    try {
      // CSRF protection: state-changing calls must carry our custom header (forces a CORS preflight cross-site).
      const bearer = /^bearer\s+ord_/i.test(req.headers.get('authorization') || '');
      if (req.method !== 'GET' && !bearer && req.headers.get('x-ordovia') !== '1' && url.pathname !== '/api/stripe/webhook') throw new HttpError(403, 'Missing request header');
      await c.init();
      await authenticate(c);
      for (const r of routes) {
        if (r.method !== req.method) continue;
        const m = r.re.exec(url.pathname);
        if (!m) continue;
        if (!r.opts.public && !c.user) throw new HttpError(401, 'Please sign in');
        if (c.user && c.tenantId && req.method !== 'GET' && !r.opts.allowReadOnly) await assertWritable(c);
        if (!c.db && !r.opts.noCompany) throw new HttpError(r.opts.public ? 404 : 401, r.opts.public ? 'This form does not exist' : 'Please sign in');
        const params = {}; r.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); });
        if (r.opts.admin) { if (r.opts.edits === 'create') { if (!c.user.is_admin && !(await first(c.db, 'SELECT 1 FROM areas WHERE owner_id = ?', c.user.id))) throw new HttpError(403, 'Administrators and department owners only'); } else if (r.opts.edits) await c.requireEditor(r.opts.edits, params.id); else c.requireAdmin(); }
        const out = await r.handler(c, params);
        if (r.opts.admin && req.method !== 'GET') await writeAudit(c, r, params, out);
        const res = out instanceof Response ? out : reply(out ?? { ok: true });
        c.cookies.forEach(ck => res.headers.append('set-cookie', ck));
        return res;
      }
      throw new HttpError(404, 'Unknown endpoint');
    } catch (e) {
      if (e instanceof HttpError) return reply({ error: e.message, ...(e.extra || {}) }, e.status);
      if (/Unknown workspace/.test(String(e.message)) && url.pathname === '/api/session') return reply({ setup: false, user: null, settings: { company: 'Ordovia', color: '', lang: null, demo: false, demoSite: false, canTryExample: !!env.DB_DEMO, billing: null } }, 200, { 'set-cookie': sessionCookie('', 0, TENANT_COOKIE) });   // (a browser of a company that no longer exists just sees the sign-in page)
      if (/Unknown workspace/.test(String(e.message))) return url.pathname.startsWith('/api/public/') ? reply({ error: 'This form does not exist' }, 404) : reply({ error: 'Please sign in' }, 401, { 'set-cookie': sessionCookie('', 0, TENANT_COOKIE) });
      console.error(e);
      c.exec.waitUntil(recordError(env, 'server', req.method + ' ' + url.pathname.replace(/[a-f0-9]{24,}/g, ':token').replace(/\/\d+/g, '/:id'), e.message, c.tenantId));
      const msg = /no such table/i.test(String(e.message)) ? 'Database not initialised – run the D1 migrations (npm run db:migrate:remote).' : 'Server error: ' + e.message;
      return reply({ error: msg }, 500);
    }
  },

  // Hourly: flag overdue tasks and send reminders to the notification webhook.
  async scheduled(event, env, exec) {
    if (env.DB_DEMO && new Date(event.scheduledTime).getUTCHours() === 3) exec.waitUntil(resetDemo(env.DB_DEMO, env.FILES_DEMO));   // (the example starts fresh every night)
    try { await run(await controlDB(env), 'DELETE FROM oauth_states WHERE created_at < ?', new Date(Date.now() - 3600000).toISOString().slice(0, 19).replace('T', ' ')); } catch (e) { /* ignore */ }
    try { await run(await controlDB(env), 'DELETE FROM errors WHERE at < ?', new Date(Date.now() - 14 * 86400000).toISOString().slice(0, 19).replace('T', ' ')); } catch (e) { /* ignore */ }
    try { await run(await controlDB(env), 'DELETE FROM attempts WHERE since < ?', new Date(Date.now() - 86400000).toISOString().slice(0, 19).replace('T', ' ')); } catch (e) { console.warn('attempts cleanup failed', e.message); }
    // every company gets its own turn; one company failing never stops the others
    for (const t of await listTenants(env).catch(() => [])) {
      try {
        const tdb = tenantDB(env, t.id), tf = tenantFiles(env, t.id);
        await hourly(tdb, tf, exec); await recordUsage(env, t.id, tdb);
        await fireTimers(cronCtx(env, exec, t.id));
        if (new Date(event.scheduledTime).getUTCHours() === 3 && tf) await backupTenant(tdb, tf);   // (every night)
      } catch (e) { console.warn('hourly job failed for', t.id, e.message); await recordError(env, 'cron', 'hourly', e.message, t.id); }
    }
    // the first workspace, as long as it has not been carried over into a company of its own
    if (env.DB && !(await legacyTenantId(env).catch(() => null))) await hourly(env.DB, env.FILES, exec);
  },
};

/** The hourly chores of one company: tidy loose uploads, mark overdue tasks, send reminders. */
async function hourly(db, files, exec) {
  await cleanLooseFiles(db, files);
  await run(db, 'DELETE FROM account_tokens WHERE expires_at < ?', new Date(Date.now() - 86400000).toISOString().slice(0, 19).replace('T', ' ')).catch(() => {});
  const due = await overdueCheck(db);
  if (!due.length) return;
  const hook = await first(db, "SELECT value FROM settings WHERE key = 'notify_webhook'"), fmt = await first(db, "SELECT value FROM settings WHERE key = 'notify_format'");
  if (hook && hook.value) exec.waitUntil(Promise.all(due.map(t => postJSON(hook.value, notifyBody(fmt && fmt.value, { event: 'task.overdue', text: `Overdue: ${t.name} – ${t.title}${t.owner_name ? ' (handed to ' + t.owner_name + ')' : ''}`, task: { id: t.id, name: t.name, title: t.title } })))));
}

/** The notification webhook speaks plain JSON, or the message card that a Microsoft Teams workflow ("When a Teams webhook request is received") posts to a channel. */
function notifyBody(format, p) {
  if (format !== 'teams') return p;
  return { type: 'message', attachments: [{ contentType: 'application/vnd.microsoft.card.adaptive', contentUrl: null, content: {
    $schema: 'http://adaptivecards.io/schemas/adaptive-card.json', type: 'AdaptiveCard', version: '1.4',
    body: [{ type: 'TextBlock', text: String(p.text || p.event || 'Ordovia'), wrap: true, weight: 'Bolder' }],
    ...(p.link ? { actions: [{ type: 'Action.OpenUrl', title: 'Open Ordovia', url: p.link }] } : {}) } }] };
}

async function postJSON(url, payload) {
  try { await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) }); }
  catch (e) { console.warn('webhook failed', url, e.message); }
}

// ---------------------------------------------------------------- auth
async function authenticate(c) {
  const auth = c.req.headers.get('authorization') || '';
  if (/^bearer\s+ord_/i.test(auth)) {
    const raw = auth.replace(/^bearer\s+/i, '').trim();
    const t = await first(c.db, 'SELECT t.id, t.person_id FROM api_tokens t JOIN persons p ON p.id = t.person_id WHERE t.token_hash = ? AND t.revoked_at IS NULL AND p.active = 1', await sha256(raw));
    if (!t) throw new HttpError(401, 'Invalid or revoked API token');
    c.user = await first(c.db, 'SELECT id, name, email, is_admin, deputy_id, away_until, lang FROM persons WHERE id = ?', t.person_id);
    c.viaToken = t.id;
    c.exec.waitUntil(run(c.db, 'UPDATE api_tokens SET last_used_at = ? WHERE id = ?', now(), t.id));
    return;
  }
  const token = readCookie(c.req, c.cookieName);
  if (!token || !c.db) return;
  const s = await first(c.db, `SELECT p.id, p.name, p.email, p.is_admin, p.deputy_id, p.away_until, p.lang, (p.ms_oid IS NOT NULL) AS ms_linked FROM sessions s JOIN persons p ON p.id = s.person_id
    WHERE s.token_hash = ? AND s.expires_at > ? AND p.active = 1`, await sha256(token), now());
  if (s) c.user = s;
}
async function startSession(c, personId) {
  const token = randomToken();
  const exp = new Date(Date.now() + SESSION_DAYS * 86400000).toISOString().slice(0, 19).replace('T', ' ');
  await c.db.batch([
    c.db.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now()),
    c.db.prepare('INSERT INTO sessions(token_hash, person_id, expires_at) VALUES (?,?,?)').bind(await sha256(token), personId, exp),
  ]);
  c.cookies.push(sessionCookie(token, SESSION_DAYS * 86400, c.cookieName));
}

route('GET', '/api/session', async (c) => {
  if (!c.db) return { setup: false, user: null, settings: { company: 'Ordovia', color: '', demo: false, demoSite: false, canTryExample: !!c.env.DB_DEMO, microsoft: msOn(c.env) } };
  const any = await first(c.db, 'SELECT id FROM persons LIMIT 1');
  const s = await c.settings();
  const bill = c.user && c.tenantId ? await billingState(c) : null;
  return { setup: !any, user: c.user, settings: { company: s.company || 'Ordovia', color: s.color || '', lang: s.lang || null, demo: s.demo === '1', demoSite: c.demo, canTryExample: !c.demo && !!c.env.DB_DEMO, microsoft: msOn(c.env), billing: bill && bill.on ? { access: bill.access, status: bill.status, banner: bill.banner, daysLeft: bill.daysLeft } : null } };
}, { public: true, noCompany: true });

// A new company: its own database, its first administrator, optionally the example people and processes.
route('POST', '/api/setup', async (c) => {
  if (c.demo) throw new HttpError(403, 'Create your own company outside the example.');
  const b = await c.body();
  const email = String(b.email || '').trim(), name = String(b.name || '').trim();
  if (!name || !/^[^@\s]+@[^@\s]+$/.test(email)) throw new HttpError(400, 'Name and a valid e-mail are required');
  if (String(b.password || '').length < 8) throw new HttpError(400, 'Use a password of at least 8 characters');
  const hash = await hashPassword(String(b.password));
  const ctl = await controlDB(c.env);
  if (!isExampleAddress(email) && (await tenantOfEmail(ctl, email))) throw new HttpError(409, 'This e-mail address already has an account. Sign in instead.');
  const tid = await createTenant(c.env, b.company);
  c.useTenant(tid);
  try {
    await claimEmail(ctl, tid, email);
    await c.db.batch([
      c.db.prepare("INSERT OR REPLACE INTO settings(key, value) VALUES ('company', ?)").bind(String(b.company || 'My company').slice(0, 80)),
      c.db.prepare("INSERT OR REPLACE INTO settings(key, value) VALUES ('lang', ?)").bind(b.lang === 'en' ? 'en' : 'nl'),
      c.db.prepare("INSERT OR REPLACE INTO settings(key, value) VALUES ('billing_status', 'trial')"),
      c.db.prepare("INSERT OR REPLACE INTO settings(key, value) VALUES ('billing_trial_ends', ?)").bind(new Date(Date.now() + TRIAL_DAYS * 86400000).toISOString().slice(0, 19).replace('T', ' ')),
    ]);
    let adminId;
    if (b.demo) adminId = await seedDemo(c.db, { name, email, hash }, c.files);
    else adminId = await run(c.db, 'INSERT INTO persons(name, email, pw_hash, is_admin, active, created_at) VALUES (?,?,?,1,1,?)', name, email, hash, now());
    await startSession(c, adminId);
  } catch (e) {   // nothing half-made is left behind
    await tenantStub(c.env, tid).wipe().catch(() => {});
    await run(ctl, 'DELETE FROM identities WHERE tenant_id = ?', tid); await run(ctl, 'DELETE FROM tenants WHERE id = ?', tid);
    throw e;
  }
  c.cookies.push(c.tenantCookie());
  return { ok: true };
}, { public: true, noCompany: true });

const NO_HASH = 'pbkdf2$1$AAAAAAAAAAAAAAAAAAAAAA==$x';
route('POST', '/api/login', async (c) => {
  const b = await c.body();
  const email = String(b.email || '').trim(), password = String(b.password || '');
  const ctl0 = c.demo ? null : await controlDB(c.env);
  const lim = [`login:e:${email.toLowerCase()}`, `login:i:${clientIp(c.req)}`];
  if (ctl0) await limitCheck(ctl0, lim, [8, 40], 900);
  if (!c.demo) {
    // which company? the one this e-mail address belongs to (example people: the company of this browser)
    const ctl = await controlDB(c.env);
    let tid = await tenantOfEmail(ctl, email);
    if (!tid && c.tenantId) tid = c.tenantId;
    if (!tid && c.env.DB && !(await legacyTenantId(c.env))) {   // the very first workspace: carried over the first time one of its people signs in
      const lp = await first(c.env.DB, 'SELECT pw_hash FROM persons WHERE email = ? AND active = 1', email);
      if (lp && await verifyPassword(password, lp.pw_hash)) tid = await importLegacy(c.env);
    }
    if (!tid) { await verifyPassword(password, NO_HASH); await limitHit(ctl0, lim, 900); throw new HttpError(401, 'Wrong e-mail or password'); }
    c.useTenant(tid);
  }
  const p = await first(c.db, 'SELECT id, pw_hash FROM persons WHERE email = ? AND active = 1', email);
  // Always run the hash so timing does not reveal whether the e-mail exists.
  const ok = await verifyPassword(password, p ? p.pw_hash : NO_HASH);
  if (!p || !ok) {
    if (ctl0) { const n = await limitHit(ctl0, lim, 900); if (n === 8 && c.db) await logAudit(c, 'paused', 'account', p ? p.id : null, email, '8 failed sign-ins in a row; signing in with this address is paused for 15 minutes'); }
    throw new HttpError(401, 'Wrong e-mail or password');
  }
  if (ctl0) await limitClear(ctl0, lim[0]);
  await startSession(c, p.id);
  if (c.tenantId) c.cookies.push(c.tenantCookie());
  return { ok: true };
}, { public: true, noCompany: true });

route('POST', '/api/logout', async (c) => {
  const token = readCookie(c.req, c.cookieName);
  if (token && c.db) await run(c.db, 'DELETE FROM sessions WHERE token_hash = ?', await sha256(token));
  c.cookies.push(sessionCookie('', 0, c.cookieName));
  return { ok: true };
}, { public: true, noCompany: true, allowReadOnly: true });

// ---------------------------------------------------------------- account links: invitation, password reset, new e-mail address
route('GET', '/api/public/account/:token', async (c, { token }) => {
  const t = await openToken(c, token);
  return { kind: t.kind, name: t.name, email: t.kind === 'email' ? t.new_email : t.email, company: (await c.settings()).company || 'Ordovia', microsoft: msOn(c.env) && t.kind === 'invite' };
}, { public: true });
route('POST', '/api/public/account/:token', async (c, { token }) => {
  const t = await openToken(c, token), b = await c.body();
  if (t.kind === 'email') {
    const ctl = await controlDB(c.env);
    await claimEmail(ctl, c.tenantId, t.new_email);   // (refused when another company already uses it)
    if (await first(c.db, 'SELECT 1 FROM persons WHERE email = ? AND id != ?', t.new_email, t.person_id)) throw new HttpError(409, 'E-mail already in use');
    await useToken(c, t);
    await run(c.db, 'UPDATE persons SET email = ? WHERE id = ?', t.new_email, t.person_id);
    await releaseEmail(ctl, c.tenantId, t.email);
    c.user = { id: t.person_id }; await logAudit(c, 'changed', 'account', t.person_id, t.name, 'e-mail address changed (confirmed by link)');
    return { ok: true, kind: 'email' };
  }
  const pw = String(b.password || '');
  if (pw.length < 8) throw new HttpError(400, 'Use a password of at least 8 characters');
  await useToken(c, t);
  await c.db.batch([
    c.db.prepare('UPDATE persons SET pw_hash = ?, invited_at = NULL WHERE id = ?').bind(await hashPassword(pw), t.person_id),
    c.db.prepare('DELETE FROM sessions WHERE person_id = ?').bind(t.person_id),   // (a reset signs out every other device)
  ]);
  c.user = { id: t.person_id };
  await logAudit(c, t.kind === 'invite' ? 'accepted' : 'reset', 'account', t.person_id, t.name, t.kind === 'invite' ? 'invitation accepted' : 'password reset by link');
  await startSession(c, t.person_id);
  c.cookies.push(c.tenantCookie());
  return { ok: true, kind: t.kind };
}, { public: true });

// "Forgot my password": always the same answer, so nobody can find out who has an account.
route('POST', '/api/forgot', async (c) => {
  const email = String((await c.body()).email || '').trim();
  const ctl = await controlDB(c.env);
  const keys = [`forgot:e:${email.toLowerCase()}`, `forgot:i:${clientIp(c.req)}`];
  try {
    await limitCheck(ctl, keys, [5, 20], 3600);
    await limitHit(ctl, keys, 3600);
    const tid = await tenantOfEmail(ctl, email);
    if (tid) {
      c.useTenant(tid);
      const p = await first(c.db, 'SELECT id, name, email FROM persons WHERE email = ? AND active = 1', email);
      if (p) await mailLink(c, { to: p.email, name: p.name, kind: 'reset', token: await issueToken(c, p.id, 'reset') });
    }
  } catch (e) { if (!(e instanceof HttpError)) console.warn('forgot failed', e.message); }
  return { ok: true };
}, { public: true, noCompany: true });

route('POST', '/api/me/language', async (c) => {
  const lang = String((await c.body()).lang || '');
  if (!['nl', 'en'].includes(lang)) throw new HttpError(400, 'Language must be nl or en');
  await run(c.db, 'UPDATE persons SET lang = ? WHERE id = ?', lang, c.user.id);
  return { ok: true };
}, { allowReadOnly: true });
route('POST', '/api/me/password', async (c) => {
  const b = await c.body();
  const p = await first(c.db, 'SELECT pw_hash FROM persons WHERE id = ?', c.user.id);
  if (!(await verifyPassword(String(b.current || ''), p.pw_hash))) throw new HttpError(403, 'Your current password is not correct');
  if (String(b.password || '').length < 8) throw new HttpError(400, 'Use a password of at least 8 characters');
  const mine = await sha256(readCookie(c.req, c.cookieName) || '');
  await c.db.batch([
    c.db.prepare('UPDATE persons SET pw_hash = ? WHERE id = ?').bind(await hashPassword(String(b.password)), c.user.id),
    c.db.prepare('DELETE FROM sessions WHERE person_id = ? AND token_hash != ?').bind(c.user.id, mine),   // (other devices are signed out)
  ]);
  await logAudit(c, 'changed', 'account', c.user.id, c.user.name, 'own password changed');
  return { ok: true };
}, { allowReadOnly: true });
route('POST', '/api/me/email', async (c) => {
  if (c.demo) throw new HttpError(403, 'Not in the example.');
  const b = await c.body(), email = String(b.email || '').trim();
  const p = await first(c.db, 'SELECT pw_hash FROM persons WHERE id = ?', c.user.id);
  if (!(await verifyPassword(String(b.password || ''), p.pw_hash))) throw new HttpError(403, 'Your current password is not correct');
  if (!/^[^@\s]+@[^@\s]+$/.test(email)) throw new HttpError(400, 'Enter a valid e-mail address');
  if (email.toLowerCase() === String(c.user.email).toLowerCase()) throw new HttpError(400, 'That is already your address');
  const ctl = await controlDB(c.env);
  if ((!isExampleAddress(email) && await tenantOfEmail(ctl, email)) || await first(c.db, 'SELECT 1 FROM persons WHERE email = ?', email)) throw new HttpError(409, 'That address is already in use.');
  await run(c.db, "DELETE FROM account_tokens WHERE person_id = ? AND kind = 'email'", c.user.id);
  return mailLink(c, { to: email, name: c.user.name, kind: 'email', token: await issueToken(c, c.user.id, 'email', email) });
}, { allowReadOnly: true });

// ---------------------------------------------------------------- Microsoft sign-in (Entra ID). Off until MS_CLIENT_ID and the secret MS_CLIENT_SECRET exist.
const OAUTH_COOKIE = 'ordovia_oauth';
const go = (url, cookies = []) => { const h = new Headers({ location: url }); for (const ck of cookies) h.append('set-cookie', ck); return new Response(null, { status: 302, headers: h }); };
const oauthCookie = (v, age) => `${OAUTH_COOKIE}=${v}; Path=/api/ms; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;
route('GET', '/api/ms/start', async (c) => {
  if (!msOn(c.env)) throw new HttpError(404, 'Microsoft sign-in is not switched on.');
  const mode = c.url.searchParams.get('mode') || 'login', ctl = await controlDB(c.env);
  let tenantId = null, personId = null, extra = null;
  if (mode === 'link') {
    if (!c.user || !c.tenantId) throw new HttpError(401, 'Please sign in first.');
    tenantId = c.tenantId; personId = c.user.id;
  } else if (mode === 'invite') {
    const tok = String(c.url.searchParams.get('token') || '');
    if (!TENANT_ID.test(tok.slice(0, 12))) throw new HttpError(404, 'This link does not work (any more).');
    c.useTenant(tok.slice(0, 12));
    const t = await openToken(c, tok).catch(() => null);   // (a link of a company that does not exist is just a link that does not work)
    if (!t || t.kind !== 'invite') throw new HttpError(404, 'This link does not work (any more).');
    tenantId = c.tenantId; personId = t.person_id; extra = tok;
  } else if (mode !== 'login') throw new HttpError(400, 'Unknown mode');
  const a = await newAttempt();
  await run(ctl, 'INSERT INTO oauth_states(state, nonce, verifier, mode, tenant_id, person_id, extra, created_at) VALUES (?,?,?,?,?,?,?,?)', a.state, a.nonce, a.verifier, mode, tenantId, personId, extra, now());
  return go(authorizeUrl(c.env, c.url.origin + '/api/ms/callback', a), [oauthCookie(a.state, 600)]);
}, { public: true, noCompany: true, allowReadOnly: true });

route('GET', '/api/ms/callback', async (c) => {
  if (!msOn(c.env)) throw new HttpError(404, 'Microsoft sign-in is not switched on.');
  const q = c.url.searchParams, state = String(q.get('state') || ''), code = String(q.get('code') || ''), home = c.url.origin + '/app/#/';
  const done = (where) => go(home + where, [oauthCookie('', 0)]);
  const ctl = await controlDB(c.env);
  const st = state ? await first(ctl, 'SELECT * FROM oauth_states WHERE state = ?', state) : null;
  if (st) await run(ctl, 'DELETE FROM oauth_states WHERE state = ?', state);   // (an attempt is used once)
  if (!st || q.get('error') || !code || readCookie(c.req, OAUTH_COOKIE) !== state || Date.parse(st.created_at.replace(' ', 'T') + 'Z') < Date.now() - 600000) return done('ms-failed');
  let who;
  try { who = await verifyIdToken(c.env, await exchangeCode(c.env, c.url.origin + '/api/ms/callback', code, st.verifier), st.nonce); } catch (e) { console.warn('microsoft sign-in failed', e.message); return done('ms-failed'); }
  const taken = await first(ctl, 'SELECT tenant_id FROM ms_identities WHERE tid = ? AND oid = ?', who.tid, who.oid);
  const link = async (tenantId, personId) => {   // one Microsoft account <-> one person
    if (taken && (taken.tenant_id !== tenantId || !(await first(c.db, 'SELECT 1 FROM persons WHERE id = ? AND ms_tid = ? AND ms_oid = ?', personId, who.tid, who.oid)))) return false;
    const old = await first(c.db, 'SELECT ms_tid, ms_oid FROM persons WHERE id = ?', personId);
    if (old && old.ms_oid && (old.ms_tid !== who.tid || old.ms_oid !== who.oid)) await run(ctl, 'DELETE FROM ms_identities WHERE tid = ? AND oid = ?', old.ms_tid, old.ms_oid);
    try { await run(c.db, 'UPDATE persons SET ms_tid = ?, ms_oid = ? WHERE id = ?', who.tid, who.oid, personId); } catch { return false; }
    await run(ctl, 'INSERT OR IGNORE INTO ms_identities(tid, oid, tenant_id) VALUES (?,?,?)', who.tid, who.oid, tenantId);
    return true;
  };
  if (st.mode === 'link') {
    if (!c.user || c.tenantId !== st.tenant_id || c.user.id !== st.person_id) return done('ms-failed');
    if (!(await link(c.tenantId, c.user.id))) return done('ms-taken');
    await logAudit(c, 'linked', 'account', c.user.id, c.user.name, 'Microsoft account linked');
    return done('me');
  }
  if (st.mode === 'invite') {
    c.useTenant(st.tenant_id);
    const t = await openToken(c, st.extra).catch(() => null);
    if (!t || t.kind !== 'invite' || t.person_id !== st.person_id) return done('ms-failed');
    if (!(await link(st.tenant_id, t.person_id))) return done('ms-taken');
    await useToken(c, t);
    await run(c.db, 'UPDATE persons SET invited_at = NULL WHERE id = ?', t.person_id);
    c.user = { id: t.person_id, name: t.name }; await logAudit(c, 'accepted', 'account', t.person_id, t.name, 'invitation accepted with a Microsoft account');
    await startSession(c, t.person_id); c.cookies.push(c.tenantCookie());
    return go(home, [oauthCookie('', 0)]);
  }
  // sign in: only a Microsoft account that a person has linked
  if (!taken) return done('ms-unknown');
  c.useTenant(taken.tenant_id);
  const p = await first(c.db, 'SELECT id FROM persons WHERE ms_tid = ? AND ms_oid = ? AND active = 1', who.tid, who.oid);
  if (!p) return done('ms-unknown');
  await startSession(c, p.id); c.cookies.push(c.tenantCookie());
  return go(home, [oauthCookie('', 0)]);
}, { public: true, noCompany: true, allowReadOnly: true });

route('POST', '/api/me/microsoft/unlink', async (c) => {
  const p = await first(c.db, 'SELECT pw_hash, ms_tid, ms_oid FROM persons WHERE id = ?', c.user.id);
  if (!p.ms_oid) return { ok: true };
  if (p.pw_hash === 'invited') throw new HttpError(400, 'You have no password yet. Use “Forgot your password” on the sign-in page to choose one first, so you cannot lock yourself out.');
  await run(c.db, 'UPDATE persons SET ms_tid = NULL, ms_oid = NULL WHERE id = ?', c.user.id);
  await run(await controlDB(c.env), 'DELETE FROM ms_identities WHERE tid = ? AND oid = ?', p.ms_tid, p.ms_oid);
  await logAudit(c, 'unlinked', 'account', c.user.id, c.user.name, 'Microsoft account unlinked');
  return { ok: true };
}, { allowReadOnly: true });

// Local testing only: the mails that would have been sent.
route('GET', '/api/dev/outbox', async (c) => {
  if (c.env.DATA_REGION !== 'local') throw new HttpError(404, 'Unknown endpoint');
  return all(await controlDB(c.env), 'SELECT at, to_addr, subject, body FROM outbox ORDER BY id DESC LIMIT 20');
}, { public: true, noCompany: true });

// ---------------------------------------------------------------- plan & billing (Stripe)
route('GET', '/api/billing', async (c) => billingPage(c), { admin: true });
route('POST', '/api/billing/checkout', async (c) => { if (!billingOn(c.env)) throw new HttpError(503, 'Billing is not switched on yet.'); return startCheckout(c, String((await c.body()).tier || '')); }, { admin: true, allowReadOnly: true });
route('POST', '/api/billing/portal', async (c) => { if (!billingOn(c.env)) throw new HttpError(503, 'Billing is not switched on yet.'); return startPortal(c); }, { admin: true, allowReadOnly: true });
// Stripe tells us what happened; the signature proves it was Stripe.
route('POST', '/api/stripe/webhook', async (c) => {
  if (!c.env.STRIPE_WEBHOOK_SECRET) throw new HttpError(503, 'Billing is not switched on yet.');
  const raw = await c.req.text();
  if (!(await verifySignature(raw, c.req.headers.get('stripe-signature'), c.env.STRIPE_WEBHOOK_SECRET))) throw new HttpError(400, 'Bad signature');
  let ev; try { ev = JSON.parse(raw); } catch { throw new HttpError(400, 'Bad payload'); }
  return handleEvent(c.env, ev);
}, { public: true, noCompany: true, allowReadOnly: true });

// ---------------------------------------------------------------- trust: take everything away, backups, restoring, leaving
async function recordError(env, kind, place, message, tenantId) {
  try {
    const ctl = await controlDB(env), m = String(message || '').slice(0, 200), t = (ms) => new Date(Date.now() - ms).toISOString().slice(0, 19).replace('T', ' ');
    if (await first(ctl, 'SELECT id FROM errors WHERE place = ? AND message = ? AND at > ?', place, m, t(300000))) return;   // (the same problem again within 5 minutes: once is enough)
    await run(ctl, 'INSERT INTO errors(at, kind, place, message, tenant_id) VALUES (?,?,?,?,?)', now(), kind, String(place || '').slice(0, 120), m, tenantId || null);
  } catch (e) { console.warn('could not record error', e.message); }
}
const BACKUPS = 'backups/';
/** A backup of one company's data in its own place in the EU bucket; the last 30 nightly ones are kept. */
async function backupTenant(db, files, label) {
  const date = now().slice(0, 10), key = BACKUPS + (label || date) + '.json';
  const body = JSON.stringify(await snapshot(db));
  await files.put(key, body, { httpMetadata: { contentType: 'application/json' } });
  const nightly = (await files.list({ prefix: BACKUPS, limit: 500 })).objects.map(o => o.key).filter(k => /^backups\/\d{4}-\d{2}-\d{2}\.json$/.test(k)).sort();
  for (const old of nightly.slice(0, Math.max(0, nightly.length - 30))) await files.delete(old);
  return { name: key.slice(BACKUPS.length, -5), size: body.length };
}
const needsCompany = (c) => { if (c.demo || !c.tenantId) throw new HttpError(403, 'Not in the example.'); };
const confirmName = async (c) => {
  const typed = String((await c.body()).confirm || '').trim().toLowerCase();
  if (!typed || typed !== String((await c.settings()).company || '').trim().toLowerCase()) throw new HttpError(400, 'Type the name of the company to confirm.');
};

// Everything the company has, to take away: data.json, a CSV per register, and the files.
route('GET', '/api/admin/export.zip', async (c) => {
  needsCompany(c);
  const company = (await c.settings()).company || 'Ordovia', lang = await langOf(c);
  const { readable, job } = exportZip({ db: c.db, files: c.files, company, lang });
  c.exec.waitUntil(job);
  await logAudit(c, 'exported', 'workspace', null, company, 'full export (ZIP)');
  return new Response(readable, { headers: { 'content-type': 'application/zip', 'content-disposition': `attachment; filename="ordovia-${slugify(company) || 'export'}-${now().slice(0, 10)}.zip"`, 'cache-control': 'no-store' } });
}, { admin: true });
route('GET', '/api/admin/backups', async (c) => {
  needsCompany(c);
  const l = await c.files.list({ prefix: BACKUPS, limit: 500 });
  return l.objects.map(o => ({ name: o.key.slice(BACKUPS.length, -5), size: o.size, at: o.uploaded })).sort((a, b) => (a.name < b.name ? 1 : -1));
}, { admin: true });
route('POST', '/api/admin/backups', async (c) => { needsCompany(c); const r = await backupTenant(c.db, c.files, now().slice(0, 10) + '-manual'); c.note(r.name, 'backup made'); return r; }, { admin: true, allowReadOnly: true });
route('POST', '/api/admin/restore', async (c) => {
  needsCompany(c); await confirmName(c);
  const name = String((await c.body()).name || '');
  if (!/^[A-Za-z0-9-]{4,40}$/.test(name)) throw new HttpError(400, 'Choose a backup.');
  const obj = await c.files.get(BACKUPS + name + '.json');
  if (!obj) throw new HttpError(404, 'That backup does not exist (any more).');
  const snap = JSON.parse(await obj.text());
  await backupTenant(c.db, c.files, 'before-restore-' + now().replace(/[^0-9]/g, '').slice(0, 14));   // (a safety copy of how it is right now)
  const r = await restoreSnapshot(tenantStub(c.env, c.tenantId), c.db, snap);
  await syncIdentities(c.env, c.tenantId, c.db);
  c._dir = c._forms = c._settings = null;
  c.cookies.push(sessionCookie('', 0, c.cookieName));   // everybody signs in again
  return { ok: true, ...r };
}, { admin: true });
// The company leaves: everything is removed, for good.
route('POST', '/api/admin/delete-company', async (c) => {
  needsCompany(c); await confirmName(c);
  if (billingOn(c.env)) {
    const row = await first(await controlDB(c.env), 'SELECT stripe_sub FROM tenants WHERE id = ?', c.tenantId);
    if (row && row.stripe_sub) await stripe(c.env, 'DELETE', '/subscriptions/' + row.stripe_sub).catch(() => {});   // (no more invoices)
  }
  await deleteTenant(c.env, c.tenantId);
  c.cookies.push(sessionCookie('', 0, c.cookieName), sessionCookie('', 0, TENANT_COOKIE));
  return { ok: true };
}, { admin: true, allowReadOnly: true });

// The plans, for the website. A price that is still a placeholder is not shown.
route('GET', '/api/plans', async () => ({ trialDays: TRIAL_DAYS, tiers: TIERS.map(t => ({ id: t.id, name: t.name, maxPeople: t.maxPeople, contact: !!t.contact, priceEur: t.placeholder || t.contact ? null : t.priceEur })) }), { public: true, noCompany: true, allowReadOnly: true });

// Is everything working? Public; shows no data of anybody.
route('GET', '/api/status', async (c) => {
  const comps = [], ctl = await controlDB(c.env).catch(() => null);
  const check = async (name, fn) => { const t0 = Date.now(); try { await fn(); comps.push({ name, ok: true, ms: Date.now() - t0 }); } catch (e) { comps.push({ name, ok: false, ms: Date.now() - t0 }); } };
  await check('database', async () => { await first(ctl, 'SELECT 1 AS x'); });
  await check('files', async () => { if (c.env.FILES_EU) await c.env.FILES_EU.list({ limit: 1 }); });
  const t = (ms) => new Date(Date.now() - ms).toISOString().slice(0, 19).replace('T', ' ');
  const e24 = ctl ? (await first(ctl, 'SELECT COUNT(*) AS n FROM errors WHERE at > ?', t(86400000))).n : null, e1 = ctl ? (await first(ctl, 'SELECT COUNT(*) AS n FROM errors WHERE at > ?', t(3600000))).n : null;
  const status = comps.some(x => !x.ok) ? 'outage' : e1 >= 20 ? 'degraded' : 'operational';
  return { status, at: now(), components: comps, errors_24h: e24, errors_1h: e1 };
}, { public: true, noCompany: true, allowReadOnly: true });
// Problems in the browser (no content, only what went wrong and on which page)
route('POST', '/api/client-error', async (c) => {
  const b = await c.body().catch(() => ({})), ctl = await controlDB(c.env), keys = ['cerr:i:' + clientIp(c.req)];
  try { await limitCheck(ctl, keys, [10], 3600); await limitHit(ctl, keys, 3600); } catch (e) { return { ok: true }; }
  await recordError(c.env, 'browser', String(b.page || '').split('?')[0].replace(/\/\d+/g, '/:id').slice(0, 120), b.message, c.tenantId);
  return { ok: true };
}, { public: true, noCompany: true, allowReadOnly: true });

// ---------------------------------------------------------------- shared lookups
route('GET', '/api/meta', async (c) => {
  const D = await c.dir(), forms = await c.forms();
  const recordCounts = Object.fromEntries((await all(c.db, 'SELECT form_id, COUNT(*) AS n FROM submissions GROUP BY form_id')).map(r => [r.form_id, r.n]));
  // what each form is for: an object class, a register (data worth browsing), or a form that only exists as a step of a process
  const stepForms = new Set(), recordTargets = new Set();
  for (const fl of await all(c.db, "SELECT graph FROM flows WHERE status != 'archived'")) for (const n of parse(fl.graph, { nodes: [] }).nodes) { if (!n.formId) continue; if (n.type === 'record') recordTargets.add(Number(n.formId)); else if (n.type === 'task' || n.type === 'start') stepForms.add(Number(n.formId)); }
  const mayEditForm = await editRights(c);
  const kindOf = (f) => (f.is_class ? 'object' : stepForms.has(f.id) && !recordTargets.has(f.id) ? 'step' : 'register');
  return {
    user: c.user,
    tags: [...D.tags.values()],
    categories: D.categories(),
    people: [...D.persons.values()].filter(p => p.active).map(p => ({ id: p.id, name: p.name, tagIds: [...D.tagIdsOf(p.id)], away_until: p.away_until || null, deputy_id: p.deputy_id || null })),
    areas: await all(c.db, 'SELECT id, name, description, color, owner_id FROM areas ORDER BY name'),
    documents: await all(c.db, "SELECT id, name, kind, area_id, status FROM documents WHERE status != 'archived' ORDER BY name"),
    personFields: await personFields(c),
    forms: forms.filter(f => f.status !== 'archived' || c.user.is_admin).map(f => ({ canEdit: mayEditForm(f), id: f.id, name: f.name, slug: f.slug, description: f.description, fields: f.fields, retired: f.retired, version: f.version, folder_id: f.folder_id || null, records: recordCounts[f.id] || 0, checks: f.checks, area_id: f.area_id, status: f.status, is_class: !!f.is_class, kind: kindOf(f), canView: canViewForm(c.user, D, f), canAdd: f.status === 'archived' ? false : canAddForm(c.user, D, f) })),
    openTasks: (await openTasksFor(c, c.user.id)).length,
  };
});

async function openTasksFor(c, pid) {
  const D = await c.dir();
  const rows = await all(c.db, `SELECT t.id, t.name, t.assignee, t.created_at, t.due_at, t.escalated_at, t.instance_id, i.title AS process, i.vars, i.started_by, f.name AS flow, f.owner_id AS flow_owner
    FROM tasks t JOIN instances i ON i.id = t.instance_id JOIN flows f ON f.id = i.flow_id WHERE t.status = 'open' ORDER BY t.created_at`);
  return rows.filter(t => D.matches(pid, parse(t.assignee, {}), t) || (t.escalated_at && t.flow_owner === pid)).map(t => ({
    escalated: !!t.escalated_at && t.flow_owner === pid && !D.matches(pid, parse(t.assignee, {}), t),
    id: t.id, name: t.name, process: t.process, flow: t.flow, instance_id: t.instance_id, created_at: t.created_at, due_at: t.due_at,
    overdue: !!(t.due_at && t.due_at < now()), assignee: D.describe(parse(t.assignee, {})),
  }));
}

/** May this user look at this process? */
async function canSeeInstance(c, inst) {
  if (c.user.is_admin || inst.started_by === c.user.id) return true;
  if (await first(c.db, 'SELECT 1 FROM instances i JOIN flows f ON f.id = i.flow_id WHERE i.id = ? AND f.owner_id = ?', inst.id, c.user.id)) return true;
  const D = await c.dir();
  const tasks = await all(c.db, 'SELECT assignee, status, completed_by FROM tasks WHERE instance_id = ?', inst.id);
  return tasks.some(t => t.completed_by === c.user.id || (t.status === 'open' && D.matches(c.user.id, parse(t.assignee, {}), inst)));
}

// ---------------------------------------------------------------- home & processes
route('GET', '/api/home', async (c) => {
  const D = await c.dir();
  const flows = (await all(c.db, "SELECT id, name, description, graph, area_id, status FROM flows WHERE status = 'active' OR (status = 'draft' AND ? = 1) ORDER BY name", c.user.is_admin ? 1 : 0)).filter(f => {
    const s = startNode(parse(f.graph, { nodes: [] }));
    return s && tagRule(c.user, D, s.startTags);
  }).map(f => ({ id: f.id, name: f.name, description: f.description, area_id: f.area_id, status: f.status, form_id: (startNode(parse(f.graph, { nodes: [] })) || {}).formId || null, start_fields: (startNode(parse(f.graph, { nodes: [] })) || {}).fields || null, subject_form_id: (startNode(parse(f.graph, { nodes: [] })) || {}).subjectForm || null }));
  const mine = await all(c.db, 'SELECT * FROM v_instances WHERE id IN (SELECT id FROM instances WHERE started_by = ?) ORDER BY created_at DESC LIMIT 8', c.user.id);
  return { tasks: await openTasksFor(c, c.user.id), flows, mine };
});

route('POST', '/api/flows/:id/start', async (c, { id }) => {
  const flow = await first(c.db, 'SELECT * FROM flows WHERE id = ?', Number(id));
  if (!flow) throw new HttpError(404, 'Flow not found');
  let b = {}; try { b = (await c.body()) || {}; } catch { /* an empty body is fine */ }
  return startRun(c, flow, { data: b.data, source: c.viaToken ? 'api' : 'app', ref: b.reference, callback: b.callbackUrl, subject: b.subject });
});

/**
 * Start a run of a process. The one place where runs begin: the app, the API and public web forms all come through here.
 * Checks status, readiness and who may start; validates the request form (the process's input) on the server.
 * opts: { data, source: 'app'|'api'|'web', ref, callback, requester: {name, email} (web: nobody is signed in) }
 */
async function startRun(c, flow, opts) {
  const graph = parse(flow.graph, { nodes: [], edges: [] });
  const forms = await c.forms();
  if (flow.status === 'archived' || (flow.status === 'draft' && !(c.user && c.user.is_admin))) throw new HttpError(409, 'This process is not in use (status: ' + flow.status + ')');
  const errs = FB.logic.lintFlow(graph, forms.filter(f => f.status !== 'archived').map(f => f.id), forms);
  if (errs.length) throw new HttpError(400, 'This process is not ready: ' + errs[0]);
  const D = await c.dir(), s = startNode(graph);
  if (opts.source !== 'web' && !D.hasTags(c.user.id, s.startTags) && !c.user.is_admin) throw new HttpError(403, 'You may not start this process');
  if (opts.callback && !/^https:\/\//.test(opts.callback)) throw new HttpError(400, 'callbackUrl must start with https://');
  const ref = opts.ref == null || opts.ref === '' ? null : String(opts.ref).slice(0, 120);
  const initiator = opts.source === 'web' ? { name: (opts.requester && opts.requester.name) || 'Web form', email: (opts.requester && opts.requester.email) || '' } : D.profile(c.user.id);
  const vars = { initiator, process: flow.name };
  // the object this run is about ("calibrate machine 12"): chosen from the class set on the start step
  let subject = null, subjectForm = null;
  if (s.subjectForm) {
    subjectForm = forms.find(f => f.id === Number(s.subjectForm));
    if (!subjectForm || subjectForm.status === 'archived') throw new HttpError(400, 'This process works on a class that no longer exists.');
    if (opts.source === 'web') throw new HttpError(400, 'A public web form cannot work on an object.');
    const sid = Number(opts.subject);
    if (!Number.isInteger(sid) || sid < 1) throw new HttpError(400, 'Choose the ' + subjectForm.name.toLowerCase() + ' this process is about.');
    const rec = await first(c.db, 'SELECT id, data, person_id FROM submissions WHERE id = ? AND form_id = ?', sid, subjectForm.id);
    if (!rec) throw new HttpError(404, 'That ' + subjectForm.name.toLowerCase() + ' does not exist.');
    if (!(canViewForm(c.user, D, subjectForm) || rec.person_id === c.user.id)) throw new HttpError(403, 'You may not use this ' + subjectForm.name.toLowerCase() + '.');
    const sdata = parse(rec.data, {});
    subject = { ...sdata, id: rec.id, label: recordLabel(subjectForm, rec.id, sdata) };
    vars.subject = subject; vars[subjectForm.slug] = subject;
  }
  let formRes = null, startForm = null;
  if (s.formId) {
    startForm = askForm(forms.find(f => f.id === Number(s.formId)), s, { initiator, process: flow.name });
    formRes = await finalizeForm(c, startForm, opts.data || {}, { initiator });
    if (!formRes.ok) throw new HttpError(422, 'Please check the form', { errors: formRes.errors, formErrors: formRes.formErrors });
  }
  const starter = opts.source === 'web' ? null : c.user.id;
  const iid = await run(c.db, 'INSERT INTO instances(flow_id, flow_version, graph, title, status, vars, started_by, created_at, source, external_ref, callback_url, subject_form_id, subject_id, forms) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    flow.id, flow.version, flow.graph, subject ? flow.name + ' – ' + subject.label : flow.name, 'running', JSON.stringify(vars), starter, now(), opts.source || 'app', ref, opts.callback || null, subjectForm ? subjectForm.id : null, subject ? subject.id : null, JSON.stringify(await pinForms(c, graph, forms)));
  const proc = { id: iid, flowName: flow.name, graph, vars, title: subject ? `${flow.name} – ${subject.label}` : `${flow.name} #${iid}`, status: 'running', started_by: starter, finished_at: null, ref, callback: opts.callback || null };
  const tx = new Tx(c.db);
  const io = await runtimeIO(c, tx, proc);
  io.log(opts.source === 'web' ? `Request received from the web form (${initiator.name}${initiator.email ? ', ' + initiator.email : ''})` : opts.source === 'api' ? `Started through the API by ${c.user.name}${ref ? ' (reference ' + ref + ')' : ''}` : `Started by ${c.user.name}`, starter);
  if (startForm) {
    tx.add('INSERT INTO submissions(form_id, person_id, instance_id, data, created_at, form_version) VALUES (?,?,?,?,?,?)', startForm.id, starter, iid, JSON.stringify(formRes.data), now(), startForm.version);
    for (const st of attachStatements(c, startForm, formRes.data, iid)) tx.stmts.push(st);
    mergeFormData(proc, startForm, formRes.data, formRes.linked);
  }
  advance(proc, s.id, io);
  await finishProc(c, tx, proc);
  const next = c.user ? (await openTasksFor(c, c.user.id)).find(t => t.instance_id === iid) : null;
  return { instanceId: iid, taskId: next ? next.id : null, reference: ref };
}

async function runtimeIO(c, tx, proc) {
  const D = await c.dir();
  const forms = await c.formsMap();
  const st = await c.settings(), hook = st.notify_webhook, hookFormat = st.notify_format;
  const origin = c.url.origin;
  return {
    now, forms, describe: (r) => D.describe(r),
    log: (message, personId) => tx.add('INSERT INTO events(instance_id, person_id, message, created_at) VALUES (?,?,?,?)', proc.id, personId ?? null, message, now()),
    createTask: (t) => {
      tx.add('INSERT INTO tasks(instance_id, node_id, name, form_id, assignee, status, due_at, created_at) VALUES (?,?,?,?,?,?,?,?)',
        proc.id, t.nodeId, t.name, t.formId, JSON.stringify(t.assignee), 'open', t.dueAt, now());
      if (hook) tx.after.push({ url: hook, payload: notifyBody(hookFormat, { event: 'task.created', text: `New task: ${t.name} – ${proc.title} (for ${D.describe(t.assignee)})`, link: origin + '/app/#/', task: t.name, process: proc.title }) });
    },
    createTimer: (t) => tx.add('INSERT INTO timers(instance_id, node_id, name, wake_at, created_at) VALUES (?,?,?,?,?)', proc.id, t.nodeId, t.name, t.wakeAt, now()),
    createRecord: (form, data) => tx.add('INSERT INTO submissions(form_id, person_id, instance_id, data, created_at, form_version) VALUES (?,?,?,?,?,?)', form.id, null, proc.id, JSON.stringify(data), now(), form.version),
    updateRecord: (form, rid, patch) => tx.add('UPDATE submissions SET data = json_patch(data, ?), updated_at = ? WHERE id = ? AND form_id = ?', JSON.stringify(patch), now(), rid, form.id),
    webhook: (url, payload, format) => {
      if (!/^https:\/\//.test(url || '')) return;
      const p = payload && payload.case ? { ...payload, link: origin + '/app/#/processes/' + payload.case.id } : payload;   // a case notification links back to the case
      tx.after.push({ url, payload: format === 'teams' ? notifyBody('teams', p) : p });
    },
  };
}

/** Cases whose waiting time is over continue now. Run hourly (and by an administrator with "check now"). */
async function fireTimers(c) {
  const due = await all(c.db, `SELECT t.id, t.node_id, t.name, i.id AS iid, i.graph, i.vars, i.title, i.status, i.started_by, i.external_ref, i.callback_url, f.name AS flow_name
    FROM timers t JOIN instances i ON i.id = t.instance_id LEFT JOIN flows f ON f.id = i.flow_id WHERE t.fired_at IS NULL AND t.wake_at <= ? ORDER BY t.wake_at LIMIT 25`, now());
  let n = 0;
  for (const t of due) {
    const claim = await c.db.prepare('UPDATE timers SET fired_at = ? WHERE id = ? AND fired_at IS NULL').bind(now(), t.id).run();
    if (!claim.meta.changes || t.status !== 'running') continue;   // (taken by someone else, or the case ended in the meantime)
    const proc = { id: t.iid, flowName: t.flow_name || '', graph: parse(t.graph, { nodes: [], edges: [] }), vars: parse(t.vars, {}), title: t.title, status: t.status, started_by: t.started_by, finished_at: null, ref: t.external_ref, callback: t.callback_url };
    const tx = new Tx(c.db), io = await runtimeIO(c, tx, proc);
    io.log(`Waiting time over at “${t.name}”`);
    advance(proc, t.node_id, io);
    await finishProc(c, tx, proc);
    n++;
  }
  return n;
}
route('POST', '/api/admin/timers/run', async (c) => ({ continued: await fireTimers(c) }), { admin: true });
/** A request-less context for the hourly job, so it uses exactly the same code as a person clicking. */
const cronCtx = (env, exec, tenantId) => { const c = new Ctx(new Request((env.PUBLIC_URL || 'https://ordovia.invalid') + '/cron'), env, exec); c.useTenant(tenantId); return c; };

async function finishProc(c, tx, proc) {
  tx.add('UPDATE instances SET vars = ?, status = ?, title = ?, finished_at = ? WHERE id = ?', JSON.stringify(proc.vars), proc.status, proc.title, proc.finished_at, proc.id);
  await tx.commit();
  if (proc.callback && (proc.status === 'done' || proc.status === 'stuck')) tx.after.push({ url: proc.callback, payload: { event: 'run.' + (proc.status === 'done' ? 'finished' : 'stuck'), run: runInfo(proc, c.url.origin), outputs: publicVars(proc.vars) } });
  if (tx.after.length && !c.demo) c.exec.waitUntil(Promise.all(tx.after.map(h => postJSON(h.url, h.payload))));
}
const publicVars = (vars) => { const o = { ...vars }; delete o.initiator; delete o.process; return o; };
const runInfo = (proc, origin) => ({ id: proc.id, process: proc.flowName, status: proc.status, outcome: (proc.vars || {}).outcome ?? null, reference: proc.ref ?? null, url: origin + '/app/#/processes/' + proc.id });

/** Validate a form submission on the server: types, lookups, calculations, rules. */
async function finalizeForm(c, form, input, context, ownFiles) {
  const D = await c.dir();
  const ids = form.fields.filter(f => f.type === 'record' && input && input[f.key] != null && input[f.key] !== '').map(f => Number(input[f.key])).filter(Number.isInteger);
  const recs = ids.length ? await all(c.db, `SELECT id, form_id, data FROM submissions WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids) : [];
  const fileIds = form.fields.filter(f => f.type === 'file' && input && input[f.key] != null && input[f.key] !== '').map(f => Number(input[f.key])).filter(Number.isInteger);
  const fileRows = fileIds.length ? await all(c.db, `SELECT id, name, uploaded_by, attached_at, form_id FROM files WHERE id IN (${fileIds.map(() => '?').join(',')})`, ...fileIds) : [];
  const forms = await c.formsMap();
  const lookup = (f, id) => {
    if (f.type === 'file') {
      // a file may be attached once: by the person who uploaded it (still loose), or it is already part of this form's records (editing)
      const r = fileRows.find(x => x.id === id);
      return r && ((!r.attached_at && c.user && r.uploaded_by === c.user.id) || (ownFiles && ownFiles.has(id))) ? { label: r.name, data: {} } : null;
    }
    if (f.type === 'person') {
      const p = D.persons.get(id);
      return p && p.active && D.hasTags(id, f.personTags) ? { label: p.name, data: D.profile(id) } : null;
    }
    const r = recs.find(x => x.id === id && x.form_id === Number(f.recordForm));
    if (!r) return null;
    const data = parse(r.data, {});
    return { label: recordLabel(forms.get(r.form_id), r.id, data, f.recordLabel), data };
  };
  return FB.logic.finalize(form, input || {}, context || {}, lookup);
}
/** The statements that make the files of a saved record permanent (they belong to that form, and to the run if there is one). */
function attachStatements(c, form, data, instanceId) {
  return form.fields.filter(f => f.type === 'file' && Number.isInteger(data[f.key])).map(f =>
    c.db.prepare('UPDATE files SET attached_at = COALESCE(attached_at, ?), form_id = ?, instance_id = COALESCE(?, instance_id) WHERE id = ?').bind(now(), form.id, instanceId ?? null, data[f.key]));
}

/** One plain sentence: what happens once this step is done (who gets the next task, or that the process ends). */
function afterwards(graph, nodeId, D) {
  const byId = Object.fromEntries(graph.nodes.map(n => [n.id, n]));
  let id = nodeId;
  for (let hop = 0; hop < 6; hop++) {
    const out = graph.edges.filter(e => e.from === id);
    if (!out.length) return '';
    if (out.length > 1) return 'The process continues depending on what you fill in.';
    const n = byId[out[0].to];
    if (!n) return '';
    if (n.type === 'task') return `Next: “${n.name}” – ${D.describe(n.assignee || { type: 'initiator' })}.`;
    if (n.type === 'end') return `After this the process is finished: ${n.name}.`;
    if (n.type === 'decision') return 'The process continues depending on the outcome.';
    id = n.id;
  }
  return '';
}
route('GET', '/api/tasks/:id', async (c, { id }) => {
  const t = await first(c.db, `SELECT t.*, i.vars, i.forms AS pins, i.title AS process, i.started_by, i.graph, i.id AS iid, i.flow_id, i.status AS istatus, i.created_at AS started_at, sp.name AS starter, fo.owner_id AS flow_owner
    FROM tasks t JOIN instances i ON i.id = t.instance_id LEFT JOIN persons sp ON sp.id = i.started_by LEFT JOIN flows fo ON fo.id = i.flow_id WHERE t.id = ?`, Number(id));
  if (!t) throw new HttpError(404, 'Task not found');
  const inst = { id: t.iid, started_by: t.started_by, vars: t.vars };
  if (!(await canSeeInstance(c, inst))) throw new HttpError(403, 'Not your task');
  const D = await c.dir();
  const node = parse(t.graph, { nodes: [] }).nodes.find(n => n.id === t.node_id) || {};
  const previous = await all(c.db, `SELECT s.id, s.form_id, s.data, s.created_at, tk.name AS task_name, p.name AS who
    FROM submissions s LEFT JOIN tasks tk ON tk.id = s.task_id LEFT JOIN persons p ON p.id = s.person_id WHERE s.instance_id = ? ORDER BY s.id`, t.iid);
  const file = await caseFile(c, { id: t.iid, started_by: t.started_by, vars: t.vars }, parse(t.graph, { nodes: [] }), t.flow_owner);
  void previous;
  return {
    form: t.form_id ? await pinnedForm(c, t.pins, t.form_id).then(f => stepForm(f, node)).catch(() => null) : null,
    task: { id: t.id, name: t.name, status: t.status, form_id: t.form_id, created_at: t.created_at, due_at: t.due_at, completed_at: t.completed_at, instance_id: t.iid, process: t.process },
    instructions: node.instructions || '',
    round: (await first(c.db, 'SELECT count(*) AS n FROM tasks WHERE instance_id = ? AND node_id = ? AND id < ?', t.iid, t.node_id, t.id)).n + 1,
    afterwards: t.status === 'open' ? afterwards(parse(t.graph, { nodes: [], edges: [] }), t.node_id, D) : '',
    case: { id: t.iid, title: t.process, starter: t.starter || '', started_at: t.started_at },
    documents: await docsByIds(c, node.docIds, node.docSections || {}),
    links: (await linksOf(c, { type: 'flow', id: t.flow_id, sub: t.node_id }, parse(t.vars, {}))).out.filter(x => !x.derived),
    assignee: D.describe(parse(t.assignee, {})),
    canComplete: t.status === 'open' && (D.matches(c.user.id, parse(t.assignee, {}), inst) || (!!t.escalated_at && t.flow_owner === c.user.id)),
    escalated: !!t.escalated_at, canReassign: t.status === 'open' && !!(c.user.is_admin || t.flow_owner === c.user.id),
    vars: parse(t.vars, {}),
    previous: file.filter(e => e.task_id !== t.id).map(e => ({ id: e.id, form_id: e.form_id, data: e.data, created_at: e.created_at, task_name: e.name, who: e.who })),
    submission: file.find(e => e.task_id === t.id) ? (e => ({ id: e.id, form_id: e.form_id, data: e.data, created_at: e.created_at, task_name: e.name, who: e.who }))(file.find(e => e.task_id === t.id)) : null,
  };
});

route('POST', '/api/tasks/:id/complete', async (c, { id }) => {
  const b = await c.body();
  const t = await first(c.db, 'SELECT t.*, i.vars, i.forms AS pins, i.title, i.started_by, i.graph, i.status AS istatus, i.external_ref, i.callback_url, f.name AS flow_name, f.owner_id AS flow_owner FROM tasks t JOIN instances i ON i.id = t.instance_id JOIN flows f ON f.id = i.flow_id WHERE t.id = ?', Number(id));
  if (!t) throw new HttpError(404, 'Task not found');
  if (t.status !== 'open') throw new HttpError(409, 'This task is no longer open');
  const D = await c.dir();
  const inst = { id: t.instance_id, started_by: t.started_by, vars: t.vars };
  if (!D.matches(c.user.id, parse(t.assignee, {}), inst) && !(t.escalated_at && t.flow_owner === c.user.id)) throw new HttpError(403, 'This task is assigned to someone else');
  const proc = { id: t.instance_id, flowName: t.flow_name, graph: parse(t.graph, { nodes: [], edges: [] }), vars: parse(t.vars, {}), title: t.title, status: t.istatus, started_by: t.started_by, finished_at: null, ref: t.external_ref, callback: t.callback_url };
  const tx = new Tx(c.db);
  // Guard against double completion inside the same atomic batch.
  tx.add("UPDATE tasks SET status = 'done', completed_by = ?, completed_at = ? WHERE id = ? AND status = 'open'", c.user.id, now(), t.id);
  if (t.form_id) {
    const whole = await pinnedForm(c, t.pins, t.form_id);
    const node = proc.graph.nodes.find(n => n.id === t.node_id) || {};
    const form = askForm(whole, node, proc.vars);
    const res = await finalizeForm(c, form, b.data, proc.vars);
    if (!res.ok) throw new HttpError(422, 'Please check the form', { errors: res.errors, formErrors: res.formErrors });
    tx.add('UPDATE tasks SET data = ? WHERE id = ?', JSON.stringify(res.data), t.id);
    const existing = form.partial ? await first(c.db, 'SELECT id, data FROM submissions WHERE instance_id = ? AND form_id = ? ORDER BY id LIMIT 1', t.instance_id, form.id) : null;
    if (existing) {
      tx.add('UPDATE submissions SET data = ?, updated_at = ?, form_version = ? WHERE id = ?', JSON.stringify({ ...parse(existing.data, {}), ...res.data }), now(), form.version, existing.id);
      tx.add('UPDATE tasks SET submission_id = ? WHERE id = ?', existing.id, t.id);
    } else {
      tx.add('INSERT INTO submissions(form_id, person_id, instance_id, task_id, data, created_at, form_version) VALUES (?,?,?,?,?,?,?)', form.id, c.user.id, t.instance_id, t.id, JSON.stringify(res.data), now(), form.version);
      tx.add('UPDATE tasks SET submission_id = last_insert_rowid() WHERE id = ?', t.id);
    }
    for (const st of attachStatements(c, form, res.data, t.instance_id)) tx.stmts.push(st);
    mergeFormData(proc, form, res.data, res.linked);
  }
  const io = await runtimeIO(c, tx, proc);
  io.log(`Task “${t.name}” completed by ${c.user.name}`, c.user.id);
  advance(proc, t.node_id, io);
  await finishProc(c, tx, proc);
  const next = (await openTasksFor(c, c.user.id)).find(x => x.instance_id === t.instance_id);
  return { instanceId: t.instance_id, taskId: next ? next.id : null };
});

route('GET', '/api/instances', async (c) => {
  const status = c.url.searchParams.get('status') || '';
  const rows = await all(c.db, `SELECT v.*, i.flow_id, i.started_by AS started_by_id FROM v_instances v JOIN instances i ON i.id = v.id ${status ? 'WHERE v.status = ?' : ''} ORDER BY v.created_at DESC LIMIT 500`, ...(status ? [status] : []));
  if (c.user.is_admin) return rows;
  const mineIds = new Set((await all(c.db, 'SELECT DISTINCT instance_id FROM tasks WHERE completed_by = ?', c.user.id)).map(r => r.instance_id));
  (await openTasksFor(c, c.user.id)).forEach(t => mineIds.add(t.instance_id));
  return rows.filter(r => r.started_by_id === c.user.id || mineIds.has(r.id));
});

route('GET', '/api/instances/:id', async (c, { id }) => {
  const raw = await first(c.db, 'SELECT * FROM instances WHERE id = ?', Number(id));
  if (!raw) throw new HttpError(404, 'Process not found');
  if (!(await canSeeInstance(c, raw))) throw new HttpError(403, 'No access to this process');
  const D = await c.dir();
  const [info, tasks, events, subs] = await Promise.all([
    first(c.db, 'SELECT * FROM v_instances WHERE id = ?', raw.id),
    all(c.db, 'SELECT t.id, t.name, t.node_id, t.status, t.assignee, t.due_at, t.completed_at, p.name AS who FROM tasks t LEFT JOIN persons p ON p.id = t.completed_by WHERE instance_id = ? ORDER BY t.id', raw.id),
    all(c.db, 'SELECT message, created_at FROM events WHERE instance_id = ? ORDER BY id', raw.id),
    all(c.db, 'SELECT s.id, s.form_id, s.task_id, s.data, s.created_at, p.name AS who FROM submissions s LEFT JOIN persons p ON p.id = s.person_id WHERE s.instance_id = ? ORDER BY s.id', raw.id),
  ]);
  const ownerId = (await first(c.db, 'SELECT owner_id FROM flows WHERE id = ?', raw.flow_id) || {}).owner_id, seeAll = !!(c.user.is_admin || (ownerId && ownerId === c.user.id));
  const file = await caseFile(c, raw, parse(raw.graph, { nodes: [] }), ownerId);
  const subject = raw.subject_form_id ? { formId: raw.subject_form_id, id: raw.subject_id, form: ((await c.formsMap()).get(raw.subject_form_id) || {}).name || '', label: (parse(raw.vars, {}).subject || {}).label || ('#' + raw.subject_id) } : null;
  return { instance: info, subject, version: raw.flow_version, reference: raw.external_ref, submissions: file.map(e => ({ id: e.id, form_id: e.form_id, task_id: e.task_id, data: e.data, created_at: e.created_at, who: e.who, task_name: e.name })), graph: parse(raw.graph, { nodes: [], edges: [] }), vars: seeAll ? parse(raw.vars, {}) : {}, events,
    tasks: tasks.map(t => ({ ...t, assignee: D.describe(parse(t.assignee, {})) })),
    seeAll,
    timers: await all(c.db, 'SELECT node_id, name, wake_at, fired_at FROM timers WHERE instance_id = ? ORDER BY id', raw.id) };
});

route('DELETE', '/api/instances/:id', async (c, { id }) => { await run(c.db, 'DELETE FROM instances WHERE id = ?', Number(id)); }, { admin: true });

// ---------------------------------------------------------------- records (form data)
route('GET', '/api/forms/:id/records', async (c, { id }) => {
  const form = await c.form(id), D = await c.dir();
  const view = qi('form_' + form.slug);
  const all_ = canViewForm(c.user, D, form);
  const res = await tabular(c.db, `SELECT * FROM ${view} ${all_ ? '' : 'WHERE person_id = ' + Number(c.user.id)} ORDER BY id DESC LIMIT 2000`);
  return { form, ...res, canAdd: canAddForm(c.user, D, form), scope: all_ ? 'all' : 'mine' };
});

route('GET', '/api/forms/:id/options', async (c, { id }) => {
  const form = await c.form(id), D = await c.dir(), forms = await c.formsMap();
  const out = {};
  for (const f of form.fields) {
    if (f.type === 'person') out[f.key] = D.personOptions(f.personTags).map(p => ({ ...p, data: D.profile(p.id) }));
    if (f.type === 'record' && forms.has(Number(f.recordForm))) {
      const target = forms.get(Number(f.recordForm));
      const rows = await all(c.db, 'SELECT id, data FROM submissions WHERE form_id = ? ORDER BY id DESC LIMIT 1000', target.id);
      out[f.key] = rows.map(r => { const data = parse(r.data, {}); return { id: r.id, name: recordLabel(target, r.id, data, f.recordLabel), data }; });
    }
  }
  return out;
});

route('POST', '/api/forms/:id/records', async (c, { id }) => {
  const form = await c.form(id), D = await c.dir();
  if (form.status === 'archived') throw new HttpError(409, 'This form is archived');
  if (!canAddForm(c.user, D, form)) throw new HttpError(403, 'You may not add records to this form directly');
  const b = await c.body();
  const res = await finalizeForm(c, form, b.data, { initiator: D.profile(c.user.id) });
  if (!res.ok) throw new HttpError(422, 'Please check the form', { errors: res.errors, formErrors: res.formErrors });
  const rid = await run(c.db, 'INSERT INTO submissions(form_id, person_id, data, created_at) VALUES (?,?,?,?)', form.id, c.user.id, JSON.stringify(res.data), now());
  const att = attachStatements(c, form, res.data, null); if (att.length) await c.db.batch(att);
  return { id: rid };
});

route('GET', '/api/records/:id', async (c, { id }) => {
  const s = await first(c.db, 'SELECT s.*, p.name AS who FROM submissions s LEFT JOIN persons p ON p.id = s.person_id WHERE s.id = ?', Number(id));
  if (!s) throw new HttpError(404, 'Record not found');
  const form = await c.form(s.form_id), D = await c.dir();
  if (!canViewForm(c.user, D, form) && s.person_id !== c.user.id) throw new HttpError(403, 'No access');
  // Which records in other forms link to this one?
  const linking = (await c.forms()).flatMap(f => f.fields.filter(x => x.type === 'record' && Number(x.recordForm) === form.id).map(x => ({ f, key: x.key })));
  const linkedFrom = [];
  for (const l of linking) {
    const rows = await all(c.db, `SELECT id FROM submissions WHERE form_id = ? AND json_extract(data, '$.${l.key}') = ? ORDER BY id DESC LIMIT 50`, l.f.id, s.id);
    rows.forEach(r => linkedFrom.push({ formId: l.f.id, form: l.f.name, id: r.id }));
  }
  return { record: { ...s, data: parse(s.data, {}) }, form, linkedFrom, canEdit: !!c.user.is_admin };
});

route('PUT', '/api/records/:id', async (c, { id }) => {
  const s = await first(c.db, 'SELECT * FROM submissions WHERE id = ?', Number(id));
  if (!s) throw new HttpError(404, 'Record not found');
  const form = await c.form(s.form_id), D = await c.dir();
  const b = await c.body();
  const own = new Set(form.fields.filter(f => f.type === 'file').map(f => parse(s.data, {})[f.key]).filter(Number.isInteger));
  const res = await finalizeForm(c, form, b.data, { initiator: D.profile(s.person_id || c.user.id) }, own);
  if (!res.ok) throw new HttpError(422, 'Please check the form', { errors: res.errors, formErrors: res.formErrors });
  await run(c.db, 'UPDATE submissions SET data = ?, updated_at = ? WHERE id = ?', JSON.stringify(res.data), now(), s.id);
  const att = attachStatements(c, form, res.data, s.instance_id); if (att.length) await c.db.batch(att);
}, { admin: true });

route('DELETE', '/api/records/:id', async (c, { id }) => { await c.db.batch([c.db.prepare('DELETE FROM submissions WHERE id = ?').bind(Number(id)), c.db.prepare("DELETE FROM links WHERE (a_type = 'object' AND a_id = ?1) OR (b_type = 'object' AND b_id = ?1)").bind(Number(id))]); }, { admin: true });

/** Local editors may create things, but only in a department they own. */
async function ownsAreaOrAdmin(c, areaId) {
  if (c.user.is_admin) return;
  if (!areaId || !(await first(c.db, 'SELECT 1 FROM areas WHERE id = ? AND owner_id = ?', Number(areaId), c.user.id))) throw new HttpError(403, 'Choose one of the departments you own');
}
/** Which items (processes / forms) this person may change: their own and those of the departments they own. Administrators: all. */
async function editRights(c) {
  if (c.user.is_admin) return () => true;
  const mine = new Set((await all(c.db, 'SELECT id FROM areas WHERE owner_id = ?', c.user.id)).map(r => r.id));
  return (row) => !!(row && ((row.owner_id && row.owner_id === c.user.id) || (row.area_id && mine.has(row.area_id))));
}
// ---------------------------------------------------------------- handbook (process documentation)
route('GET', '/api/handbook', async (c) => {
  const mayEdit = await editRights(c);
  const rows = await all(c.db, `SELECT f.id, f.name, f.description, f.doc, f.version, f.updated_at, f.graph, f.area_id, f.status, f.owner_id, f.review_months, f.reviewed_at, f.folder_id, p.name AS owner_name
    FROM flows f LEFT JOIN persons p ON p.id = f.owner_id WHERE f.status != 'archived' ORDER BY f.name`);
  return rows.filter(f => f.status === 'active' || mayEdit(f)).map(f => { const g = parse(f.graph, { nodes: [] }), due = reviewDueAt(f); return { id: f.id, name: f.name, description: f.description, doc: parse(f.doc, {}), version: f.version, updated_at: f.updated_at,
    area_id: f.area_id, folder_id: f.folder_id || null, status: f.status, canEdit: mayEdit(f), owner: f.owner_name || '', reviewDue: due, overdue: !!(due && due < now().slice(0, 10)), steps: g.nodes.filter(n => n.type === 'task').length }; });
});
route('GET', '/api/handbook/:id', async (c, { id }) => {
  const f = await first(c.db, 'SELECT f.*, p.name AS owner_name, a.name AS area_name FROM flows f LEFT JOIN persons p ON p.id = f.owner_id LEFT JOIN areas a ON a.id = f.area_id WHERE f.id = ?', Number(id));
  const mayEdit = await editRights(c);
  if (!f || (f.status !== 'active' && !mayEdit(f))) throw new HttpError(404, 'Process not found');
  const D = await c.dir(), forms = await c.formsMap();
  const graph = parse(f.graph, { nodes: [], edges: [] });
  const stats = await first(c.db, "SELECT count(*) AS runs, sum(status = 'running') AS running, round(avg(hours), 1) AS avg_hours FROM v_instances WHERE flow = ?", f.name);
  const steps = graph.nodes.map(n => ({
    id: n.id, type: n.type, name: n.name, instructions: n.instructions || '',
    responsible: n.type === 'task' ? D.describe(n.assignee || { type: 'initiator' }) : '',
    form: n.formId && forms.get(Number(n.formId)) ? forms.get(Number(n.formId)).name : '',
    dueHours: n.dueHours || null, docIds: n.docIds || [], docSections: n.docSections || {},
    next: graph.edges.filter(e => e.from === n.id).map(e => ({ to: (graph.nodes.find(x => x.id === e.to) || {}).name, when: e.label || e.condition || '' })),
  }));
  const due = reviewDueAt(f);
  const docMap = new Map((await docsByIds(c, [...new Set(steps.flatMap(x => x.docIds))])).map(d => [d.id, d]));
  for (const x of steps) x.links = (await linksOf(c, { type: 'flow', id: f.id, sub: x.id })).out.filter(l => !l.derived);
  steps.forEach(x => { x.documents = x.docIds.map(i => docMap.get(i) && { ...docMap.get(i), section: String(x.docSections[i] || '') }).filter(Boolean); });
  return { id: f.id, name: f.name, description: f.description, doc: parse(f.doc, {}), version: f.version, updated_at: f.updated_at, graph, steps, stats,
    status: f.status, area_id: f.area_id, area: f.area_name || '', owner_id: f.owner_id, owner: f.owner_name || '', reviewMonths: f.review_months, reviewedAt: f.reviewed_at, reviewDue: due, overdue: !!(due && due < now().slice(0, 10)),
    canReview: !!(c.user.is_admin || (f.owner_id && f.owner_id === c.user.id)), canEdit: mayEdit(f),
    revisions: (await all(c.db, 'SELECT v.version, v.saved_at, v.note, v.changes, p.name AS who FROM flow_versions v LEFT JOIN persons p ON p.id = v.saved_by WHERE v.flow_id = ? ORDER BY v.id DESC LIMIT 15', f.id)).map(r => ({ version: r.version, saved_at: r.saved_at, who: r.who || '', note: r.note || '', changes: parse(r.changes, []) })) };
});
// "I have read this process and it is still right": restarts the review clock (admin or the process owner)
route('POST', '/api/flows/:id/review', async (c, { id }) => {
  const f = await first(c.db, 'SELECT id, name, owner_id FROM flows WHERE id = ?', Number(id));
  if (!f) throw new HttpError(404, 'Process not found');
  if (!c.user.is_admin && f.owner_id !== c.user.id) throw new HttpError(403, 'Only the owner or an administrator can mark a process as reviewed');
  await run(c.db, 'UPDATE flows SET reviewed_at = ? WHERE id = ?', now(), f.id);
  await logAudit(c, 'reviewed', 'flow', f.id, f.name);
  return { ok: true };
});

// ---------------------------------------------------------------- dashboards
route('GET', '/api/dashboards', async (c) => {
  const D = await c.dir();
  return (await all(c.db, 'SELECT * FROM dashboards ORDER BY name')).map(d => ({ ...d, widgets: parse(d.widgets, []), access: parse(d.access, {}) }))
    .filter(d => tagRule(c.user, D, d.access.viewTags) && (d.status !== 'archived' || c.user.is_admin)).map(d => ({ id: d.id, name: d.name, widgets: d.widgets.length, area_id: d.area_id, folder_id: d.folder_id || null, status: d.status, owner_id: d.owner_id, updated_at: d.updated_at }));
});
route('GET', '/api/dashboards/:id', async (c, { id }) => {
  const d = await first(c.db, 'SELECT * FROM dashboards WHERE id = ?', Number(id));
  if (!d) throw new HttpError(404, 'Dashboard not found');
  const D = await c.dir();
  const access = parse(d.access, {});
  if (!tagRule(c.user, D, access.viewTags) || (d.status === 'archived' && !c.user.is_admin)) throw new HttpError(403, 'No access to this dashboard');
  const widgets = parse(d.widgets, []);
  const results = {};
  await Promise.all(widgets.map(async w => { results[w.id] = await runWidget(c, w); }));
  return { id: d.id, name: d.name, widgets, access, results, canEdit: !!c.user.is_admin, area_id: d.area_id, status: d.status, owner_id: d.owner_id };
});
async function runWidget(c, w) {
  try { const sql = FB.logic.widgetSQL(w); if (!sql) return { columns: [], values: [] }; return await tabular(c.db, assertSelect(sql)); }
  catch (e) { return { error: e.message.replace(/^D1_ERROR: /, '') }; }
}
route('POST', '/api/admin/query', async (c) => runWidget(c, (await c.body()).widget || {}), { admin: true });
route('POST', '/api/admin/dashboards', async (c) => {
  const b = await c.body();
  return { id: await run(c.db, 'INSERT INTO dashboards(name, widgets, area_id, status, owner_id, updated_at) VALUES (?,?,?,?,?,?)', String(b.name || 'New dashboard').slice(0, 120), '[]', await areaOf(c, b.area_id), 'active', c.user.id, now()) };
}, { admin: true });
route('PUT', '/api/admin/dashboards/:id', async (c, { id }) => {
  const b = await c.body();
  const old = await first(c.db, 'SELECT * FROM dashboards WHERE id = ?', Number(id));
  if (!old) throw new HttpError(404, 'Dashboard not found');
  await run(c.db, 'UPDATE dashboards SET name = ?, widgets = ?, access = ?, area_id = ?, status = ?, owner_id = ?, updated_at = ? WHERE id = ?', String(b.name || 'Dashboard').slice(0, 120), JSON.stringify(b.widgets || []), JSON.stringify(b.access || {}),
    b.area_id === undefined ? old.area_id : await areaOf(c, b.area_id), cleanStatus(b.status, old.status), b.owner_id === undefined ? old.owner_id : await personOf(c, b.owner_id), now(), old.id);
}, { admin: true });
route('DELETE', '/api/admin/dashboards/:id', async (c, { id }) => {
  const d = await first(c.db, 'SELECT id, name, status FROM dashboards WHERE id = ?', Number(id));
  if (!d) throw new HttpError(404, 'Dashboard not found');
  if (d.status !== 'archived') throw new HttpError(409, 'Archive the dashboard first: archived items can be deleted for good.');
  c.note(d.name); await run(c.db, 'DELETE FROM dashboards WHERE id = ?', d.id);
}, { admin: true });

// ---------------------------------------------------------------- admin: forms
route('GET', '/api/admin/forms', async (c) => {
  const counts = Object.fromEntries((await all(c.db, 'SELECT form_id, count(*) AS n FROM submissions GROUP BY form_id')).map(r => [r.form_id, r.n]));
  const flows = (await all(c.db, 'SELECT name, graph, status FROM flows')).map(fl => ({ name: fl.name, status: fl.status, forms: new Set(parse(fl.graph, { nodes: [] }).nodes.map(n => Number(n.formId)).filter(Boolean)) }));
  return (await c.forms()).map(f => ({ id: f.id, name: f.name, slug: f.slug, description: f.description, fields: f.fields.length, records: counts[f.id] || 0, updated_at: f.updated_at, area_id: f.area_id, folder_id: f.folder_id || null, status: f.status, owner_id: f.owner_id, is_class: !!f.is_class,
    usedIn: flows.filter(fl => fl.status !== 'archived' && fl.forms.has(f.id)).length }));
}, { admin: true });
route('GET', '/api/admin/forms/:id', async (c, { id }) => {
  const forms = await c.forms();
  const f = await c.form(id);
  const usedIn = (await all(c.db, 'SELECT id, name, graph, status FROM flows')).filter(fl => parse(fl.graph, { nodes: [] }).nodes.some(n => Number(n.formId) === f.id)).map(fl => ({ id: fl.id, name: fl.name, status: fl.status }));
  const usedByForms = forms.filter(x => x.id !== f.id && x.fields.some(fd => fd.type === 'record' && Number(fd.recordForm) === f.id)).map(x => ({ id: x.id, name: x.name }));
  const usedInDash = (await all(c.db, 'SELECT id, name, widgets FROM dashboards')).filter(d => String(d.widgets).includes('form_' + f.slug)).map(d => ({ id: d.id, name: d.name }));
  return { form: f, others: forms.filter(x => x.id !== f.id).map(x => ({ id: x.id, name: x.name, fields: x.fields })), usedIn, usedByForms, usedInDash };
}, { admin: true, edits: 'form' });
route('POST', '/api/admin/forms', async (c) => {
  const b = await c.body();
  await ownsAreaOrAdmin(c, b.area_id);
  const name = String(b.name || '').trim().slice(0, 120);
  if (!name) throw new HttpError(400, 'Name required');
  let slug = slugify(name), n = 2;
  while (await first(c.db, 'SELECT 1 FROM forms WHERE slug = ?', slug)) slug = slugify(name) + '_' + n++;
  const id = await run(c.db, 'INSERT INTO forms(name, slug, description, fields, access, area_id, status, owner_id, updated_at) VALUES (?,?,?,?,?,?,?,?,?)', name, slug, '', '[]', '{}', await areaOf(c, b.area_id), 'draft', c.user.id, now());
  await c.db.batch(formViewSQL({ id, slug, fields: [] }).map(s => c.db.prepare(s)));
  return { id };
}, { admin: true, edits: 'create' });
// ---- revisions of forms: every change that matters is a new version, and a change may not break a process
async function ensureFormVersion(c, f) {
  await c.db.prepare("INSERT INTO form_versions(form_id, version, name, fields, checks, saved_at, note, changes) SELECT ?1, ?2, ?3, ?4, ?5, ?6, '', '[]' WHERE NOT EXISTS (SELECT 1 FROM form_versions WHERE form_id = ?1 AND version = ?2)")
    .bind(f.id, f.version, f.name, JSON.stringify(f.fields), JSON.stringify(f.checks), now()).run();
}
/** The versions of the forms a process uses, fixed when a case starts: {formId: version}. */
async function pinForms(c, graph, forms) {
  const pins = {};
  for (const n of graph.nodes || []) for (const fid of [n.formId, n.subjectForm]) {
    const f = fid && forms.find(x => x.id === Number(fid));
    if (f && !pins[f.id]) { await ensureFormVersion(c, f); pins[f.id] = f.version; }
  }
  return pins;
}
/** The form as it was when the case started (a running case does not feel later changes). */
async function pinnedForm(c, pinsJson, formId) {
  const live = await c.form(formId), v = parse(pinsJson, {})[live.id];
  if (!v || v === live.version) return live;
  const row = await first(c.db, 'SELECT fields, checks FROM form_versions WHERE form_id = ? AND version = ?', live.id, v);
  return row ? { ...live, fields: parse(row.fields, []), checks: parse(row.checks, []), version: v } : live;
}
/** Which processes would stop working with this form? Only what is NEW counts: a process that already had problems is not blamed for them. */
async function formImpact(c, oldForm, newForm) {
  const all_ = await c.forms(), swap = (list, f) => list.map(x => (x.id === f.id ? f : x));
  const live = (list) => list.filter(x => x.status !== 'archived').map(x => x.id);
  const before = all_, after = swap(all_, newForm), out = [];
  for (const fl of await all(c.db, "SELECT id, name, status, graph FROM flows WHERE status != 'archived'")) {
    const g = parse(fl.graph, { nodes: [], edges: [] });
    if (!g.nodes.some(n => Number(n.formId) === newForm.id || Number(n.subjectForm) === newForm.id)) continue;
    const was = new Set(FB.logic.lintFlow(g, live(before), before)), now_ = FB.logic.lintFlow(g, live(after), after).filter(x => !was.has(x));
    out.push({ id: fl.id, name: fl.name, status: fl.status, issues: now_ });
  }
  void oldForm;
  return out;
}
route('PUT', '/api/admin/forms/:id', async (c, { id }) => {
  const old = await c.form(id);
  const b = await c.body();
  if (!c.user.is_admin) { delete b.owner_id; delete b.area_id; delete b.is_class; }
  const form = { ...old, name: String(b.name || old.name).slice(0, 120), description: String(b.description || ''), fields: Array.isArray(b.fields) ? b.fields : [], checks: Array.isArray(b.checks) ? b.checks : [], access: b.access && typeof b.access === 'object' ? b.access : old.access,
    area_id: b.area_id === undefined ? old.area_id : await areaOf(c, b.area_id), status: cleanStatus(b.status, old.status), owner_id: b.owner_id === undefined ? old.owner_id : await personOf(c, b.owner_id),
    is_class: b.is_class === undefined ? old.is_class : (b.is_class ? 1 : 0) };
  if (form.status === 'archived' && old.status !== 'archived') {
    const active = (await all(c.db, "SELECT name, graph FROM flows WHERE status = 'active'")).filter(fl => parse(fl.graph, { nodes: [] }).nodes.some(n => Number(n.formId) === form.id));
    if (active.length) throw new HttpError(409, 'This form is used by active process' + (active.length > 1 ? 'es' : '') + ': ' + active.map(a => a.name).join(', ') + '. Change those first.');
  }
  const problems = FB.logic.lint(form);
  if (problems.length) throw new HttpError(400, problems[0], { problems });
  if (form.status === 'active' && old.status !== 'active' && !form.area_id) throw new HttpError(409, NEEDS_HOME);
  return saveForm(c, old, form, String(b.note || '').slice(0, 300));
}, { admin: true, edits: 'form' });
/** Store a changed form: guard the data, check the processes, make a new version, keep the removed fields known. */
async function saveForm(c, old, form, note) {
  const d = diffForm(old, form);
  if (d.typeChanged.length) {
    const n = (await first(c.db, 'SELECT COUNT(*) AS n FROM submissions WHERE form_id = ?', form.id)).n;
    const bad = n ? d.typeChanged.find(t => !typeCompatible(t.from, t.to)) : null;
    if (bad) throw new HttpError(409, `The type of “${bad.label}” can not change from ${bad.from} to ${bad.to}: ${n} filled-in form${n === 1 ? '' : 's'} already hold data in it. Add a new field instead.`);
  }
  const impact = d.changes.length ? await formImpact(c, old, form) : [];
  const breaking = impact.filter(x => x.status === 'active' && x.issues.length);
  if (breaking.length) throw new HttpError(409, `This change would stop the process “${breaking[0].name}” from working: ${breaking[0].issues[0]}`, { impact: breaking });
  const version = d.changes.length ? old.version + 1 : old.version;
  form.version = version; form.retired = mergeRetired(old.retired, d.removed, form.fields);
  await ensureFormVersion(c, old);   // (the version we leave behind is always in the history)
  const st = [
    c.db.prepare('UPDATE forms SET name = ?, description = ?, fields = ?, checks = ?, access = ?, area_id = ?, status = ?, owner_id = ?, is_class = ?, version = ?, retired = ?, updated_at = ? WHERE id = ?')
      .bind(form.name, form.description, JSON.stringify(form.fields), JSON.stringify(form.checks), JSON.stringify(form.access), form.area_id, form.status, form.owner_id, form.is_class ? 1 : 0, version, JSON.stringify(form.retired), now(), form.id),
    ...formViewSQL(form).map(s => c.db.prepare(s)),
  ];
  if (d.changes.length) st.push(c.db.prepare('INSERT INTO form_versions(form_id, version, name, fields, checks, saved_at, saved_by, note, changes) VALUES (?,?,?,?,?,?,?,?,?)')
    .bind(form.id, version, form.name, JSON.stringify(form.fields), JSON.stringify(form.checks), now(), c.user.id, note, JSON.stringify(d.changes)));
  await c.db.batch(st);
  if (d.changes.length) c.note(form.name, 'version ' + version + ': ' + d.changes.slice(0, 3).join('; '));
  return { version, changes: d.changes, impact: impact.filter(x => x.issues.length) };
}
route('GET', '/api/admin/forms/:id/versions', async (c, { id }) => {
  const f = await c.form(id); await ensureFormVersion(c, f);
  const rows = await all(c.db, 'SELECT v.version, v.name, v.saved_at, v.note, v.changes, p.name AS who, v.fields FROM form_versions v LEFT JOIN persons p ON p.id = v.saved_by WHERE v.form_id = ? ORDER BY v.version DESC', f.id);
  const counts = Object.fromEntries((await all(c.db, 'SELECT form_version AS v, COUNT(*) AS n FROM submissions WHERE form_id = ? GROUP BY form_version', f.id)).map(r => [r.v ?? 0, r.n]));
  const running = Object.fromEntries((await all(c.db, "SELECT json_extract(forms, '$.' || ?) AS v, COUNT(*) AS n FROM instances WHERE status = 'running' AND json_extract(forms, '$.' || ?) IS NOT NULL GROUP BY 1", String(f.id), String(f.id))).map(r => [r.v, r.n]));
  return { current: f.version, versions: rows.map(r => ({ version: r.version, name: r.name, saved_at: r.saved_at, who: r.who, note: r.note || '', changes: parse(r.changes, []), fields: parse(r.fields, []).filter(x => x.type !== 'heading').length, records: counts[r.version] || 0, runningCases: running[r.version] || 0 })) };
}, { admin: true, edits: 'form' });
route('POST', '/api/admin/forms/:id/restore', async (c, { id }) => {
  const old = await c.form(id), v = Number((await c.body()).version);
  const row = await first(c.db, 'SELECT * FROM form_versions WHERE form_id = ? AND version = ?', old.id, v);
  if (!row) throw new HttpError(404, 'Version not found');
  const form = { ...old, name: row.name, fields: parse(row.fields, []), checks: parse(row.checks, []) };
  return saveForm(c, old, form, 'Restored version ' + v);
}, { admin: true, edits: 'form' });
route('DELETE', '/api/admin/forms/:id', async (c, { id }) => {
  const f = await c.form(id);
  if (f.status !== 'archived') throw new HttpError(409, 'Archive the form first: archived items can be deleted for good.');
  c.note(f.name);
  const used = (await all(c.db, 'SELECT name, graph FROM flows')).filter(fl => parse(fl.graph, { nodes: [] }).nodes.some(n => Number(n.formId) === f.id));
  if (used.length) throw new HttpError(409, 'Form is used in flow: ' + used.map(u => u.name).join(', '));
  await c.db.batch([c.db.prepare('DELETE FROM forms WHERE id = ?').bind(f.id), c.db.prepare(`DROP VIEW IF EXISTS ${qi('form_' + f.slug)}`)]);
}, { admin: true });

// ---------------------------------------------------------------- admin: flows
route('GET', '/api/admin/flows', async (c) => {
  const allForms = await c.forms(), forms = allForms.filter(f => f.status !== 'archived').map(f => f.id);
  const stats = Object.fromEntries((await all(c.db, "SELECT flow_id, count(*) AS n, sum(status = 'running') AS r FROM instances GROUP BY flow_id")).map(r => [r.flow_id, r]));
  return (await all(c.db, 'SELECT * FROM flows ORDER BY name')).map(f => {
    const g = parse(f.graph, { nodes: [], edges: [] }), due = reviewDueAt(f);
    return { id: f.id, name: f.name, description: f.description, version: f.version, steps: g.nodes.length, issues: FB.logic.lintFlow(g, forms, allForms).length, runs: stats[f.id]?.n || 0, running: stats[f.id]?.r || 0,
      area_id: f.area_id, folder_id: f.folder_id || null, status: f.status, owner_id: f.owner_id, reviewDue: due, overdue: !!(due && due < now().slice(0, 10)), updated_at: f.updated_at,
      startForm: (startNode(g) || {}).formId || null, publicToken: (startNode(g) || {}).publicEnabled ? (startNode(g) || {}).publicToken || null : null };
  });
}, { admin: true });
route('GET', '/api/admin/flows/:id', async (c, { id }) => {
  const f = await first(c.db, 'SELECT * FROM flows WHERE id = ?', Number(id));
  if (!f) throw new HttpError(404, 'Flow not found');
  const allForms = await c.forms(), forms = allForms.filter(x => x.status !== 'archived').map(x => x.id);
  return { ...f, graph: parse(f.graph, { nodes: [], edges: [] }), doc: parse(f.doc, {}), issues: FB.logic.lintFlow(parse(f.graph, { nodes: [], edges: [] }), forms, allForms), reviewDue: reviewDueAt(f) };
}, { admin: true, edits: 'flow' });
route('POST', '/api/admin/flows', async (c) => {
  const b = await c.body();
  await ownsAreaOrAdmin(c, b.area_id);
  const graph = { nodes: [{ id: 'n1', type: 'start', name: 'Start', x: 80, y: 160 }, { id: 'n2', type: 'end', name: 'Done', x: 460, y: 160 }], edges: [{ id: 'e1', from: 'n1', to: 'n2' }] };
  const fid = await run(c.db, 'INSERT INTO flows(name, description, graph, doc, version, area_id, status, owner_id, review_months, updated_at) VALUES (?,?,?,?,1,?,?,?,12,?)',
    String(b.name || 'New process').slice(0, 120), '', JSON.stringify(graph), '{}', await areaOf(c, b.area_id), 'draft', c.user.id, now());
  await snapshotFlow(c, { id: fid, name: String(b.name || 'New process'), graph: JSON.stringify(graph), doc: '{}', version: 1, note: '', changes: [] });
  return { id: fid };
}, { admin: true, edits: 'create' });
route('PUT', '/api/admin/flows/:id', async (c, { id }) => {
  const f = await first(c.db, 'SELECT * FROM flows WHERE id = ?', Number(id));
  if (!f) throw new HttpError(404, 'Flow not found');
  const b = await c.body();
  if (!c.user.is_admin) { delete b.owner_id; delete b.area_id; }   // a local editor changes the content, not whose it is
  const graphObj = b.graph || { nodes: [], edges: [] };
  const st0 = startNode(graphObj);
  if (st0 && st0.publicEnabled && !/^(?:[a-f0-9]{12})?[a-f0-9]{24}$/.test(st0.publicToken || '')) st0.publicToken = (c.tenantId || '') + randomToken().slice(0, 24);   // (the public link: unguessable, made by the server)
  if (st0 && !st0.publicEnabled) delete st0.publicToken;
  for (const n of graphObj.nodes || []) {   // what a step asks and who may see it: keep only what makes sense
    if (n.visibleTo && !['doer', 'tags'].includes(n.visibleTo.type)) delete n.visibleTo;
    if (n.visibleTo && n.visibleTo.type === 'tags') n.visibleTo = { type: 'tags', tagIds: (n.visibleTo.tagIds || []).map(Number).filter(Number.isInteger) };
    if (Array.isArray(n.fields)) n.fields = [...new Set(n.fields.map(String))]; else delete n.fields;
    if (!['task', 'start'].includes(n.type)) delete n.fields;
    if (n.type !== 'task') delete n.visibleTo;
  }
  const graph = JSON.stringify(graphObj);
  const version = graph !== f.graph ? f.version + 1 : f.version; // running processes keep their own snapshot
  const allForms = await c.forms();
  const issues = FB.logic.lintFlow(graphObj, allForms.filter(x => x.status !== 'archived').map(x => x.id), allForms);
  let status = cleanStatus(b.status, f.status), note = '';
  if (status === 'active' && f.status !== 'active' && !(b.area_id === undefined ? f.area_id : b.area_id)) throw new HttpError(409, NEEDS_HOME);
  if (status === 'active' && issues.length) {
    if (f.status === 'active') { status = 'draft'; note = 'Saved as draft: an active process may not have open issues (' + issues[0] + ')'; }
    else throw new HttpError(400, 'Fix the issues before activating this process: ' + issues[0], { issues });
  }
  const months = b.review_months === undefined ? f.review_months : Math.max(0, Math.min(60, Math.floor(Number(b.review_months)) || 0));
  await run(c.db, 'UPDATE flows SET name = ?, description = ?, graph = ?, doc = ?, version = ?, area_id = ?, status = ?, owner_id = ?, review_months = ?, updated_at = ? WHERE id = ?',
    String(b.name || f.name).slice(0, 120), String(b.description || ''), graph, JSON.stringify(b.doc || {}), version,
    b.area_id === undefined ? f.area_id : await areaOf(c, b.area_id), status, b.owner_id === undefined ? f.owner_id : await personOf(c, b.owner_id), months, now(), f.id);
  const fname = (fid) => (allForms.find(x => x.id === Number(fid)) || {}).name || '';
  const changes = version !== f.version ? diffFlow(parse(f.graph, { nodes: [], edges: [] }), graphObj, fname) : [];
  if (version !== f.version) await snapshotFlow(c, { id: f.id, name: String(b.name || f.name), graph, doc: JSON.stringify(b.doc || {}), version, note: String(b.note || '').slice(0, 300), changes });
  if (version !== f.version && changes.length) c.note(String(b.name || f.name), 'version ' + version + ': ' + changes.slice(0, 3).join('; '));
  if (status !== f.status) c.note(String(b.name || f.name), 'Status: ' + f.status + ' → ' + status);
  return { version, issues, status, note, graph: graphObj, changes };
}, { admin: true, edits: 'flow' });
route('DELETE', '/api/admin/flows/:id', async (c, { id }) => {
  const f = await first(c.db, 'SELECT id, name, status FROM flows WHERE id = ?', Number(id));
  if (!f) throw new HttpError(404, 'Flow not found');
  if (f.status !== 'archived') throw new HttpError(409, 'Archive the process first: archived items can be deleted for good.');
  const n = (await first(c.db, 'SELECT count(*) AS n FROM instances WHERE flow_id = ?', f.id)).n;
  c.note(f.name, n ? n + ' process run(s) deleted with it' : '');
  await c.db.batch([c.db.prepare('DELETE FROM flows WHERE id = ?').bind(f.id), c.db.prepare("DELETE FROM links WHERE (a_type = 'flow' AND a_id = ?1) OR (b_type = 'flow' AND b_id = ?1)").bind(f.id)]);
}, { admin: true });

/** Remember a flow's state at this version (history to look at or restore). Keeps the last 40. */
async function snapshotFlow(c, f) {
  await c.db.batch([
    c.db.prepare('INSERT INTO flow_versions(flow_id, version, name, graph, doc, saved_at, saved_by, note, changes) VALUES (?,?,?,?,?,?,?,?,?)').bind(f.id, f.version, f.name, f.graph, f.doc, now(), c.user.id, f.note || '', JSON.stringify(f.changes || [])),
    c.db.prepare('DELETE FROM flow_versions WHERE flow_id = ? AND id NOT IN (SELECT id FROM flow_versions WHERE flow_id = ? ORDER BY id DESC LIMIT 40)').bind(f.id, f.id),
  ]);
}
route('GET', '/api/admin/flows/:id/versions', async (c, { id }) => {
  const rows = await all(c.db, 'SELECT v.id, v.version, v.name, v.saved_at, v.note, v.changes, p.name AS who, v.graph FROM flow_versions v LEFT JOIN persons p ON p.id = v.saved_by WHERE v.flow_id = ? ORDER BY v.id DESC', Number(id));
  return rows.map(r => { const g = parse(r.graph, { nodes: [] }); return { id: r.id, version: r.version, name: r.name, saved_at: r.saved_at, who: r.who, note: r.note || '', changes: parse(r.changes, []), steps: g.nodes.length, tasks: g.nodes.filter(n => n.type === 'task').length }; });
}, { admin: true, edits: 'flow' });
route('GET', '/api/admin/flows/:id/versions/:vid', async (c, { id, vid }) => {
  const v = await first(c.db, 'SELECT * FROM flow_versions WHERE id = ? AND flow_id = ?', Number(vid), Number(id));
  if (!v) throw new HttpError(404, 'Version not found');
  return { id: v.id, version: v.version, name: v.name, saved_at: v.saved_at, graph: parse(v.graph, { nodes: [], edges: [] }), doc: parse(v.doc, {}) };
}, { admin: true, edits: 'flow' });
route('POST', '/api/admin/flows/:id/restore', async (c, { id }) => {
  const f = await first(c.db, 'SELECT * FROM flows WHERE id = ?', Number(id));
  const v = await first(c.db, 'SELECT * FROM flow_versions WHERE id = ? AND flow_id = ?', Number((await c.body()).versionId), Number(id));
  if (!f || !v) throw new HttpError(404, 'Version not found');
  const allF = await c.forms(), issues = FB.logic.lintFlow(parse(v.graph, { nodes: [], edges: [] }), allF.filter(x => x.status !== 'archived').map(x => x.id), allF);
  const version = f.version + 1, status = f.status === 'active' && issues.length ? 'draft' : f.status;
  await run(c.db, 'UPDATE flows SET graph = ?, doc = ?, version = ?, status = ?, updated_at = ? WHERE id = ?', v.graph, v.doc || '{}', version, status, now(), f.id);
  await snapshotFlow(c, { id: f.id, name: f.name, graph: v.graph, doc: v.doc || '{}', version, note: 'Restored version ' + v.version, changes: diffFlow(parse(f.graph, { nodes: [], edges: [] }), parse(v.graph, { nodes: [], edges: [] }), (fid) => (allF.find(x => x.id === Number(fid)) || {}).name || '') });
  c.note(f.name, 'Restored version ' + v.version + ' as version ' + version);
  return { version, status };
}, { admin: true, edits: 'flow' });

// ---------------------------------------------------------------- admin: people & tags
route('GET', '/api/admin/people', async (c) => {
  const D = await c.dir();
  return { people: [...D.persons.values()].map(p => ({ ...p, attrs: parse(p.attrs, {}), tagIds: [...D.tagIdsOf(p.id)] })), tags: [...D.tags.values()], categories: D.categories(), personFields: await personFields(c) };
}, { admin: true });
async function savePerson(c, pid, b) {
  if (c.demo) throw new HttpError(403, 'People cannot be changed in the example.');
  const email = String(b.email || '').trim(), name = String(b.name || '').trim();
  if (!name || !/^[^@\s]+@[^@\s]+$/.test(email)) throw new HttpError(400, 'Name and a valid e-mail are required');
  if (await first(c.db, 'SELECT 1 FROM persons WHERE email = ? AND id != ?', email, pid || 0)) throw new HttpError(409, 'E-mail already in use');
  const prevEmail = pid ? (await first(c.db, 'SELECT email FROM persons WHERE id = ?', pid) || {}).email : null;
  const ctl = c.tenantId ? await controlDB(c.env) : null;
  if (ctl && email !== prevEmail) await claimEmail(ctl, c.tenantId, email);
  if (b.password && String(b.password).length < 8) throw new HttpError(400, 'Use a password of at least 8 characters');
  if (!pid && b.active !== false) {   // a plan includes a number of people
    const lim = await seatLimit(c);
    if (lim != null && (await first(c.db, 'SELECT COUNT(*) AS n FROM persons WHERE active = 1')).n >= lim) throw new HttpError(402, `Your plan includes up to ${lim} people. Choose a larger plan under Plan & billing to add more.`);
  }
  const invite = !pid && !b.password;   // no password given: the person is invited by e-mail and chooses their own
  if (pid === c.user.id && (!b.is_admin || !b.active)) throw new HttpError(400, 'You cannot remove your own admin rights or deactivate yourself');
  // attributes (function, employee number, ...): checked against the fields defined for the Person class, in the standard formats
  let attrs = null;
  if (b.attrs !== undefined) {
    const pf = await personFields(c);
    const res = await finalizeForm(c, personForm(pf), b.attrs || {}, {});
    if (!res.ok) throw new HttpError(422, 'Please check the attributes', { errors: res.errors, formErrors: res.formErrors });
    attrs = JSON.stringify(Object.fromEntries(pf.filter(f => res.data[f.key] != null && res.data[f.key] !== '').map(f => [f.key, res.data[f.key]])));
  }
  const away = b.away_until !== undefined || b.deputy_id !== undefined ? await cleanAway(c, pid || 0, b) : null;
  const hash = b.password ? await hashPassword(String(b.password)) : null;
  let id = pid;
  if (!pid) id = await run(c.db, 'INSERT INTO persons(name, email, pw_hash, is_admin, active, created_at, invited_at) VALUES (?,?,?,?,?,?,?)', name, email, invite ? 'invited' : hash, b.is_admin ? 1 : 0, b.active === false ? 0 : 1, now(), invite ? now() : null);
  const st = [];
  if (pid) {
    st.push(c.db.prepare(`UPDATE persons SET name = ?, email = ?, is_admin = ?, active = ?${hash ? ', pw_hash = ?, invited_at = NULL' : ''} WHERE id = ?`).bind(...[name, email, b.is_admin ? 1 : 0, b.active ? 1 : 0].concat(hash ? [hash] : [], [pid])));
    if (hash || !b.active) st.push(c.db.prepare('DELETE FROM sessions WHERE person_id = ? AND ? = 0').bind(pid, pid === c.user.id ? 1 : 0));
  }
  if (attrs !== null) st.push(c.db.prepare('UPDATE persons SET attrs = ? WHERE id = ?').bind(attrs, id));
  if (away) st.push(c.db.prepare('UPDATE persons SET away_until = ?, deputy_id = ? WHERE id = ?').bind(away.until, away.dep, id));
  st.push(c.db.prepare('DELETE FROM person_tags WHERE person_id = ?').bind(id));
  for (const tid of (b.tagIds || []).map(Number).filter(Number.isInteger)) st.push(c.db.prepare('INSERT OR IGNORE INTO person_tags(person_id, tag_id) VALUES (?,?)').bind(id, tid));
  await c.db.batch(st);
  if (ctl && prevEmail && prevEmail !== email) await releaseEmail(ctl, c.tenantId, prevEmail);
  if (invite && !c.demo) { const inv = await sendInvite(c, id); c.note(name, 'invited by e-mail'); return { id, invite: inv }; }
  return { id };
}
/** (Re)send the invitation of a person who has not chosen a password yet. */
async function sendInvite(c, personId) {
  const p = await first(c.db, 'SELECT id, name, email FROM persons WHERE id = ?', personId);
  await run(c.db, 'DELETE FROM account_tokens WHERE person_id = ? AND kind = ?', personId, 'invite');
  return mailLink(c, { to: p.email, name: p.name, kind: 'invite', token: await issueToken(c, personId, 'invite') });
}
route('POST', '/api/admin/people/:id/invite', async (c, { id }) => {
  const p = await first(c.db, 'SELECT id, name, invited_at FROM persons WHERE id = ?', Number(id));
  if (!p) throw new HttpError(404, 'Person not found');
  if (!p.invited_at) throw new HttpError(400, 'This person already chose a password.');
  c.note(p.name, 'invitation sent again');
  return sendInvite(c, p.id);
}, { admin: true });
// The Person class: which attributes every person has (function, employee number, ...). Same field definitions as forms, without links and files.
const PERSON_FIELD_TYPES = ['text', 'textarea', 'number', 'email', 'date', 'select', 'radio', 'checkbox'];
async function personFields(c) { return parse((await c.settings()).person_fields, []); }
const personForm = (fields) => ({ id: 0, name: 'Person', slug: 'person', fields, checks: [], access: {}, status: 'active' });
route('PUT', '/api/admin/person-fields', async (c) => {
  if (c.demo) throw new HttpError(403, 'People cannot be changed in the example.');
  const b = await c.body();
  const fields = (Array.isArray(b.fields) ? b.fields : []).slice(0, 30).map(f => ({ ...f, label: String(f.label || '').trim().slice(0, 60), key: String(f.key || slugify(f.label || '')).slice(0, 40) }));
  for (const f of fields) {
    if (!PERSON_FIELD_TYPES.includes(f.type)) throw new HttpError(400, 'A person attribute cannot be of type ' + f.type + '.');
    if (['id', 'name', 'email', 'initiator', 'process', 'subject'].includes(f.key)) throw new HttpError(400, '“' + f.key + '” is reserved: choose another name for ' + f.label + '.');
  }
  const problems = FB.logic.lint(personForm(fields));
  if (problems.length) throw new HttpError(400, problems[0], { problems });
  await run(c.db, "INSERT INTO settings(key, value) VALUES ('person_fields', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", JSON.stringify(fields));
  c.note('Person attributes', fields.map(f => f.label).join(', ') || 'none');
  return { ok: true };
}, { admin: true });
route('POST', '/api/admin/people', async (c) => savePerson(c, null, await c.body()), { admin: true });
route('PUT', '/api/admin/people/:id', async (c, { id }) => savePerson(c, Number(id), await c.body()), { admin: true });
route('POST', '/api/admin/tags', async (c) => {
  const b = await c.body();
  const cat = String(b.category || '').trim().slice(0, 60), val = String(b.value || '').trim().slice(0, 80);
  if (!cat || !val) throw new HttpError(400, 'Category and value are required');
  await run(c.db, 'INSERT OR IGNORE INTO tags(category, value) VALUES (?,?)', cat, val);
}, { admin: true });
route('DELETE', '/api/admin/tags/:id', async (c, { id }) => { await run(c.db, 'DELETE FROM tags WHERE id = ?', Number(id)); }, { admin: true });

// ---------------------------------------------------------------- admin: SQL, settings, export
route('GET', '/api/admin/catalog', async (c) => {
  const objs = await all(c.db, "SELECT name, type FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name NOT IN ('sessions', 'd1_migrations') ORDER BY type DESC, name");
  const res = await c.db.batch(objs.map(o => c.db.prepare(`PRAGMA table_info(${qi(o.name)})`)));
  return objs.map((o, i) => ({ ...o, columns: res[i].results.map(r => r.name).filter(n => n !== 'pw_hash') }));
}, { admin: true });
route('POST', '/api/admin/sql', async (c) => {
  const sql = String((await c.body()).sql || '').trim();
  if (!sql) throw new HttpError(400, 'Empty query');
  if (/\b(sessions|pw_hash)\b/i.test(sql)) throw new HttpError(400, 'Passwords and sessions are protected.');
  if (c.demo && !/^\s*(select|with|explain)\b/i.test(sql)) throw new HttpError(403, 'In the example the SQL console is read-only.');
  const t0 = Date.now();
  try { const r = await tabular(c.db, sql); return { ...r, ms: Date.now() - t0 }; }
  catch (e) { throw new HttpError(400, e.message.replace(/^D1_ERROR: /, '')); }
}, { admin: true });
route('GET', '/api/admin/settings', async (c) => c.settings(), { admin: true });
route('PUT', '/api/admin/settings', async (c) => {
  const b = await c.body();
  const st = [];
  const set = (k, v) => st.push(c.db.prepare('INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind(k, v));
  if (b.company != null) set('company', String(b.company).slice(0, 80));
  if (b.doc_approval != null) set('doc_approval', b.doc_approval ? '1' : '0');
  if (b.lang != null) { if (!['nl', 'en'].includes(b.lang)) throw new HttpError(400, 'Language must be nl or en'); set('lang', b.lang); }
  if (b.color != null) { if (b.color && !/^#[0-9a-f]{6}$/i.test(b.color)) throw new HttpError(400, 'Colour must look like #4f46e5'); set('color', b.color); }
  if (c.demo && b.notify_webhook) throw new HttpError(403, 'Webhooks are switched off in the example.');
  if (b.notify_webhook != null) { if (b.notify_webhook && !/^https:\/\//.test(b.notify_webhook)) throw new HttpError(400, 'Webhook must start with https://'); set('notify_webhook', b.notify_webhook); }
  if (b.notify_format != null) { if (!['json', 'teams'].includes(b.notify_format)) throw new HttpError(400, 'Format must be json or teams'); set('notify_format', b.notify_format); }
  if (st.length) await c.db.batch(st);
}, { admin: true });
route('GET', '/api/admin/export', async (c) => {
  const out = { exported_at: now(), tables: {} };
  for (const t of ['settings', 'areas', 'tags', 'forms', 'flows', 'flow_versions', 'dashboards', 'documents', 'document_versions', 'files', 'instances', 'tasks', 'submissions', 'events', 'audit']) out.tables[t] = await all(c.db, `SELECT * FROM ${t}`);
  out.tables.persons = await all(c.db, 'SELECT id, name, email, is_admin, active, created_at FROM persons');
  out.tables.person_tags = await all(c.db, 'SELECT * FROM person_tags');
  return new Response(JSON.stringify(out, null, 1), { headers: { 'content-type': 'application/json', 'content-disposition': `attachment; filename="ordovia-${now().slice(0, 10)}.json"`, 'cache-control': 'no-store' } });
}, { admin: true });


// ---------------------------------------------------------------- areas (departments / domains: how everything is grouped)
async function areaOf(c, v) {
  if (v == null || v === '') return null;
  const a = await first(c.db, 'SELECT id FROM areas WHERE id = ?', Number(v));
  if (!a) throw new HttpError(400, 'Unknown area');
  return a.id;
}
async function personOf(c, v) {
  if (v == null || v === '') return null;
  const p = (await c.dir()).persons.get(Number(v));
  if (!p) throw new HttpError(400, 'Unknown person');
  return p.id;
}
route('GET', '/api/areas', async (c) => all(c.db, 'SELECT * FROM v_areas ORDER BY name'));
async function saveArea(c, id, b) {
  const name = String(b.name || '').trim().slice(0, 80);
  if (!name) throw new HttpError(400, 'Give the area a name');
  if (await first(c.db, 'SELECT 1 FROM areas WHERE name = ? AND id != ?', name, id || 0)) throw new HttpError(409, 'An area with this name exists');
  if (b.color && !/^#[0-9a-f]{6}$/i.test(b.color)) throw new HttpError(400, 'Colour must look like #4f46e5');
  const owner = await personOf(c, b.owner_id), desc = String(b.description || '').slice(0, 400), color = b.color || null;
  if (id) { await run(c.db, 'UPDATE areas SET name = ?, description = ?, color = ?, owner_id = ? WHERE id = ?', name, desc, color, owner, id); return { id }; }
  return { id: await run(c.db, 'INSERT INTO areas(name, description, color, owner_id, created_at) VALUES (?,?,?,?,?)', name, desc, color, owner, now()) };
}
route('POST', '/api/admin/areas', async (c) => saveArea(c, null, await c.body()), { admin: true });
route('PUT', '/api/admin/areas/:id', async (c, { id }) => saveArea(c, Number(id), await c.body()), { admin: true });
route('DELETE', '/api/admin/areas/:id', async (c, { id }) => {
  const a = await first(c.db, 'SELECT id, name FROM areas WHERE id = ?', Number(id));
  if (!a) throw new HttpError(404, 'Area not found');
  c.note(a.name, 'Its processes, forms and dashboards are now without area');
  await run(c.db, 'DELETE FROM areas WHERE id = ?', a.id);
}, { admin: true });

// ---------------------------------------------------------------- audit log: who changed what, when
const ENTITY = { forms: 'form', flows: 'process', dashboards: 'dashboard', people: 'person', tags: 'tag', areas: 'area', settings: 'settings', sql: 'sql', records: 'record', instances: 'run', tokens: 'api token', documents: 'document' };
async function logAudit(c, action, entity, entityId, name, detail) {
  try { await run(c.db, 'INSERT INTO audit(at, person_id, action, entity, entity_id, name, detail) VALUES (?,?,?,?,?,?,?)', now(), c.user ? c.user.id : null, action, entity, entityId ?? null, name ? String(name).slice(0, 200) : null, detail ? String(detail).slice(0, 400) : null); }
  catch (e) { console.warn('audit failed', e.message); }
}
async function writeAudit(c, r, params, out) {
  const parts = c.url.pathname.split('/').filter(Boolean), seg = parts[parts[1] === 'admin' ? 2 : 1] || '';
  if (seg === 'query' || seg === 'review') return;
  const method = c.req.method, body = (c._body && typeof c._body === 'object') ? c._body : {};
  const tail = parts[parts.length - 1];
  let action = method === 'POST' ? 'created' : method === 'PUT' ? 'changed' : 'deleted';
  if (method === 'POST' && params.id && /^[a-z]+$/.test(tail)) action = tail;   // e.g. restore
  let name = c.noteInfo && c.noteInfo.name != null ? c.noteInfo.name : (body.name || body.company || (body.category ? body.category + ': ' + body.value : null));
  let detail = c.noteInfo ? c.noteInfo.detail : null;
  if (seg === 'sql') { const q = String(body.sql || ''); if (/^\s*(select|with|pragma|explain)\b/i.test(q)) return; action = 'ran'; name = 'SQL statement'; detail = q.slice(0, 300); }
  if (seg === 'settings') { name = 'Workspace settings'; detail = 'Changed: ' + Object.keys(body).filter(k => body[k] != null).join(', '); }
  if (seg === 'people' && method === 'PUT' && body.password) detail = (detail ? detail + '; ' : '') + 'password changed';
  const entityId = params.id ? Number(params.id) : (out && out.id) || null;
  await logAudit(c, action, ENTITY[seg] || seg, entityId, name, detail);
}
route('GET', '/api/admin/audit', async (c) => {
  const lim = Math.min(500, Number(c.url.searchParams.get('limit')) || 200), ent = c.url.searchParams.get('entity'), eid = Number(c.url.searchParams.get('id')) || 0;
  const where = [], args = [];
  if (ent) { where.push('a.entity = ?'); args.push(ent); }
  if (eid) { where.push('a.entity_id = ?'); args.push(eid); }
  return all(c.db, `SELECT a.id, a.at, a.action, a.entity, a.entity_id, a.name, a.detail, p.name AS who FROM audit a LEFT JOIN persons p ON p.id = a.person_id ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY a.id DESC LIMIT ${lim}`, ...args);
}, { admin: true });

// ---------------------------------------------------------------- health: what needs attention, in one list
route('GET', '/api/admin/health', async (c) => {
  const D = await c.dir(), forms = await c.forms(), today = now().slice(0, 10), items = [];
  const add = (level, kind, title, detail, link, fix) => items.push({ level, kind, title, detail: detail || '', link: link || '', ...(fix || {}) });
  const liveForms = forms.filter(f => f.status !== 'archived');
  const flows = await all(c.db, 'SELECT * FROM flows WHERE status != ? ORDER BY name', 'archived');
  const docs = await all(c.db, 'SELECT * FROM documents'), docById = new Map(docs.map(d => [d.id, d]));
  // what is connected to what: a document counts as used when a step, a link or an object refers to it
  const usedDocs = new Set();
  for (const f of flows) for (const n of parse(f.graph, { nodes: [] }).nodes) (n.docIds || []).forEach(x => usedDocs.add(Number(x)));
  for (const l of await all(c.db, "SELECT a_type, a_id, b_type, b_id FROM links")) { if (l.a_type === 'document') usedDocs.add(l.a_id); if (l.b_type === 'document') usedDocs.add(l.b_id); }
  for (const d of docs.filter(x => x.status === 'active')) {
    if (!usedDocs.has(d.id) && d.created_at && d.created_at < new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10)) add('info', 'unlinked', 'Document “' + d.name + '” is not linked to anything', 'Link it to a process step or an object where it matters, or archive it', '#/documents/' + d.id);
    const due = reviewDueAt(d), link = '#/documents/' + d.id;
    if (due && due < today) add('warn', 'review', 'Document “' + d.name + '” is due for review', 'Review was due ' + due, link);
    if (!d.owner_id) add('warn', 'ownership', 'Document “' + d.name + '” has no owner', '', link);
    if (!d.area_id) add('info', 'structure', 'Document “' + d.name + '” is in no area', '', link, { entity: 'document', id: d.id });
  }
  for (const v of await all(c.db, "SELECT d.id, d.name, v.version, v.stage FROM document_versions v JOIN documents d ON d.id = v.document_id WHERE v.stage != 'published' AND d.status != 'archived' ORDER BY d.name"))
    add('info', 'approval', 'Document “' + v.name + '” version ' + v.version + (v.stage === 'draft' ? ' waits for approval' : ' is approved but not published yet'), '', '#/documents/' + v.id);
  const usedForms = new Set();
  for (const f of flows) {
    const g = parse(f.graph, { nodes: [], edges: [] });
    g.nodes.forEach(n => { if (n.formId) usedForms.add(Number(n.formId)); });
    const issues = FB.logic.lintFlow(g, liveForms.map(x => x.id), forms), link = '#/admin/flows/' + f.id;
    if (f.status === 'active' && issues.length) add('error', 'process', f.name + ' is active but has issues', issues.slice(0, 3).join(' · '), link);
    // can anybody actually receive each task?
    for (const n of g.nodes.filter(x => x.type === 'task')) {
      const rule = n.assignee || { type: 'initiator' };
      if (rule.type === 'person' && !(D.persons.get(Number(rule.personId)) || {}).active) add(f.status === 'active' ? 'error' : 'warn', 'routing', f.name + ' · “' + n.name + '” goes to a person who is gone or inactive', D.describe(rule), link);
      if (rule.type === 'attr' && rule.key && ![...D.persons.values()].some(p => p.active && D.matches(p.id, rule, null))) add(f.status === 'active' ? 'error' : 'warn', 'routing', f.name + ' · “' + n.name + '” has nobody to go to', 'Nobody has ' + D.describe(rule).toLowerCase() + ' (People & tags › Attributes)', link);
      if (rule.type === 'tags' && (rule.tagIds || []).length && ![...D.persons.values()].some(p => p.active && D.hasTags(p.id, rule.tagIds))) add(f.status === 'active' ? 'error' : 'warn', 'routing', f.name + ' · “' + n.name + '” has nobody to go to', 'No active person matches: ' + D.describe(rule), link);
    }
    for (const u of unknownVariables(g, forms)) add(f.status === 'active' ? 'warn' : 'info', 'data', f.name + ': “' + u.name + '” is used in ' + u.where + ' but no earlier step provides it', u.hint ? 'Did you mean ' + u.hint + '?' : 'Check the spelling, or add a form field or calculation with this name', link);
    for (const n of g.nodes) for (const did of (n.docIds || [])) { const dd = docById.get(Number(did)); if (!dd || dd.status === 'archived') add('warn', 'document', f.name + ' · “' + n.name + '” points to a document that is gone or archived', '', link); }
    const st = g.nodes.find(n => n.type === 'start');
    if (f.status === 'active' && st && (st.startTags || []).length && ![...D.persons.values()].some(p => p.active && D.hasTags(p.id, st.startTags))) add('warn', 'routing', f.name + ' cannot be started by anyone but admins', 'Nobody has the tags that may start it', link);
    if (f.status === 'active' && !f.owner_id) add('warn', 'ownership', f.name + ' has no owner', 'Every process needs a person who keeps it right', link);
    const due = reviewDueAt(f); if (f.status === 'active' && due && due < today) add('warn', 'review', f.name + ' is due for review', 'Review was due ' + due, '#/handbook/' + f.id);
    if (f.status === 'draft' && f.updated_at && f.updated_at < new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10)) add('info', 'draft', f.name + ' has been a draft for over 30 days', 'Finish it or archive it', link);
    if (f.status === 'active' && !f.area_id) add('info', 'structure', f.name + ' is in no area', '', link, { entity: 'flow', id: f.id });
  }
  for (const f of liveForms) {
    const n = (await first(c.db, 'SELECT count(*) AS n FROM submissions WHERE form_id = ?', f.id)).n;
    if (!usedForms.has(f.id) && !n && f.updated_at && f.updated_at < new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10)) add('info', 'unused', f.name + ' is not used anywhere', 'No process uses it and it has no records – archive it?', '#/admin/forms/' + f.id);
    if (!f.area_id) add('info', 'structure', f.name + ' (form) is in no area', '', '#/admin/forms/' + f.id, { entity: 'form', id: f.id });
  }
  // classes nobody uses; processes nobody runs; things that look like the same thing twice
  for (const f of liveForms.filter(x => x.is_class)) {
    const n = (await first(c.db, 'SELECT count(*) AS n FROM submissions WHERE form_id = ?', f.id)).n;
    const worked = flows.some(fl => parse(fl.graph, { nodes: [] }).nodes.some(x => x.type === 'start' && Number(x.subjectForm) === f.id));
    if (!n && !worked) add('info', 'unused', 'Class “' + f.name + '” has no objects and no process works on it', 'Add objects, let a process work on it, or archive it', '#/admin/forms/' + f.id);
  }
  for (const f of flows.filter(x => x.status === 'active')) {
    const last = (await first(c.db, 'SELECT max(created_at) AS m FROM instances WHERE flow_id = ?', f.id)).m, cut = new Date(Date.now() - 180 * 86400000).toISOString().slice(0, 10);
    if ((f.updated_at || '') < cut && (!last || last < cut)) add('info', 'quiet', f.name + ' has not been used for six months', 'Still needed? If not, archive it to keep the workspace tidy', '#/admin/flows/' + f.id);
  }
  const simKey = (x) => String(x).toLowerCase().replace(/[^a-z0-9]+/g, '').replace(/s$/, '');
  const near = (a, b) => { if (a === b) return true; if (a.length < 6 || b.length < 6 || Math.abs(a.length - b.length) > 1) return false; let i = 0; while (i < a.length && a[i] === b[i]) i++; return a.slice(i + 1) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i) || a.slice(i) === b.slice(i + 1); };
  const twins = (kind, items, link) => { for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) if (near(simKey(items[i].name), simKey(items[j].name))) add('info', 'duplicate', 'These look like the same ' + kind + ': “' + items[i].name + '” and “' + items[j].name + '”', 'Keep one and archive the other, so people do not pick the wrong one', link(items[i])); };
  twins('process', flows.filter(x => x.status !== 'archived'), x => '#/admin/flows/' + x.id);
  twins('form', liveForms, x => '#/admin/forms/' + x.id);
  twins('document', docs.filter(x => x.status !== 'archived'), x => '#/documents/' + x.id);
  const stuck = await all(c.db, "SELECT id, title FROM instances WHERE status = 'stuck' LIMIT 20");
  stuck.forEach(i => add('error', 'run', 'Process run “' + i.title + '” is stuck', 'No arrow matched – fix the flow, then delete the run', '#/processes/' + i.id));
  const overdue = await all(c.db, "SELECT t.id, t.name, i.title, t.due_at FROM tasks t JOIN instances i ON i.id = t.instance_id WHERE t.status = 'open' AND t.due_at < ? ORDER BY t.due_at LIMIT 20", now());
  overdue.forEach(t => add('warn', 'overdue', 'Overdue: ' + t.name + ' – ' + t.title, 'Due ' + t.due_at, '#/task/' + t.id));
  const old = await all(c.db, "SELECT t.id, t.name, i.title, t.created_at FROM tasks t JOIN instances i ON i.id = t.instance_id WHERE t.status = 'open' AND t.due_at IS NULL AND t.created_at < ? LIMIT 20", new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 19).replace('T', ' '));
  old.forEach(t => add('warn', 'stale', 'Open for over 30 days: ' + t.name + ' – ' + t.title, 'Opened ' + t.created_at, '#/task/' + t.id));
  const dashes = await all(c.db, "SELECT id, name, widgets FROM dashboards WHERE status != 'archived' LIMIT 20");
  for (const d of dashes) for (const w of parse(d.widgets, [])) { const r = await runWidget(c, w); if (r.error) add('warn', 'dashboard', 'Dashboard “' + d.name + '”: widget “' + (w.title || w.id) + '” fails', r.error.slice(0, 160), '#/dashboards/' + d.id); }
  for (const d of await all(c.db, "SELECT id, name FROM dashboards WHERE area_id IS NULL AND status != 'archived' LIMIT 20")) add('info', 'structure', d.name + ' (dashboard) is in no area', '', '#/dashboards/' + d.id, { entity: 'dashboard', id: d.id });
  const admins = [...D.persons.values()].filter(p => p.is_admin && p.active).length;
  if (admins < 2) add('info', 'people', 'Only one administrator', 'Make a second person administrator so nobody is locked out', '#/admin/people');
  const order = { error: 0, warn: 1, info: 2 };
  items.sort((a, b) => order[a.level] - order[b.level]);
  return { items, counts: { error: items.filter(i => i.level === 'error').length, warn: items.filter(i => i.level === 'warn').length, info: items.filter(i => i.level === 'info').length } };
}, { admin: true });

// ---------------------------------------------------------------- search across everything the person may see
route('GET', '/api/search', async (c) => {
  const q = String(c.url.searchParams.get('q') || '').trim().slice(0, 80);
  if (q.length < 2) return { q, results: [] };
  const pat = likePattern(q), D = await c.dir(), forms = await c.forms(), res = [], adm = c.user.is_admin ? 1 : 0;
  const add = (type, title, sub, link, extra) => res.push({ type, title, sub: sub || '', link, ...(extra || {}) });
  const areas = new Map((await all(c.db, 'SELECT id, name FROM areas')).map(a => [a.id, a.name]));
  for (const f of await all(c.db, "SELECT id, name, description, area_id, status, graph FROM flows WHERE (status = 'active' OR (? = 1 AND status != 'archived')) AND (name LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\' OR doc LIKE ? ESCAPE '\\' OR graph LIKE ? ESCAPE '\\') ORDER BY name LIMIT 12", adm, pat, pat, pat, pat)) {
    const hit = parse(f.graph, { nodes: [] }).nodes.find(n => String(n.name || '').toLowerCase().includes(q.toLowerCase()) || String(n.instructions || '').toLowerCase().includes(q.toLowerCase()));
    add('Process', f.name, [areas.get(f.area_id), f.status !== 'active' ? f.status : '', hit && !f.name.toLowerCase().includes(q.toLowerCase()) ? 'step: ' + hit.name : ''].filter(Boolean).join(' · '), '#/handbook/' + f.id);
  }
  for (const f of forms.filter(x => x.status !== 'archived' || adm)) {
    if (!(canViewForm(c.user, D, f) || canAddForm(c.user, D, f))) continue;
    const lq = q.toLowerCase();
    if (f.name.toLowerCase().includes(lq) || String(f.description || '').toLowerCase().includes(lq) || f.fields.some(x => String(x.label || '').toLowerCase().includes(lq))) add('Form', f.name, areas.get(f.area_id) || '', '#/data/' + f.id);
  }
  for (const d of await all(c.db, "SELECT id, name, area_id, access, status FROM dashboards WHERE (status != 'archived' OR ? = 1) AND name LIKE ? ESCAPE '\\' ORDER BY name LIMIT 8", adm, pat)) if (tagRule(c.user, D, parse(d.access, {}).viewTags)) add('Dashboard', d.name, areas.get(d.area_id) || '', '#/dashboards/' + d.id);
  for (const d of await all(c.db, "SELECT id, name, kind, area_id FROM documents WHERE (status != 'archived' OR ? = 1) AND (name LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\') ORDER BY name LIMIT 8", adm, pat, pat)) add('Document', d.name, [d.kind, areas.get(d.area_id)].filter(Boolean).join(' · '), '#/documents/' + d.id);
  for (const a of await all(c.db, "SELECT id, name, description FROM areas WHERE name LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\' LIMIT 5", pat, pat)) add('Area', a.name, a.description, '#/area/' + a.id);
  for (const p of [...D.persons.values()].filter(p => p.active && (p.name.toLowerCase().includes(q.toLowerCase()) || p.email.toLowerCase().includes(q.toLowerCase()))).slice(0, 6)) add('Person', p.name, D.tagsOf(p.id).map(t => t.value).join(' · '), '');
  const insts = await all(c.db, "SELECT i.id, i.title, i.status, i.started_by FROM instances i WHERE i.title LIKE ? ESCAPE '\\' ORDER BY i.id DESC LIMIT 30", pat);
  let shown = 0;
  for (const i of insts) { if (shown >= 6) break; if (await canSeeInstance(c, i)) { add('Run', i.title, i.status, '#/processes/' + i.id); shown++; } }
  const recs = await all(c.db, "SELECT id, form_id, person_id, data FROM submissions WHERE data LIKE ? ESCAPE '\\' ORDER BY id DESC LIMIT 60", pat);
  const fm = new Map(forms.map(f => [f.id, f])); shown = 0;
  for (const r of recs) {
    const f = fm.get(r.form_id); if (!f || shown >= 8) continue;
    if (!canViewForm(c.user, D, f) && r.person_id !== c.user.id) continue;
    add('Record', recordLabel(f, r.id, parse(r.data, {})), f.name, '#/data/' + f.id + '?open=' + r.id); shown++;
  }
  return { q, results: res };
});

// ---------------------------------------------------------------- public web forms: a process's request form, open to anyone with the link
const publicFlow = async (c, token) => {
  if (!/^(?:[a-f0-9]{12})?[a-f0-9]{24}$/.test(token || '')) throw new HttpError(404, 'This form does not exist');
  const rows = await all(c.db, "SELECT * FROM flows WHERE status = 'active' AND instr(graph, ?) > 0", '"publicToken":"' + token + '"');
  for (const f of rows) { const st = startNode(parse(f.graph, { nodes: [] })); if (st && st.publicEnabled && st.publicToken === token) return { flow: f, start: st }; }
  throw new HttpError(404, 'This form does not exist or is closed');
};
const cleanFormForPublic = (f) => ({ name: f.name, description: f.description || '', fields: f.fields.map(x => ({ key: x.key, label: x.label, type: x.type, required: !!x.required, options: x.options, placeholder: x.placeholder, help: x.help, default: x.default, formula: x.formula, visibleIf: x.visibleIf, min: x.min, max: x.max, validate: x.validate, validateMsg: x.validateMsg, show: x.show, text: x.text })), checks: [] });
route('GET', '/api/public/request/:token', async (c, { token }) => {
  const { flow, start } = await publicFlow(c, token);
  const form0 = (await c.formsMap()).get(Number(start.formId)), form = form0 && stepForm(form0, start);
  if (!form || form.status === 'archived') throw new HttpError(404, 'This form is closed');
  const s = await c.settings();
  return { company: s.company || 'Ordovia', process: flow.name, description: flow.description || '', form: cleanFormForPublic(form) };
}, { public: true });
route('POST', '/api/public/request/:token', async (c, { token }) => {
  const { flow } = await publicFlow(c, token);
  await assertWritable(c);
  const b = await c.body();
  if (b.website) return { ok: true, reference: 'ok' };   // (a hidden field only robots fill in)
  if (JSON.stringify(b).length > 60000) throw new HttpError(413, 'This request is too large');
  const recent = await first(c.db, "SELECT count(*) AS n FROM instances WHERE flow_id = ? AND source = 'web' AND created_at > ?", flow.id, new Date(Date.now() - 3600000).toISOString().slice(0, 19).replace('T', ' '));
  if (recent.n >= 60) throw new HttpError(429, 'Too many requests right now, please try again in a while');
  const r = await startRun(c, flow, { data: b.data, source: 'web', requester: { name: String((b.requester && b.requester.name) || '').slice(0, 120), email: String((b.requester && b.requester.email) || '').slice(0, 160) } });
  return { ok: true, reference: '#' + r.instanceId };
}, { public: true });

// ---------------------------------------------------------------- API tokens (other systems call Ordovia as a chosen person)
route('GET', '/api/admin/tokens', async (c) => all(c.db, 'SELECT t.id, t.name, t.token_hint, t.person_id, p.name AS person, t.created_at, t.last_used_at, t.revoked_at FROM api_tokens t JOIN persons p ON p.id = t.person_id ORDER BY t.id DESC'), { admin: true });
route('POST', '/api/admin/tokens', async (c) => {
  const b = await c.body();
  const name = String(b.name || '').trim().slice(0, 80);
  if (!name) throw new HttpError(400, 'Give the token a name, e.g. the system that will use it');
  const pid = await personOf(c, b.person_id);
  if (!pid) throw new HttpError(400, 'Choose the person this token acts as');
  const token = 'ord_' + (c.tenantId || '') + randomToken();
  const id = await run(c.db, 'INSERT INTO api_tokens(name, token_hash, token_hint, person_id, created_by, created_at) VALUES (?,?,?,?,?,?)', name, await sha256(token), token.slice(0, 8) + '…' + token.slice(-4), pid, c.user.id, now());
  c.note(name, 'acts as ' + (await c.dir()).persons.get(pid).name);
  return { id, token };   // (shown once: only its hash is kept)
}, { admin: true });
route('DELETE', '/api/admin/tokens/:id', async (c, { id }) => {
  const t = await first(c.db, 'SELECT id, name FROM api_tokens WHERE id = ?', Number(id));
  if (!t) throw new HttpError(404, 'Token not found');
  c.note(t.name, 'revoked');
  await run(c.db, 'UPDATE api_tokens SET revoked_at = ? WHERE id = ?', now(), t.id);
}, { admin: true });

// ---------------------------------------------------------------- API v1: a stable, small surface for other systems
// Authenticate with  Authorization: Bearer ord_...  (create tokens under Control > API). Everything runs as the person the token belongs to,
// so the same permissions apply as in the app.
const fieldSpec = (f) => ({ key: f.key, label: f.label, type: f.type, required: !!f.required, ...(f.options ? { options: f.options } : {}), ...(f.type === 'calc' ? { calculated: true } : {}) });
const inputSpec = (form) => form ? { form: form.name, fields: form.fields.filter(f => f.type !== 'heading' && f.type !== 'calc').map(fieldSpec) } : null;
route('GET', '/api/v1/processes', async (c) => {
  const D = await c.dir(), forms = await c.formsMap();
  const areas = new Map((await all(c.db, 'SELECT id, name FROM areas')).map(a => [a.id, a.name]));
  return (await all(c.db, "SELECT id, name, description, graph, area_id, status FROM flows WHERE status = 'active' ORDER BY name")).flatMap(f => {
    const st = startNode(parse(f.graph, { nodes: [] }));
    if (!st || !(c.user.is_admin || D.hasTags(c.user.id, st.startTags))) return [];
    return [{ id: f.id, name: f.name, description: f.description || '', area: areas.get(f.area_id) || null, input: inputSpec(forms.get(Number(st.formId)) && stepForm(forms.get(Number(st.formId)), st)), start: '/api/v1/processes/' + f.id + '/start' }];
  });
});
route('POST', '/api/v1/processes/:id/start', async (c, { id }) => {
  const flow = await first(c.db, 'SELECT * FROM flows WHERE id = ?', Number(id));
  if (!flow) throw new HttpError(404, 'Process not found');
  let b = {}; try { b = (await c.body()) || {}; } catch { /* empty body */ }
  const r = await startRun(c, flow, { data: b.data, source: 'api', ref: b.reference, callback: b.callbackUrl, subject: b.subject });
  return new Response(JSON.stringify({ run: await runView(c, r.instanceId) }), { status: 201, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
});
async function runView(c, iid) {
  const raw = await first(c.db, 'SELECT * FROM instances WHERE id = ?', Number(iid));
  if (!raw) throw new HttpError(404, 'Run not found');
  if (!(await canSeeInstance(c, raw))) throw new HttpError(403, 'No access to this run');
  const D = await c.dir(), vars = parse(raw.vars, {});
  const [info, tasks] = await Promise.all([first(c.db, 'SELECT * FROM v_instances WHERE id = ?', raw.id), all(c.db, 'SELECT name, status, assignee, due_at, completed_at FROM tasks WHERE instance_id = ? ORDER BY id', raw.id)]);
  return { id: raw.id, process: info.flow, title: raw.title, subject: raw.subject_id ? { form_id: raw.subject_form_id, id: raw.subject_id, label: (vars.subject || {}).label || null } : null, status: raw.status, outcome: vars.outcome ?? null, reference: raw.external_ref, source: raw.source, created_at: raw.created_at, finished_at: raw.finished_at,
    outputs: publicVars(vars), tasks: tasks.map(t => ({ name: t.name, status: t.status, assignee: D.describe(parse(t.assignee, {})), due_at: t.due_at, completed_at: t.completed_at })), url: c.url.origin + '/app/#/processes/' + raw.id };
}
route('GET', '/api/v1/runs/:id', async (c, { id }) => ({ run: await runView(c, id) }));
route('GET', '/api/v1/runs', async (c) => {
  const q = c.url.searchParams, ref = q.get('reference'), status = q.get('status'), lim = Math.min(200, Number(q.get('limit')) || 50);
  const where = [], args = [];
  if (ref) { where.push('v.external_ref = ?'); args.push(ref); }
  if (status) { where.push('v.status = ?'); args.push(status); }
  const rows = await all(c.db, `SELECT v.id, v.flow, v.title, v.status, v.outcome, v.external_ref AS reference, v.source, v.created_at, v.finished_at, i.started_by FROM v_instances v JOIN instances i ON i.id = v.id ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY v.id DESC LIMIT 500`, ...args);
  const out = [];
  for (const r of rows) { if (out.length >= lim) break; if (c.user.is_admin || r.started_by === c.user.id || (await canSeeInstance(c, { id: r.id, started_by: r.started_by }))) { delete r.started_by; out.push(r); } }
  return { runs: out };
});
route('GET', '/api/v1/forms', async (c) => {
  const D = await c.dir();
  return (await c.forms()).filter(f => f.status !== 'archived' && (canViewForm(c.user, D, f) || canAddForm(c.user, D, f))).map(f => ({ slug: f.slug, name: f.name, description: f.description || '', canRead: canViewForm(c.user, D, f), canAdd: canAddForm(c.user, D, f), fields: f.fields.filter(x => x.type !== 'heading').map(fieldSpec) }));
});
route('GET', '/api/v1/forms/:slug/records', async (c, { slug }) => {
  const form = (await c.forms()).find(f => f.slug === slug);
  if (!form) throw new HttpError(404, 'Form not found');
  const D = await c.dir(), all_ = canViewForm(c.user, D, form), lim = Math.min(1000, Number(c.url.searchParams.get('limit')) || 100);
  const res = await tabular(c.db, `SELECT * FROM ${qi('form_' + form.slug)} ${all_ ? '' : 'WHERE person_id = ' + Number(c.user.id)} ORDER BY id DESC LIMIT ${lim}`);
  return { records: res.values.map(r => Object.fromEntries(res.columns.map((k, i) => [k, r[i]]))) };
});
route('POST', '/api/v1/forms/:slug/records', async (c, { slug }) => {
  const form = (await c.forms()).find(f => f.slug === slug);
  if (!form) throw new HttpError(404, 'Form not found');
  const D = await c.dir();
  if (form.status === 'archived') throw new HttpError(409, 'This form is archived');
  if (!canAddForm(c.user, D, form)) throw new HttpError(403, 'You may not add records to this form');
  const b = await c.body();
  const res = await finalizeForm(c, form, b.data, { initiator: D.profile(c.user.id) });
  if (!res.ok) throw new HttpError(422, 'Please check the data', { errors: res.errors, formErrors: res.formErrors });
  const rid = await run(c.db, 'INSERT INTO submissions(form_id, person_id, data, created_at) VALUES (?,?,?,?)', form.id, c.user.id, JSON.stringify(res.data), now());
  const att = attachStatements(c, form, res.data, null); if (att.length) await c.db.batch(att);
  return new Response(JSON.stringify({ id: rid, data: res.data }), { status: 201, headers: { 'content-type': 'application/json; charset=utf-8' } });
});
route('GET', '/api/v1/ping', async (c) => ({ ok: true, as: c.user.name }));

/** The API described as a Swagger 2.0 file: import it in Power Automate / Power Apps / Logic Apps (custom connector) and every call below becomes an action. Public: it holds no data. */
route('GET', '/api/v1/openapi.json', async (c) => {
  const par = (name, where, type, summary, required) => ({ name, in: where, type, required: !!required, 'x-ms-summary': summary });
  const obj = { type: 'object', additionalProperties: true };
  const spec = {
    swagger: '2.0',
    info: { title: 'Ordovia', version: '1.0', description: 'Start and follow business processes, and read or add records in forms. Every call acts as the person the API token belongs to.' },
    host: c.url.host, basePath: '/api/v1', schemes: ['https'], consumes: ['application/json'], produces: ['application/json'],
    securityDefinitions: { token: { type: 'apiKey', in: 'header', name: 'Authorization', description: 'Type: Bearer ord_… (the word Bearer, a space, then your token from Control › API & web forms).' } },
    security: [{ token: [] }],
    definitions: {
      Run: { type: 'object', properties: { id: { type: 'integer', 'x-ms-summary': 'Run id' }, process: { type: 'string', 'x-ms-summary': 'Process' }, title: { type: 'string', 'x-ms-summary': 'Title' }, status: { type: 'string', 'x-ms-summary': 'Status', description: 'running, done, stuck or cancelled' }, outcome: { type: 'string', 'x-ms-summary': 'Outcome' }, reference: { type: 'string', 'x-ms-summary': 'Your reference' }, outputs: { ...obj, 'x-ms-summary': 'Outputs' }, url: { type: 'string', 'x-ms-summary': 'Link' }, created_at: { type: 'string' }, finished_at: { type: 'string' } } },
      RunResponse: { type: 'object', properties: { run: { $ref: '#/definitions/Run' } } },
      StartRequest: { type: 'object', properties: { data: { ...obj, 'x-ms-summary': 'Request data', description: 'The fields of the request form: { "field_key": value }. See List processes.' }, reference: { type: 'string', 'x-ms-summary': 'Your reference', description: 'Your own number, e.g. an order number; find the run again with it.' }, callbackUrl: { type: 'string', 'x-ms-summary': 'Callback URL', description: 'https address that gets a message when the run finishes. In Power Automate: the URL of a "When an HTTP request is received" trigger.' } } },
      Process: { type: 'object', properties: { id: { type: 'integer' }, name: { type: 'string' }, description: { type: 'string' }, area: { type: 'string' }, input: obj } },
    },
    paths: {
      '/ping': { get: { operationId: 'Ping', summary: 'Check the connection', description: 'Returns the person this token acts as.', responses: { 200: { description: 'OK', schema: { type: 'object', properties: { ok: { type: 'boolean' }, as: { type: 'string', 'x-ms-summary': 'Acts as' } } } } } } },
      '/processes': { get: { operationId: 'ListProcesses', summary: 'List processes', description: 'The processes this token may start, with the input each one needs.', responses: { 200: { description: 'OK', schema: { type: 'array', items: { $ref: '#/definitions/Process' } } } } } },
      '/processes/{id}/start': { post: { operationId: 'StartProcess', summary: 'Start a process', description: 'Creates a run: the sequence of tasks of that process. The request form is checked exactly as in the app.',
        parameters: [par('id', 'path', 'integer', 'Process id', true), { name: 'body', in: 'body', required: true, schema: { $ref: '#/definitions/StartRequest' } }],
        responses: { 201: { description: 'Started', schema: { $ref: '#/definitions/RunResponse' } }, 422: { description: 'The data does not pass the form checks' } } } },
      '/runs': { get: { operationId: 'ListRuns', summary: 'List runs', description: 'Find runs by your reference or by status.',
        parameters: [par('reference', 'query', 'string', 'Your reference'), par('status', 'query', 'string', 'Status (running, done, stuck)'), par('limit', 'query', 'integer', 'Maximum number')],
        responses: { 200: { description: 'OK', schema: { type: 'object', properties: { runs: { type: 'array', items: { $ref: '#/definitions/Run' } } } } } } } },
      '/runs/{id}': { get: { operationId: 'GetRun', summary: 'Get a run', description: 'Status, outcome, outputs and tasks of one run.', parameters: [par('id', 'path', 'integer', 'Run id', true)], responses: { 200: { description: 'OK', schema: { $ref: '#/definitions/RunResponse' } } } } },
      '/forms': { get: { operationId: 'ListForms', summary: 'List forms', description: 'The forms (registers) this token may read or add to, with their fields.', responses: { 200: { description: 'OK', schema: { type: 'array', items: obj } } } } },
      '/forms/{slug}/records': {
        get: { operationId: 'ListRecords', summary: 'List records of a form', parameters: [par('slug', 'path', 'string', 'Form name (slug)', true), par('limit', 'query', 'integer', 'Maximum number')], responses: { 200: { description: 'OK', schema: { type: 'object', properties: { records: { type: 'array', items: obj } } } } } },
        post: { operationId: 'AddRecord', summary: 'Add a record to a form', description: 'Adds a record; the data is checked and written in the standard format.', parameters: [par('slug', 'path', 'string', 'Form name (slug)', true), { name: 'body', in: 'body', required: true, schema: { type: 'object', properties: { data: { ...obj, 'x-ms-summary': 'Record data' } } } }], responses: { 201: { description: 'Added', schema: obj }, 422: { description: 'The data does not pass the form checks' } } },
      },
    },
  };
  return new Response(JSON.stringify(spec, null, 1), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=300', 'content-disposition': 'inline; filename="ordovia-api.swagger.json"' } });
}, { public: true, noCompany: true });

// ---------------------------------------------------------------- folders: a tree of any depth per section, like Explorer
const SECTIONS = { process: 'flows', data: 'forms', file: 'documents', dashboard: 'dashboards' };
const sectionOf = (v) => { if (!SECTIONS[String(v)]) throw new HttpError(400, 'Unknown section'); return String(v); };
const cleanName = (v) => String(v || '').trim().replace(/\s+/g, ' ').replace(/[\/\\]/g, '-').slice(0, 60);
const loadFolders = (c, section) => all(c.db, 'SELECT id, parent_id, name, sort FROM folders WHERE section = ? ORDER BY sort, name COLLATE NOCASE', section);
/** id -> "A / B / C" */
function folderPaths(rows) {
  const by = new Map(rows.map(r => [r.id, r])), out = new Map();
  for (const r of rows) { const parts = []; let cur = r, guard = 0; while (cur && guard++ < 50) { parts.unshift(cur.name); cur = cur.parent_id ? by.get(cur.parent_id) : null; } out.set(r.id, parts.join(' / ')); }
  return out;
}
/** Is `ancestor` the folder itself or one of its parents? (moving a folder into its own subtree is not allowed) */
function isInside(rows, id, ancestor) { const by = new Map(rows.map(r => [r.id, r])); let cur = by.get(id), guard = 0; while (cur && guard++ < 50) { if (cur.id === ancestor) return true; cur = cur.parent_id ? by.get(cur.parent_id) : null; } return false; }
async function checkFolder(c, section, id) {
  if (id == null || id === '') return null;
  const f = await first(c.db, 'SELECT id FROM folders WHERE id = ? AND section = ?', Number(id), section);
  if (!f) throw new HttpError(404, 'Folder not found');
  return f.id;
}
/** Find or make the folder for a path like "Quality / ISO 9001" (at most four levels). */
async function folderForPath(c, section, path) {
  let parent = null;
  for (const raw of String(path || '').split('/').slice(0, 4)) {
    const name = cleanName(raw); if (!name) continue;
    let f = await first(c.db, 'SELECT id FROM folders WHERE section = ? AND name = ? COLLATE NOCASE AND ' + (parent ? 'parent_id = ?' : 'parent_id IS NULL'), ...[section, name].concat(parent ? [parent] : []));
    if (!f) f = { id: await run(c.db, 'INSERT INTO folders(section, parent_id, name, created_at) VALUES (?,?,?,?)', section, parent, name, now()) };
    parent = f.id;
  }
  return parent;
}
route('GET', '/api/folders', async (c) => ({ folders: await loadFolders(c, sectionOf(c.url.searchParams.get('section'))) }));
route('POST', '/api/admin/folders', async (c) => {
  const b = await c.body(), section = sectionOf(b.section), name = cleanName(b.name);
  if (!name) throw new HttpError(400, 'Give the folder a name');
  const parent = await checkFolder(c, section, b.parent_id);
  const dup = await first(c.db, 'SELECT 1 FROM folders WHERE section = ? AND name = ? COLLATE NOCASE AND ' + (parent ? 'parent_id = ?' : 'parent_id IS NULL'), ...[section, name].concat(parent ? [parent] : []));
  if (dup) throw new HttpError(409, 'There is already a folder with this name here.');
  const id = await run(c.db, 'INSERT INTO folders(section, parent_id, name, created_at) VALUES (?,?,?,?)', section, parent, name, now());
  c.note(name, section + ' folder created');
  return { id };
}, { admin: true });
route('PUT', '/api/admin/folders/:id', async (c, { id }) => {
  const f = await first(c.db, 'SELECT * FROM folders WHERE id = ?', Number(id));
  if (!f) throw new HttpError(404, 'Folder not found');
  const b = await c.body(), rows = await loadFolders(c, f.section);
  const name = b.name === undefined ? f.name : cleanName(b.name);
  if (!name) throw new HttpError(400, 'Give the folder a name');
  const parent = b.parent_id === undefined ? f.parent_id : await checkFolder(c, f.section, b.parent_id);
  if (parent && isInside(rows, parent, f.id)) throw new HttpError(400, 'A folder cannot be moved into itself.');
  const dup = await first(c.db, 'SELECT 1 FROM folders WHERE section = ? AND name = ? COLLATE NOCASE AND id != ? AND ' + (parent ? 'parent_id = ?' : 'parent_id IS NULL'), ...[f.section, name, f.id].concat(parent ? [parent] : []));
  if (dup) throw new HttpError(409, 'There is already a folder with this name here.');
  await run(c.db, 'UPDATE folders SET name = ?, parent_id = ? WHERE id = ?', name, parent, f.id);
  c.note(name, b.parent_id !== undefined ? 'folder moved' : 'folder renamed');
  return { ok: true };
}, { admin: true });
// deleting a folder never deletes what is in it: the contents move up one level
route('DELETE', '/api/admin/folders/:id', async (c, { id }) => {
  const f = await first(c.db, 'SELECT * FROM folders WHERE id = ?', Number(id));
  if (!f) throw new HttpError(404, 'Folder not found');
  const table = SECTIONS[f.section];
  await c.db.batch([
    c.db.prepare(`UPDATE ${table} SET folder_id = ? WHERE folder_id = ?`).bind(f.parent_id, f.id),
    c.db.prepare('UPDATE folders SET parent_id = ? WHERE parent_id = ?').bind(f.parent_id, f.id),
    c.db.prepare('DELETE FROM folders WHERE id = ?').bind(f.id),
  ]);
  c.note(f.name, 'folder deleted; its contents moved up');
  return { ok: true };
}, { admin: true });
route('POST', '/api/admin/folders/move', async (c) => {
  const b = await c.body(), section = sectionOf(b.section), table = SECTIONS[section];
  const ids = (Array.isArray(b.ids) ? b.ids : []).map(Number).filter(Number.isInteger).slice(0, 500);
  if (!ids.length) throw new HttpError(400, 'Nothing to move');
  const target = await checkFolder(c, section, b.folder_id);
  const paths = folderPaths(await loadFolders(c, section));
  await c.db.batch(ids.map(i => c.db.prepare(`UPDATE ${table} SET folder_id = ?${section === 'file' ? ', folder = ?' : ''} WHERE id = ?`).bind(...[target].concat(section === 'file' ? [target ? paths.get(target) : null] : [], [i]))));
  c.note(ids.length + ' item' + (ids.length === 1 ? '' : 's'), 'moved to ' + (target ? paths.get(target) : 'the top'));
  return { moved: ids.length };
}, { admin: true });
// one click: a folder per department, and everything of that department inside it
route('POST', '/api/admin/folders/from-areas', async (c) => {
  let made = 0, filed = 0;
  for (const [section, table] of Object.entries(SECTIONS)) {
    for (const a of await all(c.db, 'SELECT id, name FROM areas ORDER BY name')) {
      const n = (await first(c.db, `SELECT COUNT(*) AS n FROM ${table} WHERE area_id = ? AND folder_id IS NULL`, a.id)).n;
      if (!n) continue;
      let f = await first(c.db, 'SELECT id FROM folders WHERE section = ? AND parent_id IS NULL AND name = ? COLLATE NOCASE', section, a.name);
      if (!f) { f = { id: await run(c.db, 'INSERT INTO folders(section, parent_id, name, created_at) VALUES (?,?,?,?)', section, null, cleanName(a.name), now()) }; made++; }
      await run(c.db, `UPDATE ${table} SET folder_id = ? WHERE area_id = ? AND folder_id IS NULL`, f.id, a.id); filed += n;
    }
  }
  const paths = folderPaths(await loadFolders(c, 'file'));
  for (const [fid, p] of paths) await run(c.db, 'UPDATE documents SET folder = ? WHERE folder_id = ?', p, fid);
  c.note('folders from departments', made + ' folders made, ' + filed + ' items filed');
  return { made, filed };
}, { admin: true });
// browsing for a link: one folder at a time (or a search over everything), a page at a time, so thousands of items stay usable
route('GET', '/api/browse', async (c) => {
  const q = c.url.searchParams, section = sectionOf(q.get('section')), text = (q.get('q') || '').trim(), pat = likePattern(text);
  const folder = q.get('folder') ? Number(q.get('folder')) : null, offset = Math.max(0, Number(q.get('offset')) || 0), limit = Math.min(60, Math.max(1, Number(q.get('limit')) || 30));
  const rows = await loadFolders(c, section), paths = folderPaths(rows), by = new Map(rows.map(r => [r.id, r]));
  const crumbs = []; for (let cur = folder ? by.get(folder) : null, g = 0; cur && g++ < 50; cur = cur.parent_id ? by.get(cur.parent_id) : null) crumbs.unshift({ id: cur.id, name: cur.name });
  const where = text ? '' : (folder ? 'AND x.folder_id = ?' : 'AND x.folder_id IS NULL'), args = text ? [] : (folder ? [folder] : []);
  let items = [], total = 0;
  if (section === 'file') {
    const base = `FROM documents x LEFT JOIN document_versions v ON v.document_id = x.id AND v.version = x.version LEFT JOIN files f ON f.id = v.file_id WHERE x.status = 'active' ${text ? "AND (x.name LIKE ?1 ESCAPE '\\' OR x.description LIKE ?1 ESCAPE '\\')" : where}`;
    total = (await first(c.db, `SELECT COUNT(*) AS n ${base}`, ...(text ? [pat] : args))).n;
    items = (await all(c.db, `SELECT x.id, x.name, x.kind, x.folder_id, f.id AS file_id, f.mime, f.size ${base} ORDER BY x.name COLLATE NOCASE LIMIT ${limit} OFFSET ${offset}`, ...(text ? [pat] : args)))
      .map(d => ({ type: 'document', id: d.id, label: d.name, kind: DOC_KIND_LABEL[d.kind] || 'Document', image: d.mime && /^image\//.test(d.mime) ? d.file_id : null, size: d.size, path: d.folder_id ? paths.get(d.folder_id) : '' }));
  } else if (section === 'process') {
    const base = `FROM flows x WHERE x.status = 'active' ${text ? "AND x.name LIKE ?1 ESCAPE '\\'" : where}`;
    total = (await first(c.db, `SELECT COUNT(*) AS n ${base}`, ...(text ? [pat] : args))).n;
    items = (await all(c.db, `SELECT x.id, x.name, x.graph, x.folder_id ${base} ORDER BY x.name COLLATE NOCASE LIMIT ${limit} OFFSET ${offset}`, ...(text ? [pat] : args)))
      .map(f => ({ type: 'flow', id: f.id, label: f.name, kind: 'Process', steps: parse(f.graph, { nodes: [] }).nodes.filter(n => !['start', 'end'].includes(n.type)).map(n => ({ id: n.id, name: n.name })), path: f.folder_id ? paths.get(f.folder_id) : '' }));
  }
  const children = text ? [] : rows.filter(r => (r.parent_id || null) === (folder || null)).map(r => ({ id: r.id, name: r.name }));
  return { section, folder, path: crumbs, folders: children, items, total, offset, limit };
});

/** Choice fields can take their options from the company's own lists: departments, the values of a tag category, or the objects of a class. Resolved when a form is read, so the list is always current. */
async function linkOptions(db, forms) {
  const byId = new Map(forms.map(f => [f.id, f]));
  for (const form of forms) for (const fd of form.fields) {
    const src = fd.optionsFrom;
    if (!src || !['select', 'radio'].includes(fd.type)) continue;
    let list = [];
    if (src.type === 'areas') list = (await all(db, 'SELECT name FROM areas ORDER BY name')).map(r => r.name);
    else if (src.type === 'tags' && src.category) list = (await all(db, 'SELECT value FROM tags WHERE category = ? ORDER BY value', String(src.category))).map(r => r.value);
    else if (src.type === 'class' && byId.has(Number(src.formId))) {
      const target = byId.get(Number(src.formId));
      list = (await all(db, 'SELECT id, data FROM submissions WHERE form_id = ? ORDER BY id DESC LIMIT 500', target.id)).map(r => recordLabel(target, r.id, parse(r.data, {}), src.labelKey || undefined));
    }
    fd.options = [...new Set(list.filter(x => x != null && x !== ''))].sort((a, b) => String(a).localeCompare(String(b)));
  }
}

// ---------------------------------------------------------------- the public example (its own database, DB_DEMO)
const PERSONAS = { admin: DEMO_ADMIN.email, anna: 'anna@example.com', bram: 'bram@example.com', sanne: 'sanne@example.com', carla: 'carla@example.com', daan: 'daan@example.com', eva: 'eva@example.com' };
async function ensureDemoData(c) {
  if (!(await first(c.db, 'SELECT id FROM persons LIMIT 1'))) { await resetDemo(c.db, c.files); await run(c.db, "INSERT OR REPLACE INTO settings(key, value) VALUES ('demo_seeded_at', ?)", String(Date.now())); }
}
route('POST', '/api/demo/enter', async (c) => {
  if (!c.demo) throw new HttpError(404, 'Not available');
  await ensureDemoData(c);
  let b = {}; try { b = (await c.body()) || {}; } catch { /* default persona */ }
  const email = PERSONAS[b.as] || PERSONAS.admin;
  const p = await first(c.db, 'SELECT id FROM persons WHERE email = ?', email);
  if (!p) throw new HttpError(404, 'Demo person not found');
  await startSession(c, p.id);
  c.cookies.push(`${MODE_COOKIE}=example; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}`);
  return { ok: true };
}, { public: true, noCompany: true });
// back to the real workspace
route('POST', '/api/demo/leave', async (c) => {
  c.cookies.push(`${MODE_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`);
  return { ok: true };
}, { public: true, noCompany: true });
route('POST', '/api/demo/reset', async (c) => {
  if (!c.demo) throw new HttpError(404, 'Not available');
  const nowMs = Date.now();
  const seeded = await first(c.db, "SELECT value FROM settings WHERE key = 'demo_seeded_at'");
  if (seeded && nowMs - Number(seeded.value) < 10 * 60000) throw new HttpError(429, 'The example was reset a moment ago. Try again in a few minutes.');
  await resetDemo(c.db, c.files);
  await run(c.db, "INSERT OR REPLACE INTO settings(key, value) VALUES ('demo_seeded_at', ?)", String(Date.now()));
  return { ok: true };
}, { public: true, noCompany: true });

route('POST', '/api/admin/assign-area', async (c) => {
  const b = await c.body();
  const table = { flow: 'flows', form: 'forms', dashboard: 'dashboards', document: 'documents' }[b.entity];
  if (!table) throw new HttpError(400, 'Unknown item type');
  const row = await first(c.db, 'SELECT id, name FROM ' + table + ' WHERE id = ?', Number(b.id));
  if (!row) throw new HttpError(404, 'Item not found');
  const aid = await areaOf(c, b.area_id);
  await run(c.db, 'UPDATE ' + table + ' SET area_id = ? WHERE id = ?', aid, row.id);
  if (b.entity === 'form') c._forms = null;
  c.note(row.name, 'Area: ' + (aid ? (await first(c.db, 'SELECT name FROM areas WHERE id = ?', aid)).name : 'none'));
  return { ok: true };
}, { admin: true });

// first-time help: the usual departments, so the workspace starts with a structure (only when there are no areas yet)
route('POST', '/api/admin/areas/starter', async (c) => {
  if ((await first(c.db, 'SELECT count(*) AS n FROM areas')).n) throw new HttpError(409, 'There are areas already');
  const starter = [['Finance', '#3d5a80'], ['People & HR', '#7a4e6d'], ['Sales', '#c08a1c'], ['Operations', '#1e5b45'], ['IT', '#8a8678']];
  await c.db.batch(starter.map(([n, col]) => c.db.prepare('INSERT INTO areas(name, description, color, created_at) VALUES (?,?,?,?)').bind(n, '', col, now())));
  c.note('Starter areas', starter.map(x => x[0]).join(', '));
  return { ok: true };
}, { admin: true });

// ---------------------------------------------------------------- files (bytes in R2, register in D1)
const MAX_FILE = 10 * 1024 * 1024;
const INLINE_OK = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/gif', 'image/webp', 'text/plain']);
const EXT_MIME = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', txt: 'text/plain', md: 'text/plain', csv: 'text/csv',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', zip: 'application/zip', json: 'application/json', xml: 'application/xml' };
const BLOCKED_EXT = /\.(exe|bat|cmd|com|scr|msi|js|mjs|vbs|ps1|sh|jar|html?|svg|php)$/i;
const safeName = (n) => (String(n || 'file').replace(/[\\/:*?"<>|\r\n]+/g, '_').trim().slice(0, 150)) || 'file';
const mimeFor = (name, given) => { const ext = (/\.([a-z0-9]+)$/i.exec(name) || [])[1]; return EXT_MIME[(ext || '').toLowerCase()] || (given && /^[a-z]+\/[a-z0-9.+-]+$/i.test(given) && !/html|svg|javascript|xml/i.test(given) ? given : 'application/octet-stream'); };

route('POST', '/api/files', async (c) => {
  if (!c.files) throw new HttpError(503, 'File storage is not set up (R2 binding FILES).');
  const name = safeName(c.url.searchParams.get('name'));
  if (BLOCKED_EXT.test(name)) throw new HttpError(415, 'This kind of file is not allowed (programs, web pages and scripts).');
  if (Number(c.req.headers.get('content-length') || 0) > MAX_FILE) throw new HttpError(413, 'Files can be at most 10 MB.');
  const loose = (await first(c.db, 'SELECT count(*) AS n FROM files WHERE uploaded_by = ? AND attached_at IS NULL AND created_at > ?', c.user.id, new Date(Date.now() - 86400000).toISOString().slice(0, 19).replace('T', ' '))).n;
  if (loose >= 40) throw new HttpError(429, 'Too many unused uploads: finish or cancel the forms you have open first.');
  const buf = await c.req.arrayBuffer();
  if (!buf.byteLength) throw new HttpError(400, 'The file is empty.');
  if (buf.byteLength > MAX_FILE) throw new HttpError(413, 'Files can be at most 10 MB.');
  const key = 'f/' + randomToken().slice(0, 32), mime = mimeFor(name, c.url.searchParams.get('type'));
  await c.files.put(key, buf, { httpMetadata: { contentType: mime } });
  const id = await run(c.db, 'INSERT INTO files(key, name, mime, size, uploaded_by, created_at) VALUES (?,?,?,?,?,?)', key, name, mime, buf.byteLength, c.user.id, now());
  return { id, name, size: buf.byteLength, mime };
});

async function canReadFile(c, f) {
  if (c.user.is_admin || f.uploaded_by === c.user.id) return true;
  if (await first(c.db, "SELECT 1 FROM document_versions v JOIN documents d ON d.id = v.document_id WHERE v.file_id = ? AND d.status != 'archived' AND ((v.stage = 'published' AND d.status != 'draft') OR d.owner_id = ?)", f.id, c.user.id)) return true;
  if (f.form_id) { const form = (await c.forms()).find(x => x.id === f.form_id); if (form && canViewForm(c.user, await c.dir(), form)) return true; }
  if (f.instance_id) { const inst = await first(c.db, 'SELECT * FROM instances WHERE id = ?', f.instance_id); if (inst && await canSeeInstance(c, inst)) return true; }
  return false;
}
route('GET', '/api/files/:id', async (c, { id }) => {
  const f = await first(c.db, 'SELECT * FROM files WHERE id = ?', Number(id));
  if (!f) throw new HttpError(404, 'File not found');
  if (!(await canReadFile(c, f))) throw new HttpError(403, 'No access to this file');
  const obj = c.files ? await c.files.get(f.key) : null;
  if (!obj) throw new HttpError(404, 'The file itself is missing');
  const inline = INLINE_OK.has(f.mime);
  return new Response(obj.body, { headers: {
    'content-type': inline ? f.mime : 'application/octet-stream',
    'content-disposition': `${inline && c.url.searchParams.get('download') !== '1' ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name)}`,
    'x-content-type-options': 'nosniff', 'content-security-policy': "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:", 'cache-control': 'private, no-store', 'content-length': String(f.size) } });
});

// ---------------------------------------------------------------- documents: the company library (norms, policies, instructions, templates)
const DOC_KINDS = ['norm', 'policy', 'procedure', 'instruction', 'template', 'photo', 'other'];
/** The form as one step asks it: only the chosen fields (and the headings that belong to them). */
function stepForm(form, node) {
  const keys = node && Array.isArray(node.fields) && node.fields.length ? new Set(node.fields) : null;
  if (!keys) return form;
  const fields = []; let heading = null;
  for (const f of form.fields) {
    if (f.type === 'heading') { heading = f; continue; }
    if (keys.has(f.key)) { if (heading) { fields.push(heading); heading = null; } fields.push(f); }
  }
  return { ...form, fields, partial: true };
}
/** stepForm, with the rules across fields that can already be judged: those whose fields are all known at this point. */
function askForm(form, node, vars) {
  const f = stepForm(form, node);
  if (f.partial) {
    const known = new Set([...Object.keys(vars || {}), ...f.fields.map(x => x.key)]);
    f.checks = (f.checks || []).filter(ch => { try { return FB.expr.identifiers(ch.rule).every(i => known.has(String(i).split('.')[0])); } catch { return false; } });
  }
  return f;
}
/** May this person see what this step collected? Administrators, the process owner and whoever entered it always may. */
function canSeeStep(user, D, node, entry, inst, ownerId) {
  if (user.is_admin || (ownerId && ownerId === user.id) || (entry.completed_by && entry.completed_by === user.id)) return true;
  const v = node && node.visibleTo;
  if (!v || v.type === 'everyone') return true;
  if (v.type === 'tags') return D.hasTags(user.id, v.tagIds);
  if (v.type === 'doer') return D.matches(user.id, (node && node.assignee) || { type: 'initiator' }, inst);
  return true;
}
/** What was collected in a case, step by step, as this person may see it. */
async function caseFile(c, inst, graph, ownerId) {
  const D = await c.dir(), nodes = new Map((graph.nodes || []).map(n => [n.id, n]));
  const tasks = await all(c.db, "SELECT t.id, t.node_id, t.name, t.form_id, t.completed_at, t.completed_by, t.data, t.submission_id, p.name AS who FROM tasks t LEFT JOIN persons p ON p.id = t.completed_by WHERE t.instance_id = ? AND t.status = 'done' ORDER BY t.id", inst.id);
  const subs = await all(c.db, 'SELECT s.id, s.form_id, s.task_id, s.data, s.created_at, p.name AS who FROM submissions s LEFT JOIN persons p ON p.id = s.person_id WHERE s.instance_id = ? ORDER BY s.id', inst.id);
  const start = (graph.nodes || []).find(n => n.type === 'start'), entries = [];
  const req = start && start.formId ? subs.find(s => !s.task_id && s.form_id === Number(start.formId)) : null;
  if (req) {   // the request shows what the request itself asked (the row also holds what later steps added)
    let data = parse(req.data, {});
    if (Array.isArray(start.fields) && start.fields.length) { const keep = new Set(start.fields.flatMap(k => [k, k + '_label'])); data = Object.fromEntries(Object.entries(data).filter(([k]) => keep.has(k))); }
    entries.push({ id: 'r' + req.id, task_id: null, node_id: start.id, name: 'Request', form_id: req.form_id, who: req.who, created_at: req.created_at, completed_by: inst.started_by, data });
  }
  for (const t of tasks) {
    let data = t.data ? parse(t.data, null) : null;
    if (!data) { const s = subs.find(x => x.id === t.submission_id) || subs.find(x => x.task_id === t.id); data = s ? parse(s.data, null) : null; }   // (cases from before steps remembered their own input)
    if (!data || !t.form_id) continue;
    entries.push({ id: 't' + t.id, task_id: t.id, node_id: t.node_id, name: t.name, form_id: t.form_id, who: t.who, created_at: t.completed_at, completed_by: t.completed_by, data });
  }
  return entries.filter(e => canSeeStep(c.user, D, nodes.get(e.node_id), e, inst, ownerId));
}
// ---------------------------------------------------------------- test mode: walk through a process without saving anything
// Stateless: the browser sends who starts it, the request data and the data of each step so far; the server replays that with the real engine and rules
// (in memory: no cases, tasks, records, mails or webhooks are made) and answers where the case is, who gets the next step, and what each person sees.
route('POST', '/api/admin/flows/:id/test', async (c, { id }) => {
  const f = await first(c.db, 'SELECT * FROM flows WHERE id = ?', Number(id));
  if (!f) throw new HttpError(404, 'Flow not found');
  const b = await c.body();
  const graph = b.graph && Array.isArray(b.graph.nodes) && Array.isArray(b.graph.edges) ? b.graph : parse(f.graph, { nodes: [], edges: [] });
  const forms = await c.forms(), D = await c.dir(), formById = new Map(forms.map(x => [x.id, x]));
  const issues = FB.logic.lintFlow(graph, forms.filter(x => x.status !== 'archived').map(x => x.id), forms);
  const s = startNode(graph), nodes = new Map(graph.nodes.map(n => [n.id, n]));
  if (!s) return { ok: false, issues, entries: [], log: [] };
  const person = (pid) => D.persons.get(Number(pid)) || null;
  const initiatorId = person(b.initiatorId) ? Number(b.initiatorId) : c.user.id, initiator = D.profile(initiatorId);
  const viewer = person(b.viewAs) || person(initiatorId) || c.user;
  const proc = { id: 0, flowName: f.name, graph, vars: { initiator, process: f.name }, title: f.name, status: 'running', started_by: initiatorId, finished_at: null };
  const log = [], entries = []; let open = null;
  const hostOf = (u) => { try { return new URL(u).host; } catch { return 'a web address'; } };
  const io = {
    now, forms: formById, describe: (r) => D.describe(r), log: (m) => log.push(m),
    createTask: (t) => { open = t; },
    createRecord: (form) => log.push('(test) A record would be added to “' + form.name + '”'),
    updateRecord: (form, rid) => log.push('(test) “' + form.name + '” #' + rid + ' would be updated'),
    webhook: (url) => log.push('(test) A message would be sent to ' + hostOf(url)),
  };
  const fail = (stage, index, form, res) => ({ ok: true, stage, index, errors: res.errors || {}, formErrors: res.formErrors || [], form, issues });
  // the request
  let startForm = null;
  if (s.formId && formById.get(Number(s.formId))) {
    startForm = askForm(formById.get(Number(s.formId)), s, proc.vars);
    if (b.startData == null) return { ok: true, stage: 'start', form: startForm, vars: proc.vars, issues, people: D.persons.size, entries: [], log: [] };
    const res = await finalizeForm(c, startForm, b.startData || {}, { initiator });
    if (!res.ok) return fail('start', 0, startForm, res);
    mergeFormData(proc, startForm, res.data, res.linked);
    entries.push({ name: 'Request', node_id: s.id, form_id: startForm.id, who: initiator.name, completed_by: initiatorId, data: res.data });
    log.push('Started by ' + initiator.name);
  } else log.push('Started by ' + initiator.name);
  advance(proc, s.id, io);
  // the steps done so far
  const steps = Array.isArray(b.steps) ? b.steps : [];
  for (let i = 0; i < steps.length && open; i++) {
    const t = open, node = nodes.get(t.nodeId) || {}; open = null;
    const actor = person(steps[i].actorId) || { id: 0, name: 'Someone' };
    const whole = t.formId ? formById.get(Number(t.formId)) : null;
    if (whole) {
      const form = askForm(whole, node, proc.vars), res = await finalizeForm(c, form, steps[i].data || {}, proc.vars);
      if (!res.ok) { open = t; return fail('step', i, form, res); }
      mergeFormData(proc, form, res.data, res.linked);
      entries.push({ name: t.name, node_id: t.nodeId, form_id: whole.id, who: actor.name, completed_by: actor.id, data: res.data });
    }
    log.push('Task “' + t.name + '” completed by ' + actor.name);
    advance(proc, t.nodeId, io);
  }
  const ownerId = f.owner_id, inst = { id: 0, started_by: initiatorId, vars: proc.vars };
  const seen = entries.filter(e => canSeeStep(viewer, D, nodes.get(e.node_id), e, inst, ownerId)).map(e => ({ name: e.name, form_id: e.form_id, who: e.who, data: e.data, hidden: false }));
  const hidden = entries.length - seen.length;
  let openOut = null;
  if (open) {
    const node = nodes.get(open.nodeId) || {}, whole = open.formId ? formById.get(Number(open.formId)) : null;
    const people = [...D.persons.values()].filter(p => p.active && D.matches(p.id, open.assignee, inst)).map(p => ({ id: p.id, name: p.name }));
    openOut = { nodeId: open.nodeId, name: open.name, instructions: node.instructions || '', assignee: D.describe(open.assignee), people, canDo: people.some(p => p.id === viewer.id), dueHours: node.dueHours || null,
      form: whole ? askForm(whole, node, proc.vars) : null, formName: whole ? whole.name : '' };
  }
  return { ok: true, stage: open ? 'open' : proc.status, status: proc.status, outcome: proc.vars.outcome || null, open: openOut, entries: seen, hiddenSteps: hidden, log, issues, vars: c.user.is_admin ? proc.vars : {},
    viewer: { id: viewer.id, name: viewer.name }, initiator: { id: initiatorId, name: initiator.name }, people: [...D.persons.values()].filter(p => p.active).map(p => ({ id: p.id, name: p.name })) };
}, { admin: true, edits: 'flow' });

/** The documents linked to a step; `sections` ({docId: "chapter 4.2"}) says which part of each one matters at that step. */
async function docsByIds(c, ids, sections) {
  ids = (ids || []).map(Number).filter(Number.isInteger);
  if (!ids.length) return [];
  const rows = await all(c.db, `SELECT d.id, d.name, d.kind, d.folder, d.folder_id, d.version, f.id AS file_id, f.name AS file_name, f.size, f.mime FROM documents d
    LEFT JOIN document_versions v ON v.document_id = d.id AND v.version = d.version LEFT JOIN files f ON f.id = v.file_id
    WHERE d.status NOT IN ('archived', 'draft') AND d.id IN (${ids.map(() => '?').join(',')}) ORDER BY d.name`, ...ids);
  return sections ? rows.map(d => ({ ...d, section: String(sections[d.id] || '') })) : rows;
}
/** "Quality / ISO 9001": at most two levels, short names, no slashes inside a name. */
const cleanFolder = (v) => String(v || '').split('/').map(s => s.trim().replace(/\s+/g, ' ').slice(0, 40)).filter(Boolean).slice(0, 2).join(' / ') || null;
const docRow = (d, today) => { const due = reviewDueAt(d); return { ...d, reviewDue: due, overdue: !!(due && due < today) }; };
async function takeFile(c, fileId, tx) {
  const f = await first(c.db, 'SELECT * FROM files WHERE id = ?', Number(fileId));
  if (!f || f.uploaded_by !== c.user.id || f.attached_at) throw new HttpError(400, 'Upload the file first');
  return f;
}
route('GET', '/api/documents', async (c) => {
  const today = now().slice(0, 10);
  const rows = await all(c.db, `SELECT d.*, p.name AS owner, f.id AS file_id, f.name AS file_name, f.size, f.mime, (SELECT COUNT(*) FROM document_versions v2 WHERE v2.document_id = d.id AND v2.stage != 'published') AS pending FROM documents d LEFT JOIN persons p ON p.id = d.owner_id
    LEFT JOIN document_versions v ON v.document_id = d.id AND v.version = d.version LEFT JOIN files f ON f.id = v.file_id
    WHERE (d.status != 'archived' AND (d.status != 'draft' OR d.owner_id = ?2)) OR ?1 = 1 ORDER BY d.name`, c.user.is_admin ? 1 : 0, c.user.id);
  const paths = folderPaths(await loadFolders(c, 'file'));
  return rows.map(d => docRow({ ...d, folder: d.folder_id ? paths.get(d.folder_id) || null : null }, today));
});
route('GET', '/api/documents/:id', async (c, { id }) => {
  const d = await first(c.db, 'SELECT d.*, p.name AS owner, a.name AS area FROM documents d LEFT JOIN persons p ON p.id = d.owner_id LEFT JOIN areas a ON a.id = d.area_id WHERE d.id = ?', Number(id));
  const canManage = !!(c.user.is_admin || (d && d.owner_id && d.owner_id === c.user.id));
  if (!d || (d.status === 'archived' && !c.user.is_admin) || (d.status === 'draft' && !canManage)) throw new HttpError(404, 'Document not found');
  const versions = await all(c.db, `SELECT v.version, v.note, v.stage, v.approved_at, ap.name AS approved_by_name, v.uploaded_at, p.name AS who, f.id AS file_id, f.name AS file_name, f.size, f.mime FROM document_versions v LEFT JOIN persons p ON p.id = v.uploaded_by
    LEFT JOIN persons ap ON ap.id = v.approved_by LEFT JOIN files f ON f.id = v.file_id WHERE v.document_id = ? AND (v.stage = 'published' OR ?) ORDER BY v.version DESC`, d.id, canManage ? 1 : 0);
  const usedIn = [];
  for (const fl of await all(c.db, "SELECT id, name, graph FROM flows WHERE status = 'active'")) for (const n of parse(fl.graph, { nodes: [] }).nodes) if ((n.docIds || []).map(Number).includes(d.id)) usedIn.push({ id: fl.id, flow: fl.name, step: n.name, section: String((n.docSections || {})[d.id] || '') });
  return { ...docRow({ ...d, folder: d.folder_id ? folderPaths(await loadFolders(c, 'file')).get(d.folder_id) || null : null }, now().slice(0, 10)), versions, usedIn, canManage, canApprove: !!c.user.is_admin, approval: (await c.settings()).doc_approval === '1' };
});
async function saveDocument(c, id, b) {
  const old = id ? await first(c.db, 'SELECT * FROM documents WHERE id = ?', id) : null;
  if (id && !old) throw new HttpError(404, 'Document not found');
  const name = String(b.name || (old && old.name) || '').trim().slice(0, 160);
  if (!name) throw new HttpError(400, 'Give the document a name');
  const kind = DOC_KINDS.includes(b.kind) ? b.kind : (old ? old.kind : 'procedure');
  const months = b.review_months === undefined ? (old ? old.review_months : 12) : Math.max(0, Math.min(60, Math.floor(Number(b.review_months)) || 0));
  const area = b.area_id === undefined ? (old ? old.area_id : null) : await areaOf(c, b.area_id);
  const owner = b.owner_id === undefined ? (old ? old.owner_id : c.user.id) : await personOf(c, b.owner_id);
  if (!(b.area_id === undefined ? (old && old.area_id) : b.area_id)) throw new HttpError(400, 'Choose an area first: every document belongs to a department.');
  const approval = (await c.settings()).doc_approval === '1';
  const status = !old && approval ? 'draft' : cleanStatus(b.status, old ? old.status : 'active'), desc = String(b.description === undefined ? (old ? old.description : '') : b.description || '').slice(0, 1000);
  let folderId = old ? old.folder_id : null;
  if (b.folder_id !== undefined) folderId = await checkFolder(c, 'file', b.folder_id);
  else if (b.folder !== undefined) folderId = cleanFolder(b.folder) ? await folderForPath(c, 'file', cleanFolder(b.folder)) : null;   // (a path such as “Quality / ISO 9001”)
  const folder = folderId ? folderPaths(await loadFolders(c, 'file')).get(folderId) || null : null;
  if (old) { await run(c.db, 'UPDATE documents SET folder_id = ?, name = ?, kind = ?, description = ?, area_id = ?, folder = ?, owner_id = ?, status = ?, review_months = ?, updated_at = ? WHERE id = ?', folderId, name, kind, desc, area, folder, owner, status, months, now(), old.id); return { id: old.id }; }
  const f = await takeFile(c, b.fileId);
  const did = await run(c.db, 'INSERT INTO documents(folder_id, name, kind, description, area_id, folder, owner_id, status, version, review_months, reviewed_at, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,1,?,?,?,?)', folderId, name, kind, desc, area, folder, owner, status, months, now(), now(), now());
  await c.db.batch([c.db.prepare('INSERT INTO document_versions(document_id, version, file_id, note, uploaded_by, uploaded_at, stage) VALUES (?,?,?,?,?,?,?)').bind(did, 1, f.id, String(b.note || '').slice(0, 300), c.user.id, now(), approval ? 'draft' : 'published'),
    c.db.prepare('UPDATE files SET attached_at = ? WHERE id = ?').bind(now(), f.id)]);
  return { id: did, needsApproval: approval };
}
route('POST', '/api/admin/documents', async (c) => saveDocument(c, null, await c.body()), { admin: true });
route('PUT', '/api/admin/documents/:id', async (c, { id }) => saveDocument(c, Number(id), await c.body()), { admin: true });
route('POST', '/api/documents/:id/versions', async (c, { id }) => {
  const d = await first(c.db, 'SELECT * FROM documents WHERE id = ?', Number(id));
  if (!d) throw new HttpError(404, 'Document not found');
  if (!c.user.is_admin && d.owner_id !== c.user.id) throw new HttpError(403, 'Only the owner or an administrator can upload a new version');
  const b = await c.body(), f = await takeFile(c, b.fileId), version = (await first(c.db, 'SELECT MAX(version) AS m FROM document_versions WHERE document_id = ?', d.id)).m + 1;
  const approval = (await c.settings()).doc_approval === '1';   // with approval on, a new version waits: everybody keeps seeing the published one
  await c.db.batch([c.db.prepare('INSERT INTO document_versions(document_id, version, file_id, note, uploaded_by, uploaded_at, stage) VALUES (?,?,?,?,?,?,?)').bind(d.id, version, f.id, String(b.note || '').slice(0, 300), c.user.id, now(), approval ? 'draft' : 'published'),
    c.db.prepare('UPDATE files SET attached_at = ? WHERE id = ?').bind(now(), f.id),
    approval ? c.db.prepare('UPDATE documents SET updated_at = ? WHERE id = ?').bind(now(), d.id) : c.db.prepare('UPDATE documents SET version = ?, reviewed_at = ?, updated_at = ? WHERE id = ?').bind(version, now(), now(), d.id)]);
  await logAudit(c, approval ? 'new draft' : 'new version', 'document', d.id, d.name, 'v' + version + ' · ' + f.name);
  return { version, needsApproval: approval };
});
// draft -> approved (an administrator, not the person who uploaded it) -> published (owner or administrator)
async function versionOf(c, id, v) {
  const d = await first(c.db, 'SELECT * FROM documents WHERE id = ?', Number(id));
  if (!d) throw new HttpError(404, 'Document not found');
  const ver = await first(c.db, 'SELECT * FROM document_versions WHERE document_id = ? AND version = ?', d.id, Number(v));
  if (!ver) throw new HttpError(404, 'Version not found');
  return { d, ver };
}
route('POST', '/api/documents/:id/versions/:v/approve', async (c, { id, v }) => {
  const { d, ver } = await versionOf(c, id, v);
  if (!c.user.is_admin) throw new HttpError(403, 'Only an administrator can approve a document.');
  if (ver.stage !== 'draft') throw new HttpError(409, 'This version is not waiting for approval.');
  if (ver.uploaded_by === c.user.id && (await first(c.db, 'SELECT COUNT(*) AS n FROM persons WHERE is_admin = 1 AND active = 1')).n > 1) throw new HttpError(403, 'Somebody else has to approve what you uploaded: two pairs of eyes.');
  await run(c.db, "UPDATE document_versions SET stage = 'approved', approved_by = ?, approved_at = ? WHERE id = ? AND stage = 'draft'", c.user.id, now(), ver.id);
  await logAudit(c, 'approved', 'document', d.id, d.name, 'v' + ver.version);
  return { ok: true };
});
route('POST', '/api/documents/:id/versions/:v/publish', async (c, { id, v }) => {
  const { d, ver } = await versionOf(c, id, v);
  if (!c.user.is_admin && d.owner_id !== c.user.id) throw new HttpError(403, 'Only the owner or an administrator can publish a document.');
  if (ver.stage !== 'approved') throw new HttpError(409, 'Only an approved version can be published.');
  await c.db.batch([
    c.db.prepare("UPDATE document_versions SET stage = 'published' WHERE id = ?").bind(ver.id),
    c.db.prepare("UPDATE documents SET version = ?, status = CASE WHEN status = 'draft' THEN 'active' ELSE status END, reviewed_at = ?, updated_at = ? WHERE id = ?").bind(ver.version, now(), now(), d.id),
  ]);
  await logAudit(c, 'published', 'document', d.id, d.name, 'v' + ver.version);
  return { ok: true };
});
route('DELETE', '/api/documents/:id/versions/:v', async (c, { id, v }) => {
  const { d, ver } = await versionOf(c, id, v);
  if (!c.user.is_admin && d.owner_id !== c.user.id) throw new HttpError(403, 'Only the owner or an administrator can remove a version.');
  if (ver.stage === 'published') throw new HttpError(409, 'A published version stays in the history.');
  const f = await first(c.db, 'SELECT id, key FROM files WHERE id = ?', ver.file_id);
  await c.db.batch([c.db.prepare('DELETE FROM document_versions WHERE id = ?').bind(ver.id), ...(f ? [c.db.prepare('DELETE FROM files WHERE id = ?').bind(f.id)] : [])]);
  if (f && c.files) await c.files.delete(f.key);
  await logAudit(c, 'removed', 'document', d.id, d.name, 'unpublished v' + ver.version);
  return { ok: true };
});
route('POST', '/api/documents/:id/review', async (c, { id }) => {
  const d = await first(c.db, 'SELECT id, name, owner_id FROM documents WHERE id = ?', Number(id));
  if (!d) throw new HttpError(404, 'Document not found');
  if (!c.user.is_admin && d.owner_id !== c.user.id) throw new HttpError(403, 'Only the owner or an administrator can mark a document as reviewed');
  await run(c.db, 'UPDATE documents SET reviewed_at = ? WHERE id = ?', now(), d.id);
  await logAudit(c, 'reviewed', 'document', d.id, d.name);
  return { ok: true };
});
route('DELETE', '/api/admin/documents/:id', async (c, { id }) => {
  const d = await first(c.db, 'SELECT id, name, status FROM documents WHERE id = ?', Number(id));
  if (!d) throw new HttpError(404, 'Document not found');
  if (d.status !== 'archived') throw new HttpError(409, 'Archive the document first: archived items can be deleted for good.');
  const files = await all(c.db, 'SELECT f.id, f.key FROM document_versions v JOIN files f ON f.id = v.file_id WHERE v.document_id = ?', d.id);
  for (const f of files) { if (c.files) await c.files.delete(f.key); }
  await c.db.batch([...files.map(f => c.db.prepare('DELETE FROM files WHERE id = ?').bind(f.id)), c.db.prepare('DELETE FROM documents WHERE id = ?').bind(d.id), c.db.prepare("DELETE FROM links WHERE (a_type = 'document' AND a_id = ?1) OR (b_type = 'document' AND b_id = ?1)").bind(d.id)]);
  c.note(d.name, files.length + ' file(s) deleted');
}, { admin: true });

/** Names a flow's formulas use that no earlier step provides: usually a typo (the formula then silently gives nothing). */
function unknownVariables(g, forms) {
  const fm = new Map(forms.map(f => [f.id, f]));
  const known = new Set(['initiator', 'process', 'outcome']), objects = new Set(['initiator']);
  const stNode = g.nodes.find(n => n.type === 'start');
  if (stNode && stNode.subjectForm && fm.get(Number(stNode.subjectForm))) { known.add('subject'); objects.add('subject'); }
  const addForm = (form) => {
    if (!form) return;
    objects.add(form.slug); known.add(form.slug);
    for (const fd of form.fields) { if (fd.type === 'heading') continue; known.add(fd.key); if (['person', 'record', 'file'].includes(fd.type)) { known.add(fd.key + '_label'); if (fd.type !== 'file') objects.add(fd.key); } }
  };
  for (const n of g.nodes) {
    if (n.formId) addForm(fm.get(Number(n.formId)));
    if (n.type === 'start' && n.subjectForm) addForm(fm.get(Number(n.subjectForm)));
    for (const a of FB.logic.assignments(n.assignments)) known.add(a.name);
    if (n.type === 'record' && n.mode !== 'update' && n.formId && fm.get(Number(n.formId))) known.add(fm.get(Number(n.formId)).slug);
  }
  const uses = [];
  const scan = (expr, where) => { if (!expr || !String(expr).trim()) return; let ids; try { ids = FB.expr.identifiers(expr); } catch { return; } for (const id of ids) uses.push({ name: id, where }); };
  for (const n of g.nodes) {
    if (n.type === 'start') scan(n.title, 'the process title');
    for (const a of FB.logic.assignments(n.assignments)) scan(a.expr, '“' + n.name + '”');
    for (const a of FB.logic.assignments(n.mapping)) scan(a.expr, '“' + n.name + '”');
    scan(n.recordId, '“' + n.name + '”');
  }
  for (const e of g.edges) scan(e.condition, 'an arrow condition' + (e.label ? ' (“' + e.label + '”)' : ''));
  const out = [], seen = new Set();
  const dist = (a, b) => { const m = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]); for (let j = 1; j <= b.length; j++) m[0][j] = j; for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) m[i][j] = Math.min(m[i - 1][j] + 1, m[i][j - 1] + 1, m[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return m[a.length][b.length]; };
  for (const u of uses) {
    const root = u.name.split('.')[0];
    if (known.has(u.name) || (u.name.includes('.') && objects.has(root)) || known.has(root) && u.name.includes('.')) continue;
    if (seen.has(u.name)) continue; seen.add(u.name);
    const near = [...known].filter(k => dist(k, root) <= 2 && k !== root).sort((a, b) => dist(a, root) - dist(b, root))[0];
    out.push({ name: u.name, where: u.where, hint: near || '' });
  }
  return out;
}

// ---------------------------------------------------------------- classes and objects
// A class is a register (form) with is_class = 1; its records are objects: a machine, a vehicle, a supplier. Processes can work on one of them.
const classOf = async (c, fid) => {
  const f = (await c.forms()).find(x => x.id === Number(fid));
  if (!f || !f.is_class || (f.status === 'archived' && !c.user.is_admin)) throw new HttpError(404, 'Class not found');
  return f;
};
route('GET', '/api/objects', async (c) => {
  const D = await c.dir();
  const counts = Object.fromEntries((await all(c.db, 'SELECT form_id, count(*) AS n FROM submissions GROUP BY form_id')).map(r => [r.form_id, r.n]));
  return (await c.forms()).filter(f => f.is_class && (f.status !== 'archived' || c.user.is_admin) && (canViewForm(c.user, D, f) || canAddForm(c.user, D, f)))
    .map(f => ({ id: f.id, name: f.name, description: f.description, area_id: f.area_id, status: f.status, count: counts[f.id] || 0, canAdd: f.status !== 'archived' && canAddForm(c.user, D, f) }));
});
route('GET', '/api/objects/:fid', async (c, { fid }) => {
  const form = await classOf(c, fid), D = await c.dir();
  const all_ = canViewForm(c.user, D, form);
  const rows = await all(c.db, `SELECT id, data, person_id FROM submissions WHERE form_id = ? ${all_ ? '' : 'AND person_id = ' + Number(c.user.id)} ORDER BY id DESC LIMIT 2000`, form.id);
  return { form, canAdd: form.status !== 'archived' && canAddForm(c.user, D, form), objects: rows.map(r => { const data = parse(r.data, {}); return { id: r.id, label: recordLabel(form, r.id, data), data }; }) };
});
route('GET', '/api/objects/:fid/:id', async (c, { fid, id }) => {
  const form = await classOf(c, fid), D = await c.dir();
  const rec = await first(c.db, 'SELECT s.*, p.name AS who FROM submissions s LEFT JOIN persons p ON p.id = s.person_id WHERE s.id = ? AND s.form_id = ?', Number(id), form.id);
  if (!rec) throw new HttpError(404, 'Object not found');
  if (!canViewForm(c.user, D, form) && rec.person_id !== c.user.id) throw new HttpError(403, 'No access');
  const data = parse(rec.data, {});
  const runs = await all(c.db, `SELECT i.id, i.title, i.status, i.created_at, i.finished_at, f.name AS flow, p.name AS started_by FROM instances i JOIN flows f ON f.id = i.flow_id LEFT JOIN persons p ON p.id = i.started_by
    WHERE i.subject_form_id = ? AND i.subject_id = ? ORDER BY i.id DESC LIMIT 100`, form.id, rec.id);
  const startable = (await all(c.db, "SELECT id, name, description, graph FROM flows WHERE status = 'active' ORDER BY name")).flatMap(f => {
    const st = startNode(parse(f.graph, { nodes: [] }));
    return st && Number(st.subjectForm) === form.id && tagRule(c.user, D, st.startTags) ? [{ id: f.id, name: f.name, description: f.description, form_id: st.formId || null }] : [];
  });
  const linking = (await c.forms()).flatMap(f => f.fields.filter(x => x.type === 'record' && Number(x.recordForm) === form.id).map(x => ({ f, key: x.key })));
  const linkedFrom = [];
  for (const l of linking) for (const r of await all(c.db, `SELECT id FROM submissions WHERE form_id = ? AND json_extract(data, '$.${l.key}') = ? ORDER BY id DESC LIMIT 50`, l.f.id, rec.id)) linkedFrom.push({ formId: l.f.id, form: l.f.name, id: r.id });
  return { form, object: { id: rec.id, label: recordLabel(form, rec.id, data), data, created_at: rec.created_at, updated_at: rec.updated_at, who: rec.who }, runs, startable, linkedFrom, canEdit: !!c.user.is_admin };
});

// ---------------------------------------------------------------- links: connect anything to anything
// An end of a link is { type: 'document' | 'object' | 'flow', id, sub }: sub is a step of a flow (its node id). a "refers to" b; both ends show the link.
const LINK_TYPES = ['document', 'object', 'flow', 'url'];   // url: something outside Ordovia (id 0, the address in sub)
/** Where a web address lives, in words: so people know what they are about to open. */
function urlKind(href) {
  let h = ''; try { h = new URL(href).hostname.toLowerCase(); } catch { return 'Web'; }
  if (/(^|\.)sharepoint\.com$|(^|\.)sharepoint-df\.com$/.test(h)) return 'SharePoint';
  if (/(^|\.)1drv\.ms$|(^|\.)onedrive\.live\.com$/.test(h)) return 'OneDrive';
  if (/(^|\.)teams\.microsoft\.com$|(^|\.)teams\.live\.com$/.test(h)) return 'Teams';
  if (/(^|\.)office\.com$|(^|\.)office365\.com$/.test(h)) return 'Microsoft 365';
  if (/(^|\.)drive\.google\.com$|(^|\.)docs\.google\.com$/.test(h)) return 'Google Drive';
  return 'Web';
}
function cleanUrl(u) { try { const x = new URL(String(u || '').trim()); return x.protocol === 'https:' && x.hostname.includes('.') ? x.href.slice(0, 500) : null; } catch { return null; } }
const DOC_KIND_LABEL = { norm: 'Norm', policy: 'Policy', procedure: 'Procedure', instruction: 'Work instruction', template: 'Template', photo: 'Photo / drawing', other: 'Document' };
const refKey = (r) => `${r.type}:${Number(r.id)}:${r.sub || ''}`;
const cleanRef = (r) => ({ type: String((r || {}).type || ''), id: Number((r || {}).id), sub: (r || {}).sub ? String(r.sub).slice(0, (r || {}).type === 'url' ? 500 : 40) : null });

/** What the ends of links look like to this user: label, kind, where it lives, a picture if it is one. Ends that are gone or not visible come back with gone: true. */
async function describeRefs(c, refs) {
  const out = new Map(), D = await c.dir(), forms = await c.formsMap();
  const ids = (t) => [...new Set(refs.filter(r => r.type === t && Number.isInteger(r.id)).map(r => r.id))];
  const qs = (a) => a.map(() => '?').join(',');
  const docIds = ids('document'), objIds = ids('object'), flowIds = ids('flow');
  const docs = new Map((docIds.length ? await all(c.db, `SELECT d.id, d.name, d.kind, d.status, d.version, f.id AS file_id, f.mime FROM documents d LEFT JOIN document_versions v ON v.document_id = d.id AND v.version = d.version LEFT JOIN files f ON f.id = v.file_id WHERE d.id IN (${qs(docIds)})`, ...docIds) : []).map(d => [d.id, d]));
  const objs = new Map((objIds.length ? await all(c.db, `SELECT id, form_id, person_id, data FROM submissions WHERE id IN (${qs(objIds)})`, ...objIds) : []).map(o => [o.id, o]));
  const flows = new Map((flowIds.length ? await all(c.db, `SELECT id, name, graph, status FROM flows WHERE id IN (${qs(flowIds)})`, ...flowIds) : []).map(f => [f.id, f]));
  for (const r of refs) {
    let info = { type: r.type, id: r.id, sub: r.sub || null, gone: true, label: '(removed)', kind: '', href: '', image: null, sub_label: '' };
    if (r.type === 'url') {
      const u = cleanUrl(r.sub);
      if (u) info = { ...info, gone: false, label: r.title || new URL(u).hostname, kind: urlKind(u), href: u, external: true };
    } else if (r.type === 'document') {
      const d = docs.get(r.id);
      if (d && (d.status !== 'archived' || c.user.is_admin)) info = { ...info, gone: false, label: d.name, kind: DOC_KIND_LABEL[d.kind] || 'Document', href: '#/documents/' + d.id, image: d.mime && /^image\//.test(d.mime) ? d.file_id : null, file_id: d.file_id };
    } else if (r.type === 'object') {
      const o = objs.get(r.id), form = o && forms.get(o.form_id);
      if (o && form && form.is_class && (canViewForm(c.user, D, form) || o.person_id === c.user.id)) info = { ...info, gone: false, label: recordLabel(form, o.id, parse(o.data, {})), kind: form.name, href: `#/objects/${form.id}/${o.id}`, form_id: form.id };
    } else if (r.type === 'flow') {
      const f = flows.get(r.id);
      if (f && (f.status === 'active' || c.user.is_admin)) {
        const node = r.sub ? parse(f.graph, { nodes: [] }).nodes.find(n => n.id === r.sub) : null;
        if (!r.sub || node) info = { ...info, gone: false, label: f.name, kind: 'Process', href: '#/handbook/' + f.id, sub_label: node ? node.name : '' };
      }
    }
    out.set(refKey(r), info);
  }
  return out;
}

/** The links of one end, both directions. `vars` (a run's data) hides outgoing links whose condition is false. Links made in the flow itself (documents at a step) are included, read-only. */
async function linksOf(c, ref, vars) {
  ref = cleanRef(ref);
  const sub = ref.sub || null;
  const rowsOut = await all(c.db, 'SELECT * FROM links WHERE a_type = ? AND a_id = ? AND a_sub IS ? ORDER BY id', ref.type, ref.id, sub);
  const rowsIn = await all(c.db, 'SELECT * FROM links WHERE b_type = ? AND b_id = ? AND b_sub IS ? ORDER BY id', ref.type, ref.id, sub);
  const outs = rowsOut.map(l => ({ linkId: l.id, note: l.note || '', showIf: l.show_if || '', title: l.title || '', ref: cleanRef({ type: l.b_type, id: l.b_id, sub: l.b_sub }) }));
  const ins = rowsIn.map(l => ({ linkId: l.id, note: l.note || '', showIf: l.show_if || '', ref: cleanRef({ type: l.a_type, id: l.a_id, sub: l.a_sub }) }));
  if (ref.type === 'flow' && sub) {   // documents chosen at this step in the designer
    const fl = await first(c.db, 'SELECT graph FROM flows WHERE id = ?', ref.id);
    const node = fl && parse(fl.graph, { nodes: [] }).nodes.find(n => n.id === sub);
    for (const did of (node && node.docIds) || []) outs.push({ linkId: null, derived: true, note: String((node.docSections || {})[did] || ''), showIf: '', ref: cleanRef({ type: 'document', id: did }) });
  }
  if (ref.type === 'document' && !sub) {   // steps that use this document
    for (const fl of await all(c.db, "SELECT id, graph FROM flows WHERE status = 'active'")) for (const n of parse(fl.graph, { nodes: [] }).nodes) if ((n.docIds || []).map(Number).includes(ref.id)) ins.push({ linkId: null, derived: true, note: String((n.docSections || {})[ref.id] || ''), showIf: '', ref: cleanRef({ type: 'flow', id: fl.id, sub: n.id }) });
  }
  const m = await describeRefs(c, [...outs, ...ins].map(x => x.ref));
  const build = (list, hide) => list.map(x => ({ ...m.get(refKey(x.ref)), ...(x.ref.type === 'url' && x.title ? { label: x.title } : {}), linkId: x.linkId, derived: !!x.derived, note: x.note, showIf: x.showIf }))
    .filter(x => (!x.gone || c.user.is_admin) && !(hide && x.showIf && !FB.expr.truthy(FB.expr.safe(x.showIf, vars, false))));
  return { out: build(outs, !!vars), in: build(ins, false) };
}

/** Who may change a link: administrators, and the owner of a document at either end. */
async function canEditLink(c, ...refs) {
  if (c.user.is_admin) return true;
  for (const r of refs) if (r.type === 'document' && await first(c.db, 'SELECT 1 FROM documents WHERE id = ? AND owner_id = ?', r.id, c.user.id)) return true;
  return false;
}

route('GET', '/api/links', async (c) => {
  const q = c.url.searchParams, ref = cleanRef({ type: q.get('type'), id: q.get('id'), sub: q.get('sub') });
  if (!LINK_TYPES.includes(ref.type) || !Number.isInteger(ref.id)) throw new HttpError(400, 'Unknown item');
  return { ...(await linksOf(c, ref)), canEdit: await canEditLink(c, ref) };
});
route('POST', '/api/links', async (c) => {
  const b = await c.body(), a = cleanRef(b.a), t = cleanRef(b.b);
  for (const r of [a, t]) {
    if (!LINK_TYPES.includes(r.type) || !Number.isInteger(r.id)) throw new HttpError(400, 'Unknown item');
    if (r.sub && r.type !== 'flow' && r.type !== 'url') throw new HttpError(400, 'Only a process has steps');
  }
  if (a.type === 'url') throw new HttpError(400, 'A link starts from an item in Ordovia; the web address is where it points to.');
  if (t.type === 'url') {
    const u = cleanUrl(t.sub);
    if (!u) throw new HttpError(400, 'Use a full web address starting with https:// (for example a SharePoint, OneDrive or Teams link).');
    t.sub = u; t.id = 0;
  }
  if (refKey(a) === refKey(t)) throw new HttpError(400, 'An item cannot be linked to itself');
  if (!(await canEditLink(c, a, t))) throw new HttpError(403, 'Only an administrator or the owner of the document can link it');
  const m = await describeRefs(c, [a, t]);
  if (m.get(refKey(a)).gone || m.get(refKey(t)).gone) throw new HttpError(404, 'One of the two items does not exist');
  const note = String(b.note || '').trim().slice(0, 120), showIf = String(b.showIf || '').trim().slice(0, 300), title = String(b.title || '').trim().slice(0, 120);
  if (showIf) { const er = FB.expr.check(showIf); if (er) throw new HttpError(400, 'Condition: ' + er); }
  if (await first(c.db, 'SELECT 1 FROM links WHERE a_type = ? AND a_id = ? AND a_sub IS ? AND b_type = ? AND b_id = ? AND b_sub IS ?', a.type, a.id, a.sub, t.type, t.id, t.sub)) throw new HttpError(409, 'These two are already linked');
  if ((await first(c.db, 'SELECT count(*) AS n FROM links WHERE a_type = ? AND a_id = ?', a.type, a.id)).n >= 200) throw new HttpError(400, 'Too many links on one item');
  const id = await run(c.db, 'INSERT INTO links(a_type, a_id, a_sub, b_type, b_id, b_sub, note, show_if, title, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)', a.type, a.id, a.sub, t.type, t.id, t.sub, note || null, showIf || null, title || null, c.user.id, now());
  await logAudit(c, 'linked', a.type, a.id, m.get(refKey(a)).label, '→ ' + (title || m.get(refKey(t)).label) + (note ? ' (' + note + ')' : ''));
  return { id };
});
route('DELETE', '/api/links/:id', async (c, { id }) => {
  const l = await first(c.db, 'SELECT * FROM links WHERE id = ?', Number(id));
  if (!l) throw new HttpError(404, 'Link not found');
  const a = cleanRef({ type: l.a_type, id: l.a_id, sub: l.a_sub }), t = cleanRef({ type: l.b_type, id: l.b_id, sub: l.b_sub });
  if (!(await canEditLink(c, a, t))) throw new HttpError(403, 'Only an administrator or the owner of the document can remove this link');
  await run(c.db, 'DELETE FROM links WHERE id = ?', l.id);
  return { ok: true };
});
/** Pick something to link: documents and photos, objects of any class, processes (with their steps). */
route('GET', '/api/link-search', async (c) => {
  const type = c.url.searchParams.get('type') || '', qq = (c.url.searchParams.get('q') || '').trim(), pat = likePattern(qq), D = await c.dir(), results = [];
  if (!type || type === 'document') {
    const rows = await all(c.db, `SELECT d.id, d.name, d.kind, f.id AS file_id, f.mime FROM documents d LEFT JOIN document_versions v ON v.document_id = d.id AND v.version = d.version LEFT JOIN files f ON f.id = v.file_id
      WHERE d.status = 'active' ${qq ? "AND (d.name LIKE ?1 ESCAPE '\\' OR d.description LIKE ?1 ESCAPE '\\' )" : ''} ORDER BY d.name LIMIT 12`, ...(qq ? [pat] : []));
    for (const d of rows) results.push({ type: 'document', id: d.id, label: d.name, kind: DOC_KIND_LABEL[d.kind] || 'Document', image: d.mime && /^image\//.test(d.mime) ? d.file_id : null });
  }
  if (!type || type === 'object') {
    for (const form of (await c.forms()).filter(f => f.is_class && f.status !== 'archived' && canViewForm(c.user, D, f))) {
      const rows = await all(c.db, `SELECT id, data FROM submissions WHERE form_id = ?1 ${qq ? "AND data LIKE ?2 ESCAPE '\\'" : ''} ORDER BY id DESC LIMIT 8`, form.id, ...(qq ? [pat] : []));
      for (const r of rows) results.push({ type: 'object', id: r.id, label: recordLabel(form, r.id, parse(r.data, {})), kind: form.name });
    }
  }
  if (!type || type === 'flow') {
    for (const f of await all(c.db, `SELECT id, name, graph FROM flows WHERE status = 'active' ${qq ? "AND name LIKE ?1 ESCAPE '\\'" : ''} ORDER BY name LIMIT 12`, ...(qq ? [pat] : []))) {
      results.push({ type: 'flow', id: f.id, label: f.name, kind: 'Process', steps: parse(f.graph, { nodes: [] }).nodes.filter(n => !['start', 'end'].includes(n.type)).map(n => ({ id: n.id, name: n.name })) });
    }
  }
  return { results: results.slice(0, 40) };
});

// ---------------------------------------------------------------- "describe with AI": an AI answer (pasted by the user) becomes draft forms and processes
// No AI service is called from here. The app writes the prompt, the user takes it to whatever AI they use and pastes the answer back;
// it is parsed and checked like any other input (src/bundle.js) and everything is created as a draft.
async function aiContext(c) {
  const D = await c.dir();
  return { areas: await all(c.db, 'SELECT id, name FROM areas ORDER BY name'), tags: [...D.tags.values()], personFields: await personFields(c), forms: await c.forms(),
    people: [...D.persons.values()].filter(p => p.active).map(p => ({ id: p.id, name: p.name })), flows: await all(c.db, 'SELECT name FROM flows') };
}
route('GET', '/api/admin/ai/context', async (c) => {
  const x = await aiContext(c);
  return { areas: x.areas.map(a => a.name), tags: x.tags.map(t => t.category + ': ' + t.value), personFields: x.personFields.map(f => ({ label: f.label, type: f.type, options: f.options || [] })),
    forms: x.forms.filter(f => f.status !== 'archived').map(f => ({ name: f.name, isClass: !!f.is_class, fields: f.fields.filter(fd => fd.type !== 'heading').map(fd => ({ key: fd.key, label: fd.label, type: fd.type })) })),
    functions: FB.expr.functions, fieldTypes: FIELD_TYPES };
}, { admin: true });
async function checkBundle(c, text) {
  let obj;
  try { obj = extractJSON(text); } catch (e) { return { errors: [e.message], warnings: [], plan: null }; }
  return planBundle(obj, await aiContext(c));
}
/** What a plan would create, in words a person can read. */
function summarize(plan, D, warnings) {
  return { ok: true, errors: [], warnings, summary: {
    area: plan.area ? { name: plan.area.name, isNew: !plan.area.id } : null, tags: plan.tags, usedForms: plan.usedForms,
    forms: plan.forms.map(f => ({ name: f.name, fields: f.fields.length, isClass: f.is_class })),
    flows: plan.flows.map(fl => ({ name: fl.name, description: fl.description, steps: fl.graph.nodes.filter(n => n.type !== 'start').map(n => ({ name: n.name, type: n.type === 'action' ? 'calc' : n.type, who: n.assignee ? (n.assignee.type === 'tags' ? n.assignee._tags.join(' + ') + ((n.assignee.sameAs || []).length ? ' (same ' + n.assignee.sameAs.join(', ') + ' as initiator)' : '') : D.describe(n.assignee)) : '', form: n._form || '' })) })) } };
}
route('POST', '/api/admin/ai/preview', async (c) => {
  const D = await c.dir();
  const { errors, warnings, plan } = await checkBundle(c, (await c.body()).text);
  return plan ? summarize(plan, D, warnings) : { ok: false, errors, warnings };
}, { admin: true });

/** Create what a checked plan describes, all as drafts: area, tags, forms (shells first so they can link to each other), processes. */
async function applyPlan(c, plan, what) {
  const D = await c.dir();
  let areaId = null;
  if (plan.area) areaId = plan.area.id || await run(c.db, 'INSERT INTO areas(name, description, color, created_at) VALUES (?,?,?,?)', plan.area.name, '', '#3d5a80', now());
  const tagIds = new Map([...D.tags.values()].map(t => [(t.category + ': ' + t.value).toLowerCase(), t.id]));
  for (const t of plan.tags) tagIds.set((t.category + ': ' + t.value).toLowerCase(), await run(c.db, 'INSERT INTO tags(category, value) VALUES (?,?)', t.category, t.value));
  const formIds = new Map((await c.forms()).filter(f => f.status !== 'archived').map(f => [f.name.toLowerCase(), f.id]));
  const made = [];
  for (const f of plan.forms) {
    let slug = f.slug, n = 2;
    while (await first(c.db, 'SELECT 1 FROM forms WHERE slug = ?', slug)) slug = f.slug + '_' + n++;
    const fid = await run(c.db, 'INSERT INTO forms(name, slug, description, fields, access, area_id, status, owner_id, is_class, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)', f.name, slug, f.description, '[]', f.is_class ? '{}' : '{"direct":false}', areaId, 'draft', c.user.id, f.is_class ? 1 : 0, now());
    formIds.set(f.name.toLowerCase(), fid); made.push({ id: fid, name: f.name, slug });
  }
  const res = resolve(plan, formIds, tagIds);
  for (let i = 0; i < res.forms.length; i++) {
    await c.db.batch([c.db.prepare('UPDATE forms SET fields = ? WHERE id = ?').bind(JSON.stringify(res.forms[i].fields), made[i].id), ...formViewSQL({ id: made[i].id, slug: made[i].slug, fields: res.forms[i].fields }).map(s => c.db.prepare(s))]);
  }
  c._forms = null;
  const flows = [];
  for (const fl of res.flows) {
    const graph = JSON.stringify(fl.graph);
    const fid = await run(c.db, 'INSERT INTO flows(name, description, graph, doc, version, area_id, status, owner_id, review_months, updated_at) VALUES (?,?,?,?,1,?,?,?,12,?)', fl.name, fl.description, graph, JSON.stringify(fl.doc), areaId, 'draft', c.user.id, now());
    await snapshotFlow(c, { id: fid, name: fl.name, graph, doc: JSON.stringify(fl.doc), version: 1 });
    flows.push({ id: fid, name: fl.name });
  }
  c.note('Created from ' + what, [flows.map(f => 'process ' + f.name), made.map(f => 'form ' + f.name)].flat().join(', '));
  return { flows, forms: made.map(f => ({ id: f.id, name: f.name })) };
}
route('POST', '/api/admin/ai/apply', async (c) => {
  const { errors, plan } = await checkBundle(c, (await c.body()).text);
  if (!plan) throw new HttpError(422, errors[0] || 'The answer cannot be used', { errors });
  return applyPlan(c, plan, 'an AI answer');
}, { admin: true });

// ---------------------------------------------------------------- templates: ready-made processes, added as drafts
const templateOf = (id) => { const t = TEMPLATES.find(x => x.id === id); if (!t) throw new HttpError(404, 'Template not found'); return t; };
/** The language this person works in: their own, else the company's, else Dutch. */
const langOf = async (c) => (c.user && c.user.lang) || (await c.settings()).lang || 'nl';
/** A template as a bundle, in the person's language (Dutch templates are stored in Dutch, so the company can edit them in its own words). */
const templateBundle = (t, area, lang) => {
  const b = JSON.parse(JSON.stringify(t.bundle)), a = String(area || t.area || '').trim() || undefined;
  return lang === 'nl' ? { ...localize(b), area: a && trText(a) } : { ...b, area: a };
};
route('GET', '/api/admin/templates', async (c) => {
  const ctx = await aiContext(c);
  const have = new Set(ctx.flows.map(f => f.name.toLowerCase()));
  return { packs: PACKS, areas: ctx.areas.map(a => a.name), templates: TEMPLATES.map(t => ({ id: t.id, pack: t.pack, name: t.name, summary: t.summary, area: t.area, forms: t.bundle.forms.map(f => f.name), steps: t.bundle.processes[0].steps.length, added: have.has(t.bundle.processes[0].name.toLowerCase()) })) };
}, { admin: true });
route('POST', '/api/admin/templates/:id/preview', async (c, { id }) => {
  const t = templateOf(id), D = await c.dir();
  const { errors, warnings, plan } = planBundle(templateBundle(t, (await c.body()).area, await langOf(c)), await aiContext(c));
  return plan ? summarize(plan, D, warnings) : { ok: false, errors, warnings };
}, { admin: true });
route('POST', '/api/admin/templates/:id/apply', async (c, { id }) => {
  const t = templateOf(id);
  const { errors, plan } = planBundle(templateBundle(t, (await c.body()).area, await langOf(c)), await aiContext(c));
  if (!plan) throw new HttpError(422, errors[0] || 'This template cannot be added', { errors });
  return applyPlan(c, plan, 'template ' + t.name);
}, { admin: true });


// ---------------------------------------------------------------- keeping the process moving: absence cover, escalation, reassigning
/** Tasks past their due date are flagged once and also handed to the process owner (who can complete or reassign them). Run hourly. */
async function overdueCheck(db) {
  const due = await all(db, `SELECT t.id, t.name, t.instance_id, i.title, f.owner_id, p.name AS owner_name FROM tasks t JOIN instances i ON i.id = t.instance_id JOIN flows f ON f.id = i.flow_id
    LEFT JOIN persons p ON p.id = f.owner_id WHERE t.status = 'open' AND t.due_at IS NOT NULL AND t.due_at < ? AND t.reminded_at IS NULL LIMIT 40`, now());
  if (!due.length) return [];
  const tx = new Tx(db);
  for (const t of due) {
    tx.add('UPDATE tasks SET reminded_at = ?, escalated_at = ? WHERE id = ?', now(), t.owner_id ? now() : null, t.id);
    tx.add('INSERT INTO events(instance_id, message, created_at) VALUES (?,?,?)', t.instance_id, `Task “${t.name}” is overdue` + (t.owner_name ? ` – also handed to ${t.owner_name}, the process owner` : ''), now());
  }
  await tx.commit();
  return due;
}
route('POST', '/api/admin/overdue-check', async (c) => ({ escalated: (await overdueCheck(c.db)).length }), { admin: true });

/** "I am away until …, my deputy covers my tasks." Returns the two values to store, checked. */
async function cleanAway(c, selfId, b) {
  const until = b.away_until ? String(b.away_until).slice(0, 10) : null;
  if (until && !/^\d{4}-\d{2}-\d{2}$/.test(until)) throw new HttpError(400, 'Use a date for “away until”.');
  if (until && until < now().slice(0, 10)) throw new HttpError(400, '“Away until” cannot be in the past.');
  const dep = until && b.deputy_id ? Number(b.deputy_id) : null;
  if (until && !dep) throw new HttpError(400, 'Choose a deputy who covers your tasks while you are away.');
  if (dep) { const p = await first(c.db, 'SELECT id FROM persons WHERE id = ? AND active = 1', dep); if (!p || dep === selfId) throw new HttpError(400, 'Choose another active person as deputy.'); }
  return { until, dep };
}
route('PUT', '/api/me/away', async (c) => {
  const { until, dep } = await cleanAway(c, c.user.id, await c.body());
  await run(c.db, 'UPDATE persons SET away_until = ?, deputy_id = ? WHERE id = ?', until, dep, c.user.id);
  await logAudit(c, until ? 'away' : 'back', 'person', c.user.id, c.user.name, until ? 'until ' + until + ', deputy id ' + dep : '');
  return { ok: true };
});
route('POST', '/api/tasks/:id/reassign', async (c, { id }) => {
  const b = await c.body();
  const t = await first(c.db, 'SELECT t.id, t.name, t.status, t.assignee, t.instance_id, f.owner_id FROM tasks t JOIN instances i ON i.id = t.instance_id JOIN flows f ON f.id = i.flow_id WHERE t.id = ?', Number(id));
  if (!t) throw new HttpError(404, 'Task not found');
  if (t.status !== 'open') throw new HttpError(409, 'This task is no longer open');
  if (!c.user.is_admin && t.owner_id !== c.user.id) throw new HttpError(403, 'Only the process owner or an administrator can reassign a task');
  const D = await c.dir(), p = D.persons.get(Number(b.personId));
  if (!p || !p.active) throw new HttpError(400, 'Choose an active person.');
  await c.db.batch([
    c.db.prepare('UPDATE tasks SET assignee = ? WHERE id = ?').bind(JSON.stringify({ type: 'person', personId: p.id }), t.id),
    c.db.prepare('INSERT INTO events(instance_id, person_id, message, created_at) VALUES (?,?,?,?)').bind(t.instance_id, c.user.id, `Task “${t.name}” reassigned from ${D.describe(parse(t.assignee, {}))} to ${p.name} by ${c.user.name}`, now()),
  ]);
  return { ok: true };
});

// ---------------------------------------------------------------- process insight: how a process performs (only Ordovia knows the process)
route('GET', '/api/flows/:id/insight', async (c, { id }) => {
  const f = await first(c.db, 'SELECT id, name, owner_id FROM flows WHERE id = ?', Number(id));
  if (!f) throw new HttpError(404, 'Process not found');
  if (!c.user.is_admin && f.owner_id !== c.user.id) throw new HttpError(403, 'Only the process owner or an administrator can see how a process performs');
  const ms = (t) => Date.parse(String(t).replace(' ', 'T') + 'Z');
  const hrs = (a, b) => (ms(b) - ms(a)) / 3600000;
  const r1 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10) / 10);
  const inst = await all(c.db, 'SELECT id, status, vars, created_at, finished_at FROM instances WHERE flow_id = ? ORDER BY id DESC LIMIT 5000', f.id);
  const done = inst.filter(i => i.status === 'done' && i.finished_at);
  const cyc = done.map(i => hrs(i.created_at, i.finished_at)).filter(Number.isFinite).sort((a, b) => a - b);
  const at = (p) => (cyc.length ? cyc[Math.min(cyc.length - 1, Math.floor(p * cyc.length))] : null);
  const outcomes = new Map();
  for (const i of done) { const o = parse(i.vars, {}).outcome || '(no outcome)'; outcomes.set(o, (outcomes.get(o) || 0) + 1); }
  const monthKey = (d) => d.toISOString().slice(0, 7), months = [];
  for (let k = 5; k >= 0; k--) { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - k); months.push({ month: monthKey(d), cases: 0 }); }
  for (const i of inst) { const m = months.find(x => x.month === String(i.created_at).slice(0, 7)); if (m) m.cases++; }
  const tasks = await all(c.db, 'SELECT t.node_id, t.name, t.status, t.created_at, t.completed_at, t.due_at, t.instance_id FROM tasks t JOIN instances i ON i.id = t.instance_id WHERE i.flow_id = ? LIMIT 20000', f.id);
  // a step that appears more than once in a case was done again: the information came back for correction
  const perCase = new Map();
  for (const t of tasks) { const k = t.instance_id + ':' + t.node_id; perCase.set(k, (perCase.get(k) || 0) + 1); }
  const again = new Map(), casesAgain = new Set();
  for (const [k, n] of perCase) if (n > 1) { const [iid, nid] = k.split(':'); again.set(nid, (again.get(nid) || 0) + n - 1); casesAgain.add(iid); }
  const nowIso = now(), steps = new Map();
  for (const t of tasks) {
    const s = steps.get(t.node_id) || { node_id: t.node_id, name: t.name, done: 0, open: 0, waits: [], late: 0, openLate: 0 };
    if (t.status === 'done' && t.completed_at) { s.done++; s.waits.push(hrs(t.created_at, t.completed_at)); if (t.due_at && t.completed_at > t.due_at) s.late++; }
    else if (t.status === 'open') { s.open++; if (t.due_at && t.due_at < nowIso) s.openLate++; }
    steps.set(t.node_id, s);
  }
  const stepList = [...steps.values()].map(s => ({ node_id: s.node_id, name: s.name, done: s.done, open: s.open, avgHours: r1(s.waits.length ? s.waits.reduce((a, b) => a + b, 0) / s.waits.length : null), maxHours: r1(s.waits.length ? Math.max(...s.waits) : null), again: again.get(s.node_id) || 0, late: s.late + s.openLate, lateRate: s.done + s.open ? Math.round(100 * (s.late + s.openLate) / (s.done + s.open)) : 0 }))
    .sort((a, b) => (b.avgHours || 0) - (a.avgHours || 0));
  const totalTasks = stepList.reduce((a, s) => a + s.done + s.open, 0), lateTasks = stepList.reduce((a, s) => a + s.late, 0);
  return { name: f.name, runs: { total: inst.length, running: inst.filter(i => i.status === 'running').length, done: done.length, stuck: inst.filter(i => i.status === 'stuck').length },
    cycle: { avgHours: r1(cyc.length ? cyc.reduce((a, b) => a + b, 0) / cyc.length : null), medianHours: r1(at(0.5)), p90Hours: r1(at(0.9)), fastestHours: r1(cyc[0]), slowestHours: r1(cyc[cyc.length - 1]) },
    outcomes: [...outcomes.entries()].map(([name, n]) => ({ name, n, pct: Math.round(100 * n / Math.max(1, done.length)) })).sort((a, b) => b.n - a.n),
    months, steps: stepList, casesAgain: casesAgain.size, lateRate: totalTasks ? Math.round(100 * lateTasks / totalTasks) : 0, based: done.length };
});

// ---------------------------------------------------------------- transparency: what Ordovia has recorded about you (and nobody else's data)
route('GET', '/api/me/data', async (c) => {
  const D = await c.dir(), me = c.user.id, lim = 500;
  const p = await first(c.db, 'SELECT id, name, email, is_admin, active, created_at, attrs, deputy_id, away_until FROM persons WHERE id = ?', me);
  const forms = await c.formsMap();
  const [done, open, started, records, files, docs, procs, events, audit, tokens, sessions] = await Promise.all([
    all(c.db, 'SELECT t.id, t.name, t.completed_at, i.id AS case_id, i.title AS case_title FROM tasks t JOIN instances i ON i.id = t.instance_id WHERE t.completed_by = ? ORDER BY t.id DESC LIMIT ?', me, lim),
    all(c.db, "SELECT t.id, t.name, t.assignee, t.instance_id FROM tasks t WHERE t.status = 'open' LIMIT 2000"),
    all(c.db, 'SELECT id, title, status, created_at FROM instances WHERE started_by = ? ORDER BY id DESC LIMIT ?', me, lim),
    all(c.db, 'SELECT id, form_id, instance_id, created_at, data FROM submissions WHERE person_id = ? ORDER BY id DESC LIMIT ?', me, lim),
    all(c.db, 'SELECT id, name, size, created_at FROM files WHERE uploaded_by = ? ORDER BY id DESC LIMIT ?', me, lim),
    all(c.db, 'SELECT id, name, kind, status FROM documents WHERE owner_id = ?', me),
    all(c.db, 'SELECT id, name, status FROM flows WHERE owner_id = ?', me),
    all(c.db, 'SELECT e.message, e.created_at, e.instance_id FROM events e WHERE e.person_id = ? ORDER BY e.id DESC LIMIT ?', me, lim),
    all(c.db, 'SELECT at, action, entity, name, detail FROM audit WHERE person_id = ? ORDER BY id DESC LIMIT ?', me, lim),
    all(c.db, 'SELECT name, created_at, last_used_at, revoked_at FROM api_tokens WHERE person_id = ?', me),
    first(c.db, 'SELECT count(*) AS n FROM sessions WHERE person_id = ? AND expires_at > ?', me, now()),
  ]);
  const mine = open.filter(t => D.matches(me, parse(t.assignee, {}), { id: t.instance_id, started_by: null, vars: '{}' })).length;
  return {
    about: 'Everything Ordovia has recorded that is linked to you. It is used for the timeline and the record of each case (who did what, when), for your tasks, and for access control. Ordovia does not track anything outside processes, does not score or rank people, and does not record what you read.',
    person: { name: p.name, email: p.email, administrator: !!p.is_admin, active: !!p.active, since: p.created_at, tags: D.tagsOf(me).map(t => t.category + ': ' + t.value), attributes: parse(p.attrs, {}), deputy: p.deputy_id ? (D.persons.get(p.deputy_id) || {}).name || null : null, away_until: p.away_until || null },
    sign_ins: { active: sessions ? sessions.n : 0 },
    tasks: { completed: done, waiting_for_you: mine },
    cases_started: started,
    information_entered: records.map(r => ({ id: r.id, form: (forms.get(r.form_id) || {}).name || '(form removed)', case_id: r.instance_id, entered: r.created_at, data: parse(r.data, {}) })),
    files_uploaded: files, documents_you_own: docs, processes_you_own: procs,
    case_timeline_entries: events,
    changes_made_by_you_as_builder: audit,
    api_tokens_acting_as_you: tokens,
  };
});
