// One company's database and API. Runs inside a Durable Object, so every request for this company is handled
// one at a time against its own SQLite database: a change and its audit event always commit together.
import { DurableObject } from 'cloudflare:workers';
import { Sql, HttpError, json, now, parse, hashPassword, verifyPassword, randomToken, tokenHash, readCookie, COOKIE_SESSION, validEmail } from './util';
import { MIGRATIONS } from './schema';
import { eventHash, GENESIS, verifyChain, type AuditEvent } from '../shared/audit';
import { runRef, finalize, formProblems, processProblems, enter, proceed, type CaseState, type Lookup } from '../shared/logic';
import { KEY_RE, isLayout, isFile, type Assignee, type Field, type FormBody, type ProcessBody, type Step, type Person } from '../shared/model';
import type { MsIdentity } from './msauth';
import { seedDemo } from './seed';
import { cleanFolder, cleanTags } from '../shared/classify';
import { expr } from '../shared/expr';
import * as core from './core';

const SESSION_DAYS = 14;
const CHUNK = 1024 * 1024, MAX_FILE = 15 * 1024 * 1024;
export const TABLE = { form: 'forms', process: 'processes' } as const;
type Row = Record<string, unknown>;
interface Me { id: number; name: string; email: string; department: string | null; roles: string[]; admin: boolean; builder?: boolean }
interface Ctx { req: Request; url: URL; me: Me | null; body: () => Promise<Row> }
type Handler = (c: Ctx, p: Record<string, string>) => unknown | Promise<unknown>;

export class TenantDO extends DurableObject {
  sql: Sql;
  private routes: { method: string; re: RegExp; keys: string[]; fn: Handler; admin: boolean; build: boolean; open: boolean }[] = [];

  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env as never);
    this.sql = new Sql(ctx.storage);
    this.migrate();
    this.upgrade();
    this.registerRoutes();
  }

  private migrate() {
    this.sql.exec('CREATE TABLE IF NOT EXISTS _migrations (n INTEGER PRIMARY KEY)');
    const done = new Set(this.sql.all<{ n: number }>('SELECT n FROM _migrations').map(r => r.n));
    MIGRATIONS.forEach((m, i) => { if (!done.has(i)) this.sql.tx(() => { this.sql.exec(m); this.sql.run('INSERT INTO _migrations(n) VALUES (?)', i); }); });
  }

  /** Bring data made before the core existed into it (once per company; a new company does this after its demo data). */
  private upgrade() {
    if (this.setting('core.1') || !this.sql.value('SELECT count(*) FROM people')) return;
    // an old company must never be locked out by this: if it fails it is logged and tried again next time
    try { core.upgradeCore(this.sql, { links: true }); this.setSetting('core.1', '1'); } catch (e) { console.error('core upgrade failed', e); }
  }

  // ================================================================ audit trail
  audit(actor: Me | null, kind: string, subject: string, data: unknown = {}) {
    const last = this.sql.one<{ id: number; hash: string }>('SELECT id, hash FROM events ORDER BY id DESC LIMIT 1');
    const e = { id: (last?.id ?? 0) + 1, at: now(), actor: actor?.id ?? null, actor_name: actor?.name ?? null, kind, subject, data, prev: last?.hash ?? GENESIS };
    this.sql.run('INSERT INTO events(id, at, actor, actor_name, kind, subject, data, prev, hash) VALUES (?,?,?,?,?,?,?,?,?)',
      e.id, e.at, e.actor, e.actor_name, e.kind, e.subject, JSON.stringify(data), e.prev, eventHash(e));
  }
  private events(where = '1=1', ...b: unknown[]): AuditEvent[] {
    return this.sql.all<Row>(`SELECT * FROM events WHERE ${where} ORDER BY id`, ...b).map(r => ({ ...(r as unknown as AuditEvent), data: parse(r.data, {}) }));
  }

  // ================================================================ sign-in (called by the Worker over RPC)
  setting(key: string): string | null { return this.sql.value<string>('SELECT value FROM settings WHERE key = ?', key); }
  private setSetting(key: string, value: string | null) {
    if (value == null) this.sql.run('DELETE FROM settings WHERE key = ?', key);
    else this.sql.run('INSERT INTO settings(key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, value);
  }
  private newSession(personId: number): string {
    const token = randomToken();
    const exp = new Date(Date.now() + SESSION_DAYS * 86400_000).toISOString().slice(0, 19).replace('T', ' ');
    this.sql.run('DELETE FROM sessions WHERE expires_at < ?', now());
    this.sql.run('INSERT INTO sessions(token_hash, person_id, expires_at) VALUES (?,?,?)', tokenHash(token), personId, exp);
    return token;
  }

  async init(o: { company: string; name: string; email: string; password: string; demo: boolean; lang: string; try?: boolean }): Promise<{ token: string }> {
    if (this.sql.value('SELECT count(*) FROM people')) throw new Error('already initialised');
    const pw = await hashPassword(o.password);
    const demoPw = o.demo ? await hashPassword('demo1234') : '';
    return this.sql.tx(() => {
      this.setSetting('company', o.company);
      if (o.try) this.setSetting('demo', '1');
      this.setSetting('lang', o.lang === 'en' ? 'en' : 'nl');
      const id = this.sql.insert('INSERT INTO people(name, email, pw_hash, admin, roles, created_at) VALUES (?,?,?,?,?,?)', o.name, o.email.toLowerCase(), pw, 1, '["Kwaliteit"]', now());
      const me = this.meOf(id)!;
      this.audit(me, 'company.created', 'company', { company: o.company });
      if (o.demo) seedDemo(this, me, demoPw, o.lang === 'en' ? 'en' : 'nl');
      core.upgradeCore(this.sql, { links: true }); this.setSetting('core.1', '1');
      return { token: this.newSession(id) };
    });
  }

  async login(email: string, password: string): Promise<{ token: string } | null> {
    const p = this.sql.one<{ id: number; pw_hash: string }>('SELECT id, pw_hash FROM people WHERE email = ? AND active = 1', email.trim());
    const ok = await verifyPassword(password, p?.pw_hash);
    if (!p || !ok) return null;
    return this.sql.tx(() => { this.audit(this.meOf(p.id), 'auth.login', `person:${p.id}`, { method: 'password' }); return { token: this.newSession(p.id) }; });
  }

  /** Microsoft sign-in. `mode: 'link'` links the account (and, for an admin, the whole organisation) to the signed-in person. */
  msSignIn(id: MsIdentity, o: { mode: 'login' | 'link'; sessionToken?: string | null }): { token?: string; linkedOrg?: boolean; error?: string } {
    return this.sql.tx(() => {
      if (o.mode === 'link') {
        const me = o.sessionToken ? this.sessionUser(o.sessionToken) : null;
        if (!me) return { error: 'signin' };
        this.sql.run('UPDATE people SET ms_tid = ?, ms_oid = ? WHERE id = ?', id.tid, id.oid, me.id);
        let linkedOrg = false;
        if (me.admin) { this.setSetting('ms_tid', id.tid); linkedOrg = true; }
        this.audit(me, 'auth.ms_linked', `person:${me.id}`, { tid: id.tid, organisation: linkedOrg });
        return { token: o.sessionToken!, linkedOrg };
      }
      let p = this.sql.one<{ id: number }>('SELECT id FROM people WHERE ms_tid = ? AND ms_oid = ? AND active = 1', id.tid, id.oid);
      const orgTid = this.setting('ms_tid');
      if (!p && orgTid === id.tid && id.email) {
        // Inside the organisation the admin linked, the organisation's own e-mail addresses can be trusted.
        p = this.sql.one<{ id: number }>('SELECT id FROM people WHERE email = ? AND active = 1 AND ms_oid IS NULL', id.email);
        if (p) this.sql.run('UPDATE people SET ms_tid = ?, ms_oid = ? WHERE id = ?', id.tid, id.oid, p.id);
        else if (this.setting('ms_autojoin') === '1') {
          const pid = this.sql.insert('INSERT INTO people(name, email, ms_tid, ms_oid, roles, created_at) VALUES (?,?,?,?,?,?)', id.name, id.email || `${id.oid}@microsoft`, id.tid, id.oid, '[]', now());
          this.audit(null, 'person.joined', `person:${pid}`, { name: id.name, via: 'microsoft' });
          p = { id: pid };
        }
      }
      if (!p) return { error: 'unknown' };
      this.audit(this.meOf(p.id), 'auth.login', `person:${p.id}`, { method: 'microsoft' });
      return { token: this.newSession(p.id) };
    });
  }

  async logout(token: string) { this.sql.run('DELETE FROM sessions WHERE token_hash = ?', tokenHash(token)); }

  private sessionUser(token: string): Me | null {
    const r = this.sql.one<{ person_id: number }>('SELECT s.person_id FROM sessions s JOIN people p ON p.id = s.person_id WHERE s.token_hash = ? AND s.expires_at > ? AND p.active = 1', tokenHash(token), now());
    return r ? this.meOf(r.person_id) : null;
  }
  meOf(id: number): Me | null {
    const p = this.sql.one<Row>('SELECT id, name, email, department, roles, admin FROM people WHERE id = ?', id);
    return p ? { id: p.id as number, name: p.name as string, email: p.email as string, department: (p.department as string) ?? null, roles: parse(p.roles, []), admin: !!p.admin, builder: core.isBuilder(this.sql, p.id as number) } : null;
  }

  /** Throw-away demo companies only: delete everything this company stored. */
  async wipe(): Promise<boolean> {
    if (this.setting('demo') !== '1') return false;
    await this.ctx.storage.deleteAll();
    return true;
  }

  /** Cron: flag overdue tasks once, in the audit trail. */
  tick(): number {
    const due = this.sql.all<{ id: number; case_id: number; name: string }>("SELECT id, case_id, name FROM tasks WHERE status = 'open' AND due_at IS NOT NULL AND due_at < ? AND overdue_logged = 0 LIMIT 100", now());
    this.sql.tx(() => { for (const t of due) { this.sql.run('UPDATE tasks SET overdue_logged = 1 WHERE id = ?', t.id); this.audit(null, 'task.overdue', `case:${t.case_id}`, { task: t.id, name: t.name }); } });
    return due.length;
  }

  // ================================================================ HTTP
  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    try {
      const token = readCookie(req, COOKIE_SESSION);
      const me = token ? this.sessionUser(token) : null;
      let cached: Row | undefined;
      const c: Ctx = { req, url, me, body: async () => (cached ??= (await req.json().catch(() => { throw new HttpError(400, 'Invalid JSON'); })) as Row) };
      for (const r of this.routes) {
        if (r.method !== req.method) continue;
        const m = r.re.exec(url.pathname);
        if (!m) continue;
        if (!r.open && !me) throw new HttpError(401, 'signin');
        if (r.admin && !me?.admin) throw new HttpError(403, 'admin');
        if (r.build && !me?.admin && !me?.builder) throw new HttpError(403, 'admin');
        const p: Record<string, string> = {}; r.keys.forEach((k, i) => (p[k] = decodeURIComponent(m[i + 1])));
        const out = await r.fn(c, p);
        return out instanceof Response ? out : json(out ?? { ok: true });
      }
      throw new HttpError(404, 'not_found');
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message, ...(e.extra || {}) }, e.status);
      console.error(e);
      return json({ error: 'server', detail: String((e as Error).message || e) }, 500);
    }
  }
  private route(method: string, path: string, fn: Handler, o: { admin?: boolean; build?: boolean; open?: boolean } = {}) {
    const keys: string[] = [];
    const re = new RegExp('^/api' + path.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
    this.routes.push({ method, re, keys, fn, admin: !!o.admin, build: !!o.build, open: !!o.open });
  }

  // ================================================================ domain helpers
  people(): Person[] {
    return this.sql.all<Row>('SELECT id, name, email, department, roles, admin, active FROM people ORDER BY name')
      .map(p => ({ id: p.id as number, name: p.name as string, email: p.email as string, department: (p.department as string) ?? null, roles: parse(p.roles, []), admin: !!p.admin, active: !!p.active }));
  }
  managerOf(dept: string | null): number | null { return dept ? this.sql.value<number>("SELECT manager FROM units WHERE kind = 'department' AND lower(name) = lower(?) AND manager IS NOT NULL ORDER BY id", dept) : null; }
  matches(me: Me, a: Assignee, cs: { starter: number; data: Row }): boolean {
    switch (a.kind) {
      case 'starter': return cs.starter === me.id;
      case 'person': return a.personId === me.id;
      case 'role': return me.roles.some(r => r.toLowerCase() === a.role.toLowerCase());
      case 'field': return Number(cs.data[a.field]) === me.id;
      case 'manager': { const s = this.meOf(cs.starter); return this.managerOf(s?.department ?? null) === me.id; }
    }
  }
  assigneeLabel(a: Assignee | undefined, lang = 'nl'): string {
    const nl = lang === 'nl';
    if (!a) return '–';
    switch (a.kind) {
      case 'starter': return nl ? 'Aanvrager' : 'Requester';
      case 'manager': return nl ? 'Leidinggevende van de aanvrager' : "Requester's manager";
      case 'role': return (nl ? 'Rol: ' : 'Role: ') + a.role;
      case 'person': return this.meOf(a.personId)?.name || '?';
      case 'field': return (nl ? 'Persoon uit veld ' : 'Person in field ') + a.field;
    }
  }
  published<T>(def: 'form' | 'process', id: number, version?: number): (T & { version: number }) | null {
    const v = version ?? this.sql.value<number>(`SELECT version FROM ${TABLE[def]} WHERE id = ?`, id);
    if (!v) return null;
    const r = this.sql.one<{ body: string }>('SELECT body FROM versions WHERE def = ? AND def_id = ? AND version = ?', def, id, v);
    return r ? { ...parse<T>(r.body, {} as T), version: v } : null;
  }
  /** A scanned code identifies one thing: the same code may exist only once in a register. */
  private scanTaken(f: FormBody, formId: number, data: Row, exceptId: number): Record<string, string> {
    const errs: Record<string, string> = {};
    for (const fd of f.fields) if (fd.type === 'scan' && data[fd.key] != null && data[fd.key] !== '' && this.sql.value('SELECT id FROM records WHERE form_id = ? AND id != ? AND json_extract(data, ?) = ?', formId, exceptId, '$.' + fd.key, data[fd.key])) errs[fd.key] = 'taken';
    return errs;
  }
  /** Register access by role. 'default' (no role named) falls back to the usual rule of that action. */
  mayUse(me: Me, formId: number, action: core.Action, usual = true): boolean {
    const a = core.parseAccess(this.sql.value<string>('SELECT access FROM forms WHERE id = ?', formId));
    const r = core.rightFor(a, action, me);
    return r === 'default' ? usual : r === 'yes';
  }
  /** Folder text of every class follows its unit (after a rename or a move). */
  private refreshFolders() {
    for (const t of ['forms', 'processes']) for (const r of this.sql.all<Row>(`SELECT id, unit FROM ${t} WHERE unit IS NOT NULL`)) this.sql.run(`UPDATE ${t} SET folder = ? WHERE id = ?`, core.unitPath(this.sql, r.unit as number), r.id);
  }
  private defRow(def: 'form' | 'process', r: Row) {
    const draft = parse<Row>(r.draft, {});
    const pub = r.version ? this.sql.value<string>('SELECT body FROM versions WHERE def = ? AND def_id = ? AND version = ?', def, r.id, r.version) : null;
    const { draft: _d, ...meta } = r;
    return { ...meta, tags: parse<string[]>(r.tags, []), ...(def === 'form' ? { access: core.parseAccess(r.access) } : {}), unit_path: core.unitPath(this.sql, r.unit as number | null), ...draft, dirty: !pub || JSON.stringify(parse(pub, {})) !== JSON.stringify(draft) };
  }
  lookupFor(form: FormBody): (f: Field, id: number) => Lookup | null {
    return (f, id) => {
      if (f.type === 'person') {
        const p = this.sql.one<Row>('SELECT id, name, email, department, roles FROM people WHERE id = ? AND active = 1', id);
        if (!p || (f.role && !parse<string[]>(p.roles, []).some(r => r.toLowerCase() === f.role!.toLowerCase()))) return null;
        return { label: p.name as string, data: { name: p.name, email: p.email, department: p.department } };
      }
      if (isFile(f)) {
        const x = this.sql.one<Row>('SELECT id, name, mime, size FROM files WHERE id = ?', id);
        return x ? { label: x.name as string, data: { id: x.id, name: x.name, mime: x.mime, size: x.size } } : null;
      }
      const r = this.sql.one<Row>('SELECT id, data FROM records WHERE id = ? AND form_id = ?', id, f.recordForm);
      if (!r) return null;
      const data = parse<Row>(r.data, {});
      return { label: recordLabel(this.published<FormBody>('form', f.recordForm!)?.fields || [], data, r.id as number), data };
    };
  }
  private canSeeCase(me: Me, cs: Row): boolean {
    if (me.admin || cs.starter === me.id) return true;
    const tasks = this.sql.all<Row>('SELECT assignee, status, done_by FROM tasks WHERE case_id = ?', cs.id);
    const data = parse<Row>(cs.data, {});
    return tasks.some(t => t.done_by === me.id || (t.status === 'open' && this.matches(me, parse(t.assignee, { kind: 'starter' }), { starter: cs.starter as number, data })));
  }
  openTasksFor(me: Me) {
    const rows = this.sql.all<Row>(`SELECT t.id, t.name, t.type, t.assignee, t.due_at, t.created_at, t.case_id, c.title, c.starter, c.data, c.seq, p.code AS process_code, p.unit AS unit, p.name AS process
      FROM tasks t JOIN cases c ON c.id = t.case_id JOIN processes p ON p.id = c.process_id WHERE t.status = 'open' ORDER BY coalesce(t.due_at, '9999'), t.id`);
    return rows.filter(t => this.matches(me, parse(t.assignee, { kind: 'starter' }), { starter: t.starter as number, data: parse(t.data, {}) }))
      .map(t => ({ id: t.id, name: t.name, type: t.type, case_id: t.case_id, title: t.title, process: t.process, unit: t.unit ?? null, ref: runRef(t.process_code as string, t.seq as number), due_at: t.due_at, created_at: t.created_at, overdue: !!(t.due_at && (t.due_at as string) < now()) }));
  }

  /** Engine adapter: writes tasks and audit events for one case. */
  private io(me: Me | null, caseId: number) {
    return {
      now,
      createTask: (s: Step, dueAt: string | null) => {
        const id = this.sql.insert('INSERT INTO tasks(case_id, step_id, name, type, assignee, due_at, created_at) VALUES (?,?,?,?,?,?,?)', caseId, s.id, s.name, s.type, JSON.stringify(s.assignee || { kind: 'starter' }), dueAt, now());
        this.audit(me, 'task.created', `case:${caseId}`, { task: id, step: s.id, name: s.name, assignee: s.assignee, due_at: dueAt });
      },
      log: (kind: string, data: Row) => this.audit(me, kind, `case:${caseId}`, data),
      registerAction: (s: Step, data: Row) => this.registerAction(me, caseId, s, data),
    };
  }

  /** A process step that finds, creates or changes an item of a class. Same checks as when a person does it by hand. */
  private registerAction(me: Me | null, caseId: number, s: Step, data: Row): { values: Row; error?: string } {
    const r = s.register;
    const fail = (error: string) => ({ values: {}, error });
    if (!r?.form) return fail('no_class');
    const meta = this.sql.one<Row>("SELECT id, name FROM forms WHERE id = ? AND kind = 'register' AND status = 'active'", r.form);
    const form = meta ? this.published<FormBody>('form', r.form) : null;
    if (!meta || !form) return fail('class_not_published');
    const as = r.as || '';
    const out = (id: number | null, values: Row | null): Row => {
      const o: Row = {};
      if (as) { o[as] = id; for (const f of form.fields) if (!isLayout(f)) o[as + '.' + f.key] = values ? values[f.key] ?? null : null; }
      return o;
    };
    const mapped = (): Row => { const o: Row = {}; for (const m of r.map || []) o[m.field] = expr.safe(m.value, data, null); return o; };
    const first = (errs: Record<string, string>) => { const [k, v] = Object.entries(errs)[0]; return `${k}: ${v}`; };
    if (r.mode === 'find') {
      const v = expr.safe(r.value || '', data, null);
      if (v == null || v === '' || !r.match) return { values: out(null, null) };
      const hit = r.match === '@id' ? this.sql.one<Row>('SELECT id, data FROM records WHERE form_id = ? AND id = ?', r.form, Number(v)) : this.sql.one<Row>(`SELECT id, data FROM records WHERE form_id = ? AND ${typeof v === 'string' ? 'lower(json_extract(data, ?)) = lower(?)' : 'json_extract(data, ?) = ?'} ORDER BY id LIMIT 1`, r.form, '$.' + r.match, v as string | number);
      return { values: hit ? out(hit.id as number, parse<Row>(hit.data, {})) : out(null, null) };
    }
    if (r.mode === 'create') {
      const res = finalize(form, mapped(), data, this.lookupFor(form));
      if (!res.ok) return fail(first(res.errors));
      const dup = this.scanTaken(form, r.form, res.data, 0);
      if (Object.keys(dup).length) return fail(first(dup));
      const id = this.sql.insert('INSERT INTO records(form_id, version, data, case_id, created_by, created_at) VALUES (?,?,?,?,?,?)', r.form, form.version, JSON.stringify(res.data), caseId, me?.id ?? null, now());
      core.syncLinks(this.sql, id, form.fields, res.data);
      this.audit(me, 'record.created', `record:${id}`, { register: meta.name, data: res.data, case: caseId, step: s.id });
      return { values: out(id, res.data) };
    }
    // update
    const id = Number(expr.safe(r.target || '', data, null));
    const rec = Number.isInteger(id) && id > 0 ? this.sql.one<Row>('SELECT * FROM records WHERE id = ? AND form_id = ?', id, r.form) : null;
    if (!rec) return fail('item_not_found');
    const before = parse<Row>(rec.data, {});
    const res = finalize(form, { ...before, ...mapped() }, data, this.lookupFor(form));
    if (!res.ok) return fail(first(res.errors));
    const dup = this.scanTaken(form, r.form, res.data, id);
    if (Object.keys(dup).length) return fail(first(dup));
    const changed = Object.fromEntries(Object.keys(res.data).filter(k => JSON.stringify(before[k]) !== JSON.stringify(res.data[k])).map(k => [k, { from: before[k] ?? null, to: res.data[k] }]));
    this.sql.run('UPDATE records SET data = ?, version = ?, updated_at = ? WHERE id = ?', JSON.stringify(res.data), form.version, now(), id);
    core.syncLinks(this.sql, id, form.fields, res.data);
    this.audit(me, 'record.changed', `record:${id}`, { changes: changed, case: caseId, step: s.id });
    return { values: out(id, res.data) };
  }
  private saveCase(id: number, st: CaseState, p: ProcessBody & { version: number }, title?: string) {
    this.sql.run('UPDATE cases SET data = ?, status = ?, outcome = ?, current = ?, closed_at = ?, title = coalesce(?, title) WHERE id = ?',
      JSON.stringify(st.data), st.status, st.outcome, st.current, st.status === 'open' ? null : now(), title ?? null, id);
  }

  /** Start a case (also used by the demo seeder). */
  startCase(me: Me, processId: number, input: Row): { caseId: number } {
    const pr = this.sql.one<Row>('SELECT id, name, status FROM processes WHERE id = ?', processId);
    if (!pr || pr.status !== 'active') throw new HttpError(404, 'not_found');
    const p = this.published<ProcessBody>('process', processId)!;
    if (p.starters.length && !me.admin && !me.roles.some(r => p.starters.map(s => s.toLowerCase()).includes(r.toLowerCase()))) throw new HttpError(403, 'not_allowed');
    let data: Row = {};
    if (p.startForm) {
      const f = this.published<FormBody>('form', p.startForm)!;
      const res = finalize(f, input, {}, this.lookupFor(f));
      if (!res.ok) throw new HttpError(422, 'invalid', { errors: res.errors });
      data = res.data;
    }
    const starter = this.meOf(me.id)!;
    data.starter = { id: me.id, name: me.name, department: starter.department };
    const title = `${pr.name} – ${me.name}`;
    const caseId = this.sql.insert('INSERT INTO cases(process_id, version, title, data, starter, created_at, seq) VALUES (?,?,?,?,?,?,(SELECT coalesce(max(seq), 0) + 1 FROM cases WHERE process_id = ?))', processId, p.version, title, JSON.stringify(data), me.id, now(), processId);
    if (p.startForm) this.sql.run('INSERT INTO records(form_id, version, data, case_id, created_by, created_at) VALUES (?,?,?,?,?,?)', p.startForm, this.sql.value('SELECT version FROM forms WHERE id = ?', p.startForm), JSON.stringify(data), caseId, me.id, now());
    this.audit(me, 'case.started', `case:${caseId}`, { process: pr.name, version: p.version, data });
    const st: CaseState = { data, status: 'open', outcome: null, current: null };
    enter(p, p.steps[0], st, this.io(me, caseId));
    this.saveCase(caseId, st, p);
    return { caseId };
  }

  completeTask(me: Me, taskId: number, b: Row): { caseId: number } {
    const t = this.sql.one<Row>('SELECT * FROM tasks WHERE id = ?', taskId);
    if (!t) throw new HttpError(404, 'not_found');
    if (t.status !== 'open') throw new HttpError(409, 'task_done');
    const cs = this.sql.one<Row>('SELECT * FROM cases WHERE id = ?', t.case_id)!;
    const data = parse<Row>(cs.data, {});
    if (!this.matches(me, parse(t.assignee, { kind: 'starter' }), { starter: cs.starter as number, data })) throw new HttpError(403, 'not_yours');
    const p = this.published<ProcessBody>('process', cs.process_id as number, cs.version as number)!;
    const step = p.steps.find(s => s.id === t.step_id)!;
    let result: Row = {};
    if (step.type === 'approval') {
      const decision = b.decision === 'approve' || b.decision === 'reject' ? b.decision : null;
      if (!decision) throw new HttpError(422, 'invalid', { errors: { decision: 'required' } });
      if (decision === 'reject' && !String(b.comment || '').trim()) throw new HttpError(422, 'invalid', { errors: { comment: 'required' } });
      result = { decision, comment: String(b.comment || '').slice(0, 4000) || null };
    } else if (step.formId) {
      const f = this.published<FormBody>('form', step.formId)!;
      const res = finalize(f, (b.data || {}) as Row, data, this.lookupFor(f));
      if (!res.ok) throw new HttpError(422, 'invalid', { errors: res.errors });
      result = res.data;
      this.sql.run('INSERT INTO records(form_id, version, data, case_id, created_by, created_at) VALUES (?,?,?,?,?,?)', step.formId, f.version, JSON.stringify(result), cs.id, me.id, now());
    }
    Object.assign(data, result);
    this.sql.run("UPDATE tasks SET status = 'done', done_by = ?, done_at = ?, data = ? WHERE id = ?", me.id, now(), JSON.stringify(result), taskId);
    this.audit(me, 'task.completed', `case:${cs.id}`, { task: taskId, step: step.id, name: step.name, result });
    const st: CaseState = { data, status: 'open', outcome: null, current: step.id };
    proceed(p, step, st, this.io(me, cs.id as number));
    this.saveCase(cs.id as number, st, p);
    return { caseId: cs.id as number };
  }

  // ================================================================ routes
  private registerRoutes() {
    const R = this.route.bind(this);
    const need = (cond: unknown, status = 404, msg = 'not_found') => { if (!cond) throw new HttpError(status, msg); };
    const lang = () => this.setting('lang') || 'nl';

    // ---------- files (uploads from forms: attachments, photos, signatures). Raw body in, raw body out.
    R('POST', '/files', async (c) => {
      const name = (c.url.searchParams.get('name') || 'bestand').replace(/[\/\r\n"]/g, '_').slice(0, 160) || 'bestand';
      const mime = (c.url.searchParams.get('mime') || 'application/octet-stream').toLowerCase().replace(/[^a-z0-9.+\-/]/g, '').slice(0, 100) || 'application/octet-stream';
      const buf = await c.req.arrayBuffer();
      if (!buf.byteLength) throw new HttpError(422, 'empty_file');
      if (buf.byteLength > MAX_FILE) throw new HttpError(413, 'file_too_big');
      const id = this.sql.tx(() => {
        const fid = this.sql.insert('INSERT INTO files(name, mime, size, created_by, created_at) VALUES (?,?,?,?,?)', name, mime, buf.byteLength, c.me!.id, now());
        for (let o = 0, seq = 0; o < buf.byteLength; o += CHUNK, seq++) this.sql.run('INSERT INTO file_chunks(file, seq, data) VALUES (?,?,?)', fid, seq, buf.slice(o, o + CHUNK));
        this.audit(c.me, 'file.uploaded', `file:${fid}`, { name, mime, size: buf.byteLength });
        return fid;
      });
      return { id, name, mime, size: buf.byteLength };
    });
    R('GET', '/files/:id', (c, p) => {
      const f = this.sql.one<Row>('SELECT id, name, mime, size FROM files WHERE id = ?', Number(p.id));
      need(f);
      const parts = this.sql.all<{ data: ArrayBuffer }>('SELECT data FROM file_chunks WHERE file = ? ORDER BY seq', f!.id);
      const bytes = new Uint8Array(f!.size as number); let o = 0;
      for (const x of parts) { bytes.set(new Uint8Array(x.data), o); o += x.data.byteLength; }
      // only images (not svg) and pdf may open in the page; everything else downloads, so an upload can never run as a page
      const mime = String(f!.mime), inline = /^image\/(png|jpeg|gif|webp)$/.test(mime) || mime === 'application/pdf';
      return new Response(bytes, { headers: {
        'content-type': inline ? mime : 'application/octet-stream', 'content-length': String(bytes.byteLength), 'x-content-type-options': 'nosniff',
        'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox", 'cache-control': 'private, max-age=3600',
        'content-disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(String(f!.name))}`,
      } });
    });

    // ---------- session
    R('GET', '/me', (c) => ({
      user: c.me, company: this.setting('company') || 'Ordovia', lang: lang(),
      microsoft: { linkedOrg: !!this.setting('ms_tid'), autojoin: this.setting('ms_autojoin') === '1', me: c.me ? !!this.sql.value('SELECT ms_oid FROM people WHERE id = ?', c.me.id) : false },
      openTasks: c.me ? this.openTasksFor(c.me).length : 0,
    }), { open: true });

    // ---------- everyone
    R('GET', '/home', (c) => {
      const me = c.me!;
      const startable = this.sql.all<Row>("SELECT id, name, description, department, folder, unit, tags FROM processes WHERE status = 'active' ORDER BY name").map(p => ({ ...p, tags: parse<string[]>(p.tags, []) as string[] })).filter(p => {
        const body = this.published<ProcessBody>('process', (p as Row).id as number);
        return body && (!body.starters.length || me.admin || me.roles.some(r => body.starters.map(s => s.toLowerCase()).includes(r.toLowerCase())));
      });
      const mine = this.sql.all('SELECT c.id, c.title, c.status, c.outcome, c.created_at, p.name AS process FROM cases c JOIN processes p ON p.id = c.process_id WHERE c.starter = ? ORDER BY c.id DESC LIMIT 8', me.id);
      return { tasks: this.openTasksFor(me), startable, mine };
    });

    R('GET', '/directory', () => ({
      people: this.people().filter(p => p.active).map(p => ({ id: p.id, name: p.name, department: p.department, roles: p.roles })),
      departments: this.sql.all("SELECT name, manager FROM units u WHERE kind = 'department' AND NOT EXISTS (SELECT 1 FROM unit_links l WHERE l.child = u.id) ORDER BY name"),
      roles: [...new Set(this.people().flatMap(p => p.roles))].sort(),
    }));

    R('GET', '/forms/:id', (_c, p) => {
      const f = this.published<FormBody>('form', Number(p.id));
      need(f);
      const meta = this.sql.one<Row>('SELECT id, name, description FROM forms WHERE id = ?', Number(p.id));
      return { ...meta, ...f };
    });
    R('GET', '/forms/:id/options', (_c, p) => {
      const f = this.published<FormBody>('form', Number(p.id));
      need(f);
      const out: Record<string, { id: number; name: string; data: Row }[]> = {};
      for (const fd of f!.fields) {
        if (fd.type === 'person') out[fd.key] = this.people().filter(x => x.active && (!fd.role || x.roles.some(r => r.toLowerCase() === fd.role!.toLowerCase()))).map(x => ({ id: x.id, name: x.name, data: { name: x.name, department: x.department } }));
        if (fd.type === 'record' && fd.recordForm) {
          const rf = this.published<FormBody>('form', fd.recordForm)?.fields || [];
          out[fd.key] = this.sql.all<Row>('SELECT id, data FROM records WHERE form_id = ? ORDER BY id DESC LIMIT 1000', fd.recordForm).map(r => { const d = parse<Row>(r.data, {}); return { id: r.id as number, name: recordLabel(rf, d, r.id as number), data: d }; });
        }
      }
      return out;
    });

    R('GET', '/processes/:id/start', (c, p) => {
      const pr = this.sql.one<Row>("SELECT id, name, description FROM processes WHERE id = ? AND status = 'active'", Number(p.id));
      need(pr);
      const body = this.published<ProcessBody>('process', Number(p.id))!;
      const form = body.startForm ? { id: body.startForm, ...this.published<FormBody>('form', body.startForm) } : null;
      return { ...pr, purpose: body.purpose, form, firstStep: body.steps[0]?.name };
    });
    R('POST', '/processes/:id/start', async (c, p) => {
      const b = await c.body();
      const { caseId } = this.sql.tx(() => this.startCase(c.me!, Number(p.id), (b.data || {}) as Row));
      const next = this.openTasksFor(c.me!).find(t => t.case_id === caseId);
      return { caseId, taskId: next?.id ?? null };
    });

    R('GET', '/tasks/:id', (c, p) => {
      const t = this.sql.one<Row>('SELECT t.*, pe.name AS done_by_name FROM tasks t LEFT JOIN people pe ON pe.id = t.done_by WHERE t.id = ?', Number(p.id));
      need(t);
      const cs = this.sql.one<Row>('SELECT * FROM cases WHERE id = ?', t!.case_id)!;
      if (!this.canSeeCase(c.me!, cs)) throw new HttpError(403, 'not_yours');
      const proc = this.published<ProcessBody>('process', cs.process_id as number, cs.version as number)!;
      const step = proc.steps.find(s => s.id === t!.step_id);
      const data = parse<Row>(cs.data, {});
      const form = step?.formId ? { id: step.formId, ...this.published<FormBody>('form', step.formId) } : null;
      return {
        task: { ...t, assignee: this.assigneeLabel(parse(t!.assignee, { kind: 'starter' }), lang()), data: parse(t!.data, null) },
        case: { id: cs.id, title: cs.title, status: cs.status, data },
        step: step ? { name: step.name, type: step.type, instructions: step.instructions || '' } : null,
        form,
        canComplete: t!.status === 'open' && this.matches(c.me!, parse(t!.assignee, { kind: 'starter' }), { starter: cs.starter as number, data }),
        fields: this.caseFields(proc),
        history: this.caseHistory(cs.id as number),
      };
    });
    R('POST', '/tasks/:id/complete', async (c, p) => {
      const b = await c.body();
      const { caseId } = this.sql.tx(() => this.completeTask(c.me!, Number(p.id), b));
      const next = this.openTasksFor(c.me!).find(t => t.case_id === caseId);
      return { caseId, taskId: next?.id ?? null };
    });

    R('GET', '/cases', (c) => {
      const scope = c.url.searchParams.get('scope') || 'mine';
      const status = c.url.searchParams.get('status');
      const rows = this.sql.all<Row>(`SELECT c.id, c.title, c.status, c.outcome, c.created_at, c.closed_at, c.starter, c.data, c.version, c.process_id, c.seq, p.code AS process_code, p.name AS process, p.folder AS folder, p.tags AS tags, pe.name AS starter_name
        FROM cases c JOIN processes p ON p.id = c.process_id JOIN people pe ON pe.id = c.starter ${status ? 'WHERE c.status = ?' : ''} ORDER BY c.id DESC LIMIT 500`, ...(status ? [status] : []));
      const me = c.me!;
      const visible = scope === 'all' && me.admin ? rows : rows.filter(r => this.canSeeCase(me, r));
      const names = new Map<string, Map<string, string>>(), stepName = (r: Row) => {
        if (!r.current) return null; const k = `${r.process_id}/${r.version}`;
        if (!names.has(k)) names.set(k, new Map((this.published<ProcessBody>('process', r.process_id as number, r.version as number)?.steps || []).map(s => [s.id, s.name])));
        return names.get(k)!.get(r.current as string) ?? null;
      };
      return visible.map(({ data: _d, ...r }) => ({ ...r, ref: runRef(r.process_code as string, r.seq as number), current_name: r.status === 'open' ? stepName(r) : null, tags: parse<string[]>(r.tags, []) }));
    });
    R('GET', '/cases/:id', (c, p) => {
      const cs = this.sql.one<Row>('SELECT c.*, p.name AS process, p.code AS process_code, pe.name AS starter_name FROM cases c JOIN processes p ON p.id = c.process_id JOIN people pe ON pe.id = c.starter WHERE c.id = ?', Number(p.id));
      need(cs);
      if (!this.canSeeCase(c.me!, cs!)) throw new HttpError(403, 'not_yours');
      const proc = this.published<ProcessBody>('process', cs!.process_id as number, cs!.version as number)!;
      const tasks = this.sql.all<Row>('SELECT t.*, pe.name AS done_by_name FROM tasks t LEFT JOIN people pe ON pe.id = t.done_by WHERE case_id = ? ORDER BY id', cs!.id)
        .map(t => ({ ...t, assignee: this.assigneeLabel(parse(t.assignee, { kind: 'starter' }), lang()), data: parse(t.data, null), overdue: t.status === 'open' && !!t.due_at && (t.due_at as string) < now() }));
      return { case: { ...cs, ref: runRef(cs!.process_code as string, cs!.seq as number), data: parse(cs!.data, {}) }, process: { steps: proc.steps.map(s => ({ id: s.id, name: s.name, type: s.type, routes: s.routes, next: s.next, outcome: s.outcome })) }, fields: this.caseFields(proc), tasks, history: this.caseHistory(cs!.id as number) };
    });

    // ---------- one search box for everything; each kind is filtered by what this person may see
    R('GET', '/search', (c) => {
      const me = c.me!, r = core.search(this.sql, c.url.searchParams.get('q') || '', { drafts: !!(me.admin || me.builder) });
      const labelCache = new Map<number, Field[]>(), fieldsOf = (id: number) => { if (!labelCache.has(id)) labelCache.set(id, this.published<FormBody>('form', id)?.fields || []); return labelCache.get(id)!; };
      return {
        processes: r.processes,
        registers: r.registers.filter(x => this.mayUse(me, x.id as number, 'read')),
        runs: r.runs.filter(x => this.canSeeCase(me, x)).slice(0, 20).map(({ data: _d, ...x }) => ({ ...x, ref: runRef(x.process_code as string, x.seq as number) })),
        items: r.items.filter(x => this.mayUse(me, x.form_id as number, 'read')).slice(0, 30).map(x => ({ id: x.id, form_id: x.form_id, register: x.register, label: recordLabel(fieldsOf(x.form_id as number), parse<Row>(x.data, {}), x.id as number) })),
      };
    });

    // ---------- the menu tree: processes and classes (registers) by folder. Admins also see what is not published yet.
    R('GET', '/nav', (c) => {
      const admin = !!c.me!.admin;
      const where = admin ? "status != 'archived'" : "status = 'active'";
      const procs = this.sql.all<Row>(`SELECT id, name, folder, tags, status, (SELECT count(*) FROM cases c WHERE c.process_id = processes.id AND c.status = 'open') AS running FROM processes WHERE ${where} ORDER BY name`);
      const regs = this.sql.all<Row>(`SELECT id, name, folder, tags, status, (SELECT count(*) FROM records r WHERE r.form_id = forms.id) AS count FROM forms WHERE kind = 'register' AND owner_process IS NULL AND ${where} ORDER BY name`);
      return [...procs.map(r => ({ ...r, type: 'process' })), ...regs.filter(r => this.mayUse(c.me!, r.id as number, 'read')).map(r => ({ ...r, type: 'class' }))].map(r => ({ ...r, tags: parse<string[]>((r as Row).tags, []) }));
    });

    // ---------- the company map: three layers. 3 building blocks (the language), 2 design (processes, registers and how they connect), 1 in use (cases, items).
    R('GET', '/map', () => {
      const procRows = this.sql.all<Row>("SELECT id, name, folder, (SELECT count(*) FROM cases c WHERE c.process_id = processes.id AND c.status = 'open') AS running, (SELECT count(*) FROM cases c WHERE c.process_id = processes.id) AS cases FROM processes WHERE status = 'active' ORDER BY name");
      const regRows = this.sql.all<Row>("SELECT id, name, folder, (SELECT count(*) FROM records r WHERE r.form_id = forms.id) AS items FROM forms WHERE kind = 'register' AND owner_process IS NULL AND status = 'active' ORDER BY name");
      const regIds = new Set(regRows.map(r => r.id as number));
      const fieldUse: Record<string, number> = {}, stepUse: Record<string, number> = {}, routeCount = { n: 0 };
      const opts: Record<string, number> = {}, ops: Record<string, number> = {}, assign: Record<string, number> = {};
      const bump = (o: Record<string, number>, k: string) => { o[k] = (o[k] || 0) + 1; };
      const countCond = (c: any, where: string) => { if (!c) return; bump(opts, where); for (const cl of c.clauses || []) { if (cl.clauses) countCond(cl, where); else bump(ops, cl.op); } if (c.formula) bump(ops, 'formula'); if (c.any) bump(ops, 'any'); };
      const countFields = (fields: Field[] | undefined, into: (id: number) => void) => {
        for (const f of fields || []) {
          fieldUse[f.type] = (fieldUse[f.type] || 0) + 1;
          if (f.required) bump(opts, 'required'); if (f.help) bump(opts, 'help'); if (f.min != null || f.max != null) bump(opts, 'limits');
          if (f.half) bump(opts, 'half'); if (f.role) bump(opts, 'personRole'); if (f.type === 'calc') bump(opts, 'formula');
          countCond(f.showWhen, 'showWhen'); countCond(f.rule, 'rule');
          if (f.type === 'record' && f.recordForm && regIds.has(f.recordForm)) into(f.recordForm);
        }
      };
      const registers = regRows.map(r => {
        const body = this.published<FormBody>('form', r.id as number);
        const links = new Set<number>();
        countFields(body?.fields, id => links.add(id));
        return { id: r.id, name: r.name, folder: r.folder, items: r.items, fields: (body?.fields || []).filter(f => !isLayout(f)).length, refers: [...links].filter(id => id !== r.id) };
      });
      const processes = procRows.map(p => {
        const body = this.published<ProcessBody>('process', p.id as number);
        const uses = new Map<number, Set<string>>();
        const use = (id: number, how: string) => { if (!uses.has(id)) uses.set(id, new Set()); uses.get(id)!.add(how); };
        const formIds = [body?.startForm, ...(body?.steps || []).map(s => s.formId)].filter((x): x is number => !!x);
        for (const fid of formIds) countFields(this.published<FormBody>('form', fid)?.fields, id => use(id, 'refer'));
        for (const s of body?.steps || []) {
          stepUse[s.type] = (stepUse[s.type] || 0) + 1;
          routeCount.n += (s.routes || []).length;
          for (const r of s.routes || []) countCond(r.when, 'route');
          if ((s.type === 'task' || s.type === 'approval') && s.assignee) bump(assign, s.assignee.kind);
          if (s.dueDays) bump(opts, 'due'); if (s.instructions) bump(opts, 'instructions'); if (s.set?.length) bump(opts, 'calcStep');
          if (s.type === 'register' && s.register?.map?.length) bump(opts, 'mapValues');
          if (s.type === 'register' && s.register?.form && regIds.has(s.register.form)) use(s.register.form, s.register.mode);
        }
        return { id: p.id, name: p.name, folder: p.folder, running: p.running, cases: p.cases, steps: (body?.steps || []).length,
          uses: [...uses.entries()].map(([register, how]) => ({ register, how: [...how] })) };
      });
      // who we are: departments (with manager and head count) and roles (functions)
      const folks = this.sql.all<Row>('SELECT id, name, department, roles FROM people WHERE active = 1 ORDER BY name').map(p => ({ id: p.id as number, name: p.name as string, department: p.department as string | null, roles: parse<string[]>(p.roles, []) }));
      const who = (id: number | null) => folks.find(p => p.id === id)?.name || null;
      const departments = core.units(this.sql).map(u => ({ id: u.id, kind: u.kind, name: u.name, parents: u.parents, people: u.people.length, manager: who(u.manager), builders: u.builders.map(who).filter(Boolean),
        roles: [...new Set(folks.filter(p => u.people.includes(p.id)).flatMap(p => p.roles))].sort() }));
      const roleNames = [...new Set(folks.flatMap(p => p.roles))].sort();
      const rolesOut = roleNames.map(name => ({ name, people: folks.filter(p => p.roles.includes(name)).length }));
      return {
        blocks: { fields: fieldUse, steps: stepUse, opts, ops, assign, routes: routeCount.n },
        org: { people: folks.length, departments, roles: rolesOut, functions: expr.functions },
        registers, processes,
        use: { open: processes.reduce((a, p) => a + (p.running as number), 0), cases: processes.reduce((a, p) => a + (p.cases as number), 0), items: registers.reduce((a, r) => a + (r.items as number), 0) },
      };
    });

    // ---------- handbook (everyone): what runs is what is documented
    R('GET', '/handbook', () => this.sql.all<Row>("SELECT p.id, p.name, p.description, p.version, p.review_at, p.department, p.folder, p.tags, pe.name AS owner, (SELECT count(*) FROM cases c WHERE c.process_id = p.id) AS instances, (SELECT count(*) FROM cases c WHERE c.process_id = p.id AND c.status = 'open') AS running FROM processes p LEFT JOIN people pe ON pe.id = p.owner WHERE p.status = 'active' ORDER BY p.folder, p.name")
      .map(r => ({ ...r, tags: parse<string[]>(r.tags, []), purpose: this.published<ProcessBody>('process', r.id as number)?.purpose || '' })));
    R('GET', '/handbook/:id', (_c, p) => {
      const r = this.sql.one<Row>("SELECT p.id, p.name, p.description, p.version, p.review_at, p.department, p.folder, p.tags, p.updated_at, pe.name AS owner FROM processes p LEFT JOIN people pe ON pe.id = p.owner WHERE p.id = ? AND p.status = 'active'", Number(p.id));
      need(r);
      const body = this.published<ProcessBody>('process', Number(p.id))!;
      const formName = (id?: number | null) => (id ? this.sql.value<string>('SELECT name FROM forms WHERE id = ?', id) : null);
      const published = this.sql.one<Row>("SELECT v.published_at, v.note, pe.name AS by_name FROM versions v LEFT JOIN people pe ON pe.id = v.published_by WHERE def = 'process' AND def_id = ? AND version = ?", Number(p.id), body.version);
      return { ...r, tags: parse<string[]>(r!.tags, []), ...body, published, startFormName: formName(body.startForm), fields: this.caseFields(body),
        steps: body.steps.map(s => ({ ...s, who: s.type === 'task' || s.type === 'approval' ? this.assigneeLabel(s.assignee, lang()) : null, formName: formName(s.formId), registerName: s.register?.form ? formName(s.register.form) : null })),
        stats: this.sql.one("SELECT count(*) AS cases, sum(status = 'open') AS open, round(avg(julianday(closed_at) - julianday(created_at)), 1) AS days FROM cases WHERE process_id = ?", Number(p.id)) };
    });

    // ---------- registers (records that live on: suppliers, machines …)
    R('GET', '/registers', (c) => this.sql.all<Row>("SELECT f.id, f.name, f.description, f.folder, f.tags, (SELECT count(*) FROM records r WHERE r.form_id = f.id) AS count FROM forms f WHERE f.kind = 'register' AND f.status = 'active' ORDER BY f.folder, f.name").filter(r => this.mayUse(c.me!, r.id as number, 'read')).map(r => ({ ...r, tags: parse<string[]>(r.tags, []) })));
    R('GET', '/registers/:id', (c, p) => {
      if (!this.mayUse(c.me!, Number(p.id), 'read')) throw new HttpError(403, 'not_allowed');
      const meta = this.sql.one<Row>("SELECT id, name, description, folder, tags, version FROM forms WHERE id = ? AND kind = 'register' AND status = 'active'", Number(p.id));
      need(meta);
      meta!.tags = parse<string[]>(meta!.tags, []);
      const f = this.published<FormBody>('form', Number(p.id))!;
      const records = this.sql.all<Row>('SELECT r.id, r.data, r.created_at, r.updated_at, pe.name AS by_name FROM records r LEFT JOIN people pe ON pe.id = r.created_by WHERE form_id = ? ORDER BY r.id DESC', Number(p.id)).map(r => ({ ...r, data: parse(r.data, {}) }));
      return { ...meta, fields: f.fields, records };
    });
    R('POST', '/registers/:id/records', async (c, p) => {
      if (!this.mayUse(c.me!, Number(p.id), 'add')) throw new HttpError(403, 'not_allowed');
      const meta = this.sql.one<Row>("SELECT id, name FROM forms WHERE id = ? AND kind = 'register' AND status = 'active'", Number(p.id));
      need(meta);
      const f = this.published<FormBody>('form', Number(p.id))!;
      const res = finalize(f, ((await c.body()).data || {}) as Row, {}, this.lookupFor(f));
      if (!res.ok) throw new HttpError(422, 'invalid', { errors: res.errors });
      const dup = this.scanTaken(f, Number(p.id), res.data, 0);
      if (Object.keys(dup).length) throw new HttpError(422, 'invalid', { errors: dup });
      return this.sql.tx(() => {
        const id = this.sql.insert('INSERT INTO records(form_id, version, data, created_by, created_at) VALUES (?,?,?,?,?)', f ? Number(p.id) : 0, f.version, JSON.stringify(res.data), c.me!.id, now());
        core.syncLinks(this.sql, id, f.fields, res.data);
        this.audit(c.me, 'record.created', `record:${id}`, { register: meta!.name, data: res.data });
        return { id };
      });
    });
    R('PUT', '/records/:id', async (c, p) => {
      const r = this.sql.one<Row>('SELECT * FROM records WHERE id = ?', Number(p.id));
      need(r);
      if (!this.mayUse(c.me!, r!.form_id as number, 'edit', r!.created_by === c.me!.id)) throw new HttpError(403, 'not_allowed');
      const f = this.published<FormBody>('form', r!.form_id as number)!;
      const before = parse<Row>(r!.data, {});
      const res = finalize(f, ((await c.body()).data || {}) as Row, {}, this.lookupFor(f), before);
      if (!res.ok) throw new HttpError(422, 'invalid', { errors: res.errors });
      const dup = this.scanTaken(f, r!.form_id as number, res.data, r!.id as number);
      if (Object.keys(dup).length) throw new HttpError(422, 'invalid', { errors: dup });
      const changed = Object.fromEntries(Object.keys(res.data).filter(k => JSON.stringify(before[k]) !== JSON.stringify(res.data[k])).map(k => [k, { from: before[k] ?? null, to: res.data[k] }]));
      this.sql.tx(() => {
        this.sql.run('UPDATE records SET data = ?, version = ?, updated_at = ? WHERE id = ?', JSON.stringify(res.data), f.version, now(), r!.id);
        core.syncLinks(this.sql, r!.id as number, f.fields, res.data);
        this.audit(c.me, 'record.changed', `record:${r!.id}`, { changes: changed });
      });
      return { ok: true };
    });
    R('GET', '/records/:id/history', (c, p) => {
      const r = this.sql.one<Row>('SELECT form_id FROM records WHERE id = ?', Number(p.id));
      if (r && !this.mayUse(c.me!, r.form_id as number, 'read')) throw new HttpError(403, 'not_allowed');
      return this.events('subject = ?', `record:${Number(p.id)}`);
    });
    // the relations of one item, from the links table: what it points to, and which items of other registers point to it
    R('GET', '/records/:id/links', (c, p) => {
      const r = this.sql.one<Row>('SELECT id, form_id, data FROM records WHERE id = ?', Number(p.id));
      need(r);
      if (!this.mayUse(c.me!, r!.form_id as number, 'read')) throw new HttpError(403, 'not_allowed');
      const labelOf = (id: number) => {
        const x = this.sql.one<Row>('SELECT id, form_id, data FROM records WHERE id = ?', id);
        if (!x) return null;
        const fb = this.published<FormBody>('form', x.form_id as number);
        return { register: x.form_id, registerName: this.sql.value<string>('SELECT name FROM forms WHERE id = ?', x.form_id) || '', id, label: recordLabel(fb?.fields || [], parse<Row>(x.data, {}), id) };
      };
      const fieldLabel = (formId: number, key: string) => (this.published<FormBody>('form', formId)?.fields || []).find(f => f.key === key)?.label || key;
      const to = core.linksTo(this.sql, Number(p.id)).map(l => { const o = labelOf(l.dst); return o && { ...o, field: fieldLabel(r!.form_id as number, l.field) }; }).filter(Boolean);
      const from = core.linksFrom(this.sql, Number(p.id)).map(l => { const o = labelOf(l.src); return o && { ...o, field: fieldLabel(o.register as number, l.field) }; }).filter(Boolean);
      return { to, from };
    });

    // ================================================================ building (admin)
    for (const def of ['form', 'process'] as const) {
      const table = TABLE[def];
      R('GET', `/admin/${table}`, (_c) => this.sql.all<Row>(`SELECT d.*, pe.name AS owner_name, ${def === 'process' ? '(SELECT count(*) FROM cases c WHERE c.process_id = d.id)' : "(SELECT count(*) FROM records r WHERE r.form_id = d.id AND d.kind = 'register')"} AS instances FROM ${table} d LEFT JOIN people pe ON pe.id = d.owner ORDER BY d.status = 'archived', d.name`).map(r => this.defRow(def, r)), { build: true });
      R('GET', `/admin/${table}/:id`, (_c, p) => {
        const r = this.sql.one<Row>(`SELECT * FROM ${table} WHERE id = ?`, Number(p.id));
        need(r);
        const versions = this.sql.all("SELECT v.version, v.note, v.published_at, pe.name AS by_name FROM versions v LEFT JOIN people pe ON pe.id = v.published_by WHERE def = ? AND def_id = ? ORDER BY version DESC", def, Number(p.id));
        const instances = def === 'process' ? this.sql.value<number>('SELECT count(*) FROM cases WHERE process_id = ?', Number(p.id)) : (r!.kind === 'register' ? this.sql.value<number>('SELECT count(*) FROM records WHERE form_id = ?', Number(p.id)) : null);
        return { ...this.defRow(def, r!), instances, versions, problems: this.problems(def, parse(r!.draft, {})) };
      }, { build: true });
      R('POST', `/admin/${table}`, async (c) => {
        const b = await c.body();
        const name = String(b.name || '').trim().slice(0, 120);
        if (!name) throw new HttpError(422, 'invalid', { errors: { name: 'required' } });
        const owner = def === 'form' && Number(b.owner_process) ? this.sql.one<Row>('SELECT id, unit FROM processes WHERE id = ?', Number(b.owner_process)) : null;
        const unit = owner ? (owner.unit as number | null) : Number(b.unit) || null;
        if (!core.canBuild(this.sql, c.me!, unit)) throw new HttpError(403, 'not_allowed');
        const draft = def === 'form' ? { fields: [] } : { purpose: '', scope: '', startForm: null, starters: [], steps: [{ id: 's1', type: 'task', name: lang() === 'nl' ? 'Eerste stap' : 'First step', assignee: { kind: 'starter' }, next: '', x: 40, y: 110 }] };
        return this.sql.tx(() => {
          const id = this.sql.insert(`INSERT INTO ${table}(name, owner, ${def === 'form' ? 'kind, ' : ''}draft, updated_at) VALUES (?,?,${def === 'form' ? '?,' : ''}?,?)`, name, c.me!.id, ...(def === 'form' ? [b.kind === 'register' ? 'register' : 'step'] : []), JSON.stringify(draft), now());
          if (def === 'form' && Number(b.owner_process) && this.sql.value('SELECT id FROM processes WHERE id = ?', Number(b.owner_process))) {
            // a form made inside a process step: it belongs to that process and is published with it
            this.sql.run('UPDATE forms SET owner_process = ?, kind = ? WHERE id = ?', Number(b.owner_process), 'step', id);
            const src = Number(b.copy_from) ? this.sql.value<string>('SELECT draft FROM forms WHERE id = ?', Number(b.copy_from)) : null;
            if (src) this.sql.run('UPDATE forms SET draft = ? WHERE id = ?', src, id);
          }
          if (unit) this.sql.run(`UPDATE ${table} SET unit = ?, folder = ? WHERE id = ?`, unit, core.unitPath(this.sql, unit), id);
          this.audit(c.me, `${def}.created`, `${def}:${id}`, { name, unit });
          return { id };
        });
      }, { build: true });
      R('PUT', `/admin/${table}/:id`, async (c, p) => {
        const r = this.sql.one<Row>(`SELECT * FROM ${table} WHERE id = ?`, Number(p.id));
        need(r);
        const b = await c.body();
        if (!core.canBuild(this.sql, c.me!, r!.unit as number | null)) throw new HttpError(403, 'not_allowed');
        let unit = (r!.unit as number | null) ?? null;
        if (b.unit !== undefined) unit = Number(b.unit) || null;
        else if (typeof b.folder === 'string' && cleanFolder(b.folder) !== r!.folder) unit = core.ensureUnitPath(this.sql, cleanFolder(b.folder));
        if (unit !== r!.unit && !core.canBuild(this.sql, c.me!, unit)) throw new HttpError(403, 'not_allowed');
        const draft = def === 'form' ? { fields: Array.isArray(b.fields) ? b.fields : [] } : {
          purpose: String(b.purpose || ''), scope: String(b.scope || ''), startForm: b.startForm ? Number(b.startForm) : null,
          starters: Array.isArray(b.starters) ? b.starters.map(String) : [], steps: Array.isArray(b.steps) ? b.steps : [] };
        const folder = unit ? core.unitPath(this.sql, unit) : '', tags = cleanTags(b.tags);
        const review = typeof b.review_at === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.review_at) ? b.review_at : null;
        this.sql.tx(() => {
          if (def === 'form' && b.access) this.sql.run('UPDATE forms SET access = ? WHERE id = ?', JSON.stringify(core.parseAccess(b.access)), r!.id);
          this.sql.run(`UPDATE ${table} SET unit = ?, name = ?, description = ?, owner = ?, department = ?, review_at = ?, folder = ?, tags = ?, ${def === 'process' ? 'code = ?, ' : ''}${def === 'form' ? 'kind = ?, ' : ''}draft = ?, updated_at = ? WHERE id = ?`, unit,
            String(b.name || r!.name).slice(0, 120), String(b.description || ''), b.owner ? Number(b.owner) : null, b.department || null, review, folder, JSON.stringify(tags),
            ...(def === 'process' ? [String(b.code || '').trim().slice(0, 16)] : []), ...(def === 'form' ? [b.kind === 'register' ? 'register' : 'step'] : []), JSON.stringify(draft), now(), r!.id);
        });
        return { ok: true, problems: this.problems(def, draft) };
      }, { build: true });
      R('POST', `/admin/${table}/:id/publish`, async (c, p) => {
        const r = this.sql.one<Row>(`SELECT * FROM ${table} WHERE id = ?`, Number(p.id));
        need(r);
        if (!core.canBuild(this.sql, c.me!, r!.unit as number | null)) throw new HttpError(403, 'not_allowed');
        const draft = parse<Row>(r!.draft, {});
        const problems = this.problems(def, draft);
        if (problems.length) throw new HttpError(422, 'problems', { problems });
        const note = String((await c.body()).note || '').slice(0, 500);
        const version = (r!.version as number) + 1;
        this.sql.tx(() => {
          if (def === 'process') this.publishOwned(c.me!, r!.id as number, draft as unknown as ProcessBody, note);
          this.sql.run('INSERT INTO versions(def, def_id, version, body, note, published_by, published_at) VALUES (?,?,?,?,?,?,?)', def, r!.id, version, JSON.stringify(draft), note || null, c.me!.id, now());
          this.sql.run(`UPDATE ${table} SET version = ?, status = 'active', updated_at = ? WHERE id = ?`, version, now(), r!.id);
          this.audit(c.me, `${def}.published`, `${def}:${r!.id}`, { name: r!.name, version, note });
        });
        return { version };
      }, { build: true });
      R('POST', `/admin/${table}/:id/archive`, (c, p) => {
        const r = this.sql.one<Row>(`SELECT * FROM ${table} WHERE id = ?`, Number(p.id));
        need(r);
        if (!core.canBuild(this.sql, c.me!, r!.unit as number | null)) throw new HttpError(403, 'not_allowed');
        this.sql.tx(() => { this.sql.run(`UPDATE ${table} SET status = 'archived', updated_at = ? WHERE id = ?`, now(), r!.id); this.audit(c.me, `${def}.archived`, `${def}:${r!.id}`, { name: r!.name }); });
        return { ok: true };
      }, { build: true });
    }

    // ---------- the organisation tree: departments, jobs and groups. Builders manage what is inside their own units.
    const coreCall = <T>(fn: () => T): T => { try { return fn(); } catch (e) { if (e instanceof core.CoreError) throw new HttpError(e.code === 'not_found' ? 404 : 422, e.code === 'not_found' ? 'not_found' : 'invalid', { reason: e.code }); throw e; } };
    const allowed = (c: Ctx, unit: number | null) => { if (!core.canBuild(this.sql, c.me!, unit)) throw new HttpError(403, 'not_allowed'); };
    R('GET', '/units', () => core.units(this.sql).map(u => ({ ...u, path: core.unitPath(this.sql, u.id) })));
    R('POST', '/units', async (c) => {
      const b = await c.body(); const parent = Number(b.parent) || null;
      allowed(c, parent);
      return coreCall(() => this.sql.tx(() => { const id = core.createUnit(this.sql, { ...b, parent }); this.audit(c.me, 'unit.created', `unit:${id}`, { name: b.name, kind: b.kind || 'department', parent }); return { id }; }));
    }, { build: true });
    R('PUT', '/units/:id', async (c, p) => {
      const id = Number(p.id), b = await c.body();
      allowed(c, id);
      return coreCall(() => this.sql.tx(() => {
        core.updateUnit(this.sql, id, b);
        if (b.parent !== undefined) { const to = Number(b.parent) || null; allowed(c, to); core.moveUnit(this.sql, id, to); }
        this.refreshFolders();
        this.audit(c.me, 'unit.changed', `unit:${id}`, { name: b.name, kind: b.kind, parent: b.parent });
        return { ok: true };
      }));
    }, { build: true });
    R('DELETE', '/units/:id', (c, p) => {
      allowed(c, Number(p.id));
      return coreCall(() => this.sql.tx(() => { core.deleteUnit(this.sql, Number(p.id)); this.audit(c.me, 'unit.deleted', `unit:${p.id}`, {}); return { ok: true }; }));
    }, { build: true });
    R('PUT', '/units/:id/people', async (c, p) => {
      allowed(c, Number(p.id)); const b = await c.body();
      return coreCall(() => this.sql.tx(() => { core.setUnitPeople(this.sql, Number(p.id), b.people); this.audit(c.me, 'unit.people', `unit:${p.id}`, { people: b.people }); return { ok: true }; }));
    }, { build: true });
    R('PUT', '/units/:id/builders', async (c, p) => {
      allowed(c, Number(p.id)); const b = await c.body();
      return coreCall(() => this.sql.tx(() => { core.setUnitBuilders(this.sql, Number(p.id), b.people); this.audit(c.me, 'unit.builders', `unit:${p.id}`, { people: b.people }); return { ok: true }; }));
    }, { build: true });

    // ---------- organisation
    R('GET', '/admin/people', () => ({ people: this.people().map(p => ({ ...p, microsoft: !!this.sql.value('SELECT ms_oid FROM people WHERE id = ?', p.id) })), departments: this.sql.all("SELECT name, manager FROM units u WHERE kind = 'department' AND NOT EXISTS (SELECT 1 FROM unit_links l WHERE l.child = u.id) ORDER BY name") }), { admin: true });
    R('POST', '/admin/people', async (c) => this.savePerson(c.me!, null, await c.body()), { admin: true });
    R('PUT', '/admin/people/:id', async (c, p) => this.savePerson(c.me!, Number(p.id), await c.body()), { admin: true });
    R('PUT', '/admin/departments', async (c) => {
      const list = ((await c.body()).departments || []) as { name: string; manager: number | null }[];
      this.sql.tx(() => {
        this.sql.run('DELETE FROM departments');
        for (const d of list) if (String(d.name || '').trim()) this.sql.run('INSERT OR REPLACE INTO departments(name, manager) VALUES (?,?)', String(d.name).trim().slice(0, 80), d.manager || null);
        for (const d of list) { const u = String(d.name || '').trim() && core.ensureUnitPath(this.sql, String(d.name).trim()); if (u) this.sql.run('UPDATE units SET manager = ? WHERE id = ?', d.manager || null, u); }
        this.audit(c.me, 'org.departments', 'org', { departments: list });
      });
      return { ok: true };
    }, { admin: true });
    R('GET', '/admin/settings', () => ({ company: this.setting('company'), lang: lang(), ms_tid: this.setting('ms_tid'), ms_autojoin: this.setting('ms_autojoin') === '1' }), { admin: true });
    R('PUT', '/admin/settings', async (c) => {
      const b = await c.body();
      this.sql.tx(() => {
        if (typeof b.company === 'string' && b.company.trim()) this.setSetting('company', b.company.trim().slice(0, 80));
        if (b.lang === 'nl' || b.lang === 'en') this.setSetting('lang', b.lang);
        if (typeof b.ms_autojoin === 'boolean') this.setSetting('ms_autojoin', b.ms_autojoin ? '1' : '0');
        if (b.ms_unlink === true) this.setSetting('ms_tid', null);
        this.audit(c.me, 'settings.changed', 'settings', { company: b.company, lang: b.lang, ms_autojoin: b.ms_autojoin, ms_unlink: b.ms_unlink });
      });
      return { ok: true, company: this.setting('company'), ms_tid: this.setting('ms_tid') };
    }, { admin: true });

    // ---------- assurance: audit trail, review dates, health
    R('GET', '/admin/audit', (c) => {
      const before = Number(c.url.searchParams.get('before')) || 1e15;
      const kind = c.url.searchParams.get('kind');
      const rows = this.sql.all<Row>(`SELECT * FROM events WHERE id < ? ${kind ? 'AND kind LIKE ?' : ''} ORDER BY id DESC LIMIT 200`, before, ...(kind ? [kind + '%'] : []));
      return rows.map(r => ({ ...r, data: parse(r.data, {}) }));
    }, { admin: true });
    R('GET', '/admin/audit/verify', () => {
      const evs = this.events();
      return { ...verifyChain(evs), total: evs.length, last: evs.at(-1)?.hash ?? GENESIS, at: now() };
    }, { admin: true });
    R('GET', '/admin/audit/export', () => {
      const q = (v: unknown) => { const s = v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v); return /[",\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
      const evs = this.events();
      const csv = ['id,at,actor,actor_name,kind,subject,data,prev,hash', ...evs.map(e => [e.id, e.at, e.actor, e.actor_name, e.kind, e.subject, e.data, e.prev, e.hash].map(q).join(','))].join('\n');
      return new Response(csv, { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="audit-trail-${now().slice(0, 10)}.csv"`, 'cache-control': 'no-store' } });
    }, { admin: true });
    R('GET', '/admin/assurance', () => {
      const today = now().slice(0, 10);
      const soon = new Date(Date.now() + 30 * 86400_000).toISOString().slice(0, 10);
      const due = (table: string) => this.sql.all(`SELECT d.id, d.name, d.review_at, pe.name AS owner FROM ${table} d LEFT JOIN people pe ON pe.id = d.owner WHERE d.status = 'active' AND (d.review_at IS NULL OR d.review_at <= ?) ORDER BY d.review_at`, soon);
      return {
        today,
        reviews: { processes: due('processes'), forms: due('forms') },
        noOwner: this.sql.all("SELECT 'process' AS def, id, name FROM processes WHERE status = 'active' AND owner IS NULL UNION ALL SELECT 'form', id, name FROM forms WHERE status = 'active' AND owner IS NULL"),
        overdue: this.sql.all("SELECT t.id, t.name, t.due_at, c.title, c.id AS case_id FROM tasks t JOIN cases c ON c.id = t.case_id WHERE t.status = 'open' AND t.due_at < ? ORDER BY t.due_at", now()),
        stuck: this.sql.all("SELECT id, title FROM cases WHERE status = 'stuck'"),
        counts: this.sql.one("SELECT (SELECT count(*) FROM cases) AS cases, (SELECT count(*) FROM cases WHERE status = 'open') AS open, (SELECT count(*) FROM events) AS events, (SELECT count(*) FROM processes WHERE status = 'active') AS processes"),
      };
    }, { admin: true });
  }

  private problems(def: 'form' | 'process', draft: Row): string[] {
    if (def === 'form') return formProblems(draft as unknown as FormBody);
    // a form that belongs to a process is published together with it: its draft counts
    const forms = this.sql.all<Row>('SELECT id, status, version, kind, owner_process, draft FROM forms').map(f => f.owner_process
      ? { id: f.id as number, status: 'active', fields: parse<FormBody>(f.draft, { fields: [] } as unknown as FormBody).fields || [] }
      : { id: f.id as number, status: f.status as string, fields: this.published<FormBody>('form', f.id as number)?.fields || [], kind: f.kind as string });
    return processProblems(draft as unknown as ProcessBody, forms);
  }
  /** Publish the forms made inside this process (start form and steps) that are new or changed. */
  private publishOwned(me: Me, processId: number, p: ProcessBody, note: string) {
    const ids = [...new Set([p.startForm, ...(p.steps || []).map(s => s.formId)].filter((x): x is number => !!x))];
    for (const id of ids) {
      const f = this.sql.one<Row>('SELECT * FROM forms WHERE id = ? AND owner_process = ?', id, processId);
      if (!f) continue;
      const pub = f.version ? this.sql.value<string>('SELECT body FROM versions WHERE def = ? AND def_id = ? AND version = ?', 'form', id, f.version) : null;
      if (pub && JSON.stringify(parse(pub, {})) === JSON.stringify(parse(f.draft, {}))) continue;
      const bad = formProblems(parse<FormBody>(f.draft, { fields: [] } as unknown as FormBody));
      if (bad.length) throw new HttpError(422, 'problems', { problems: bad.map(x => `${f.name}: ${x}`) });
      const version = (f.version as number) + 1;
      this.sql.run('INSERT INTO versions(def, def_id, version, body, note, published_by, published_at) VALUES (?,?,?,?,?,?,?)', 'form', id, version, f.draft, note || null, me.id, now());
      this.sql.run("UPDATE forms SET version = ?, status = 'active', updated_at = ? WHERE id = ?", version, now(), id);
      this.audit(me, 'form.published', `form:${id}`, { name: f.name, version, note });
    }
  }

  private async savePerson(me: Me, id: number | null, b: Row) {
    const name = String(b.name || '').trim().slice(0, 120), email = String(b.email || '').trim().toLowerCase();
    if (!name || !validEmail(email)) throw new HttpError(422, 'invalid', { errors: { ...(name ? {} : { name: 'required' }), ...(validEmail(email) ? {} : { email: 'email' }) } });
    if (this.sql.value('SELECT id FROM people WHERE email = ? AND id != ?', email, id ?? 0)) throw new HttpError(422, 'invalid', { errors: { email: 'taken' } });
    if (id === me.id && (!b.admin || b.active === false)) throw new HttpError(422, 'invalid', { errors: { admin: 'self' } });
    const pw = typeof b.password === 'string' && b.password ? (b.password.length < 10 ? null : await hashPassword(b.password)) : undefined;
    if (pw === null) throw new HttpError(422, 'invalid', { errors: { password: 'minlen:10' } });
    const roles = (Array.isArray(b.roles) ? b.roles : []).map((r: unknown) => String(r).trim()).filter(Boolean).slice(0, 20);
    const before = id ? this.sql.one<Row>('SELECT email FROM people WHERE id = ?', id) : null;
    const pid = this.sql.tx(() => {
      let pid = id;
      if (pid) this.sql.run(`UPDATE people SET name = ?, email = ?, department = ?, roles = ?, admin = ?, active = ?${pw ? ', pw_hash = ?' : ''} WHERE id = ?`, name, email, b.department || null, JSON.stringify(roles), b.admin ? 1 : 0, b.active === false ? 0 : 1, ...(pw ? [pw] : []), pid);
      else pid = this.sql.insert('INSERT INTO people(name, email, pw_hash, department, roles, admin, created_at) VALUES (?,?,?,?,?,?,?)', name, email, pw ?? null, b.department || null, JSON.stringify(roles), b.admin ? 1 : 0, now());
      if (b.department) { const u = core.ensureUnitPath(this.sql, String(b.department).split('/')[0]); if (u) { this.sql.run("DELETE FROM unit_people WHERE person = ? AND unit IN (SELECT id FROM units WHERE kind = 'department')", pid); this.sql.run('INSERT OR IGNORE INTO unit_people(unit, person) VALUES (?,?)', u, pid); } }
      if (pw || b.active === false) this.sql.run('DELETE FROM sessions WHERE person_id = ? AND person_id != ?', pid, me.id);
      this.audit(me, id ? 'person.changed' : 'person.added', `person:${pid}`, { name, email, department: b.department || null, roles, admin: !!b.admin, active: b.active !== false, password_set: !!pw });
      return pid;
    });
    return { id: pid, email, previousEmail: before?.email ?? null };
  }

  /** Labels of every field a case can hold (request form + step forms), for readable summaries. */
  caseFields(p: ProcessBody): { key: string; label: string; type: string }[] {
    const ids = [p.startForm, ...p.steps.map(s => s.formId)].filter((x): x is number => !!x);
    const out: { key: string; label: string; type: string }[] = [];
    for (const id of [...new Set(ids)]) for (const f of this.published<FormBody>('form', id)?.fields || []) if (!isLayout(f) && !out.some(o => o.key === f.key)) out.push({ key: f.key, label: f.label, type: f.type });
    return out;
  }
  caseHistory(caseId: number) { return this.events('subject = ?', `case:${caseId}`).map(e => ({ id: e.id, at: e.at, actor_name: e.actor_name, kind: e.kind, data: e.data })); }
}

export function recordLabel(fields: Field[], data: Row, id: number): string {
  const f = fields.find(x => ['text', 'choice'].includes(x.type));
  return f && data[f.key] != null && data[f.key] !== '' ? String(data[f.key]) : `#${id}`;
}
export type { Me };
export { KEY_RE };
