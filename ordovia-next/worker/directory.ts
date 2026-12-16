// The directory: which companies exist, and which login (e-mail address or Microsoft account) belongs to which company.
// It holds no business data at all – that lives in each company's own TenantDO.
import { DurableObject } from 'cloudflare:workers';
import { Sql, now, randomToken } from './util';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS tenants (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS logins (email TEXT NOT NULL COLLATE NOCASE, tenant_id TEXT NOT NULL, PRIMARY KEY (email, tenant_id));
CREATE TABLE IF NOT EXISTS ms_orgs (tid TEXT PRIMARY KEY, tenant_id TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS try_log (who TEXT NOT NULL, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS ms_users (tid TEXT NOT NULL, oid TEXT NOT NULL, tenant_id TEXT NOT NULL, PRIMARY KEY (tid, oid));
`;

export class DirectoryDO extends DurableObject {
  private sql: Sql;
  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env as never);
    this.sql = new Sql(ctx.storage);
    this.sql.exec(SCHEMA);
    // additive: tenants.demo marks throw-away "try it" companies (removed after DEMO_DAYS)
    if (!this.sql.all<{ name: string }>('PRAGMA table_info(tenants)').some(c => c.name === 'demo')) this.sql.exec('ALTER TABLE tenants ADD COLUMN demo INTEGER NOT NULL DEFAULT 0');
  }
  createTenant(name: string, demo = false): string {
    const id = randomToken(8); // 16 hex characters
    this.sql.run('INSERT INTO tenants(id, name, created_at, demo) VALUES (?,?,?,?)', id, name.slice(0, 80), now(), demo ? 1 : 0);
    return id;
  }
  /** "Try it" abuse guard: at most 5 per visitor and 300 in total per hour. Records the attempt when allowed. */
  tryAllowed(who: string): boolean {
    const since = new Date(Date.now() - 3600_000).toISOString().slice(0, 19).replace('T', ' ');
    this.sql.run('DELETE FROM try_log WHERE at < ?', since);
    if ((this.sql.value<number>('SELECT count(*) FROM try_log WHERE who = ?', who) ?? 0) >= 5) return false;
    if ((this.sql.value<number>('SELECT count(*) FROM try_log') ?? 0) >= 300) return false;
    this.sql.run('INSERT INTO try_log(who, at) VALUES (?,?)', who, now());
    return true;
  }
  /** Demo companies older than `days` (their data is deleted by the caller, then removeTenant). */
  expiredDemos(days: number): string[] {
    const before = new Date(Date.now() - days * 86400_000).toISOString().slice(0, 19).replace('T', ' ');
    return this.sql.all<{ id: string }>('SELECT id FROM tenants WHERE demo = 1 AND created_at < ? LIMIT 50', before).map(r => r.id);
  }
  removeTenant(id: string) {
    this.sql.run('DELETE FROM logins WHERE tenant_id = ?', id);
    this.sql.run('DELETE FROM ms_users WHERE tenant_id = ?', id);
    this.sql.run('DELETE FROM ms_orgs WHERE tenant_id = ?', id);
    this.sql.run('DELETE FROM tenants WHERE id = ?', id);
  }
  renameTenant(id: string, name: string) { this.sql.run('UPDATE tenants SET name = ? WHERE id = ?', name.slice(0, 80), id); }
  tenantsFor(email: string): { id: string; name: string }[] {
    return this.sql.all('SELECT t.id, t.name FROM logins l JOIN tenants t ON t.id = l.tenant_id WHERE l.email = ? ORDER BY t.name', email.trim());
  }
  addLogin(email: string, tenantId: string) { this.sql.run('INSERT OR IGNORE INTO logins(email, tenant_id) VALUES (?,?)', email.trim().toLowerCase(), tenantId); }
  removeLogin(email: string, tenantId: string) { this.sql.run('DELETE FROM logins WHERE email = ? AND tenant_id = ?', email.trim(), tenantId); }
  /** A Microsoft organisation can belong to one Ordovia company. Returns false when another company already linked it. */
  linkMsOrg(tid: string, tenantId: string): boolean {
    const cur = this.sql.one<{ tenant_id: string }>('SELECT tenant_id FROM ms_orgs WHERE tid = ?', tid);
    if (cur && cur.tenant_id !== tenantId) return false;
    this.sql.run('INSERT OR REPLACE INTO ms_orgs(tid, tenant_id) VALUES (?,?)', tid, tenantId);
    return true;
  }
  unlinkMsOrg(tid: string, tenantId: string) { this.sql.run('DELETE FROM ms_orgs WHERE tid = ? AND tenant_id = ?', tid, tenantId); }
  linkMsUser(tid: string, oid: string, tenantId: string) { this.sql.run('INSERT OR REPLACE INTO ms_users(tid, oid, tenant_id) VALUES (?,?,?)', tid, oid, tenantId); }
  /** The company for a Microsoft account: a personally linked account first, otherwise the company that linked the whole organisation. */
  tenantForMs(tid: string, oid: string): string | null {
    const u = this.sql.one<{ tenant_id: string }>('SELECT tenant_id FROM ms_users WHERE tid = ? AND oid = ?', tid, oid);
    if (u) return u.tenant_id;
    return this.sql.one<{ tenant_id: string }>('SELECT tenant_id FROM ms_orgs WHERE tid = ?', tid)?.tenant_id ?? null;
  }
  allTenants(): string[] { return this.sql.all<{ id: string }>('SELECT id FROM tenants').map(r => r.id); }
}
