// The core data rules: the organisation as one tree, who may build where, who may use a register, and the relations between items.
// Everything here works on a small Db interface, so it can be tested without a Worker (see test/core.test.ts).
import type { Field } from '../shared/model';

type Row = Record<string, unknown>;
export interface Db {
  all<T = Row>(q: string, ...b: unknown[]): T[];
  one<T = Row>(q: string, ...b: unknown[]): T | null;
  value<T = unknown>(q: string, ...b: unknown[]): T | null;
  run(q: string, ...b: unknown[]): number;
  insert(q: string, ...b: unknown[]): number;
  tx<T>(fn: () => T): T;
}

// ---------------------------------------------------------------- the organisation tree
export const UNIT_KINDS = ['department', 'job', 'group'] as const;
export type UnitKind = (typeof UNIT_KINDS)[number];
export interface Unit { id: number; kind: UnitKind; name: string; abbreviation: string; description: string; manager: number | null; active: boolean; parents: number[]; people: number[]; builders: number[] }
export class CoreError extends Error { constructor(public code: string) { super(code); } }

export function units(db: Db): Unit[] {
  const links = db.all<{ parent: number; child: number }>('SELECT parent, child FROM unit_links');
  const people = db.all<{ unit: number; person: number }>('SELECT unit, person FROM unit_people');
  const builders = db.all<{ unit: number; person: number }>('SELECT unit, person FROM unit_builders');
  return db.all<Row>('SELECT * FROM units ORDER BY sort, name COLLATE NOCASE').map(u => ({
    id: u.id as number, kind: u.kind as UnitKind, name: u.name as string, abbreviation: u.abbreviation as string, description: u.description as string,
    manager: (u.manager as number) ?? null, active: !!u.active,
    parents: links.filter(l => l.child === u.id).map(l => l.parent), people: people.filter(p => p.unit === u.id).map(p => p.person), builders: builders.filter(b => b.unit === u.id).map(b => b.person),
  }));
}
const parentsOf = (db: Db, id: number) => db.all<{ parent: number }>('SELECT parent FROM unit_links WHERE child = ?', id).map(r => r.parent);
const childrenOf = (db: Db, id: number) => db.all<{ child: number }>('SELECT child FROM unit_links WHERE parent = ?', id).map(r => r.child);

/** the unit itself and everything above it */
export function ancestors(db: Db, id: number): Set<number> {
  const seen = new Set<number>(), stack = [id];
  while (stack.length) { const x = stack.pop()!; if (seen.has(x)) continue; seen.add(x); stack.push(...parentsOf(db, x)); }
  return seen;
}
/** the unit itself and everything below it */
export function descendants(db: Db, id: number): Set<number> {
  const seen = new Set<number>(), stack = [id];
  while (stack.length) { const x = stack.pop()!; if (seen.has(x)) continue; seen.add(x); stack.push(...childrenOf(db, x)); }
  return seen;
}
const exists = (db: Db, id: number) => !!db.value('SELECT id FROM units WHERE id = ?', id);

export interface UnitInput { kind?: string; name?: string; abbreviation?: string; description?: string; manager?: number | null; active?: boolean; parent?: number | null }
const clean = (b: UnitInput, base?: Unit) => {
  const kind = (b.kind ?? base?.kind ?? 'department') as UnitKind;
  if (!UNIT_KINDS.includes(kind)) throw new CoreError('invalid');
  const name = String(b.name ?? base?.name ?? '').trim().slice(0, 80);
  if (!name) throw new CoreError('invalid');
  return { kind, name, abbreviation: String(b.abbreviation ?? base?.abbreviation ?? '').trim().slice(0, 20), description: String(b.description ?? base?.description ?? '').trim().slice(0, 300),
    manager: b.manager === undefined ? base?.manager ?? null : b.manager ? Number(b.manager) : null, active: b.active === undefined ? base?.active ?? true : !!b.active };
};
export function createUnit(db: Db, b: UnitInput): number {
  const v = clean(b);
  if (b.parent && !exists(db, Number(b.parent))) throw new CoreError('not_found');
  return db.tx(() => {
    const id = db.insert('INSERT INTO units(kind, name, abbreviation, description, manager, active) VALUES (?,?,?,?,?,?)', v.kind, v.name, v.abbreviation, v.description, v.manager, v.active ? 1 : 0);
    if (b.parent) db.run('INSERT INTO unit_links(parent, child) VALUES (?,?)', Number(b.parent), id);
    return id;
  });
}
export function updateUnit(db: Db, id: number, b: UnitInput) {
  const base = units(db).find(u => u.id === id);
  if (!base) throw new CoreError('not_found');
  const v = clean(b, base);
  db.run('UPDATE units SET kind = ?, name = ?, abbreviation = ?, description = ?, manager = ?, active = ? WHERE id = ?', v.kind, v.name, v.abbreviation, v.description, v.manager, v.active ? 1 : 0, id);
}
export function linkUnit(db: Db, parent: number, child: number) {
  if (!exists(db, parent) || !exists(db, child)) throw new CoreError('not_found');
  if (parent === child || descendants(db, child).has(parent)) throw new CoreError('cycle');
  db.run('INSERT OR IGNORE INTO unit_links(parent, child) VALUES (?,?)', parent, child);
}
export function unlinkUnit(db: Db, parent: number, child: number) { db.run('DELETE FROM unit_links WHERE parent = ? AND child = ?', parent, child); }
/** Move a unit under one new parent (or to the top: null), replacing its current parents. */
export function moveUnit(db: Db, id: number, parent: number | null) {
  if (!exists(db, id)) throw new CoreError('not_found');
  if (parent != null && (parent === id || descendants(db, id).has(parent))) throw new CoreError('cycle');
  db.tx(() => { db.run('DELETE FROM unit_links WHERE child = ?', id); if (parent != null) linkUnit(db, parent, id); });
}
export function deleteUnit(db: Db, id: number) {
  if (childrenOf(db, id).length) throw new CoreError('has_children');
  if (db.value('SELECT id FROM forms WHERE unit = ?', id) || db.value('SELECT id FROM processes WHERE unit = ?', id)) throw new CoreError('in_use');
  db.tx(() => {
    db.run('DELETE FROM unit_links WHERE parent = ? OR child = ?', id, id);
    db.run('DELETE FROM unit_people WHERE unit = ?', id);
    db.run('DELETE FROM unit_builders WHERE unit = ?', id);
    db.run('DELETE FROM units WHERE id = ?', id);
  });
}
const ids = (xs: unknown) => [...new Set((Array.isArray(xs) ? xs : []).map(Number).filter(n => Number.isInteger(n) && n > 0))];
export function setUnitPeople(db: Db, unit: number, people: unknown) { if (!exists(db, unit)) throw new CoreError('not_found'); db.tx(() => { db.run('DELETE FROM unit_people WHERE unit = ?', unit); for (const p of ids(people)) db.run('INSERT INTO unit_people(unit, person) VALUES (?,?)', unit, p); }); }
export function setUnitBuilders(db: Db, unit: number, people: unknown) { if (!exists(db, unit)) throw new CoreError('not_found'); db.tx(() => { db.run('DELETE FROM unit_builders WHERE unit = ?', unit); for (const p of ids(people)) db.run('INSERT INTO unit_builders(unit, person) VALUES (?,?)', unit, p); }); }

/** "Inkoop/Leveranciers": the names from the top down, following the first parent. This is the folder text the rest of the app shows. */
export function unitPath(db: Db, id: number | null | undefined): string {
  const names: string[] = [];
  for (let x: number | null = id ?? null, guard = 0; x && guard < 8; guard++) {
    const u = db.one<Row>('SELECT name FROM units WHERE id = ?', x);
    if (!u) break;
    names.unshift(u.name as string);
    x = parentsOf(db, x).sort((a, b) => a - b)[0] ?? null;
  }
  return names.slice(0, 4).join('/');
}
/** Find or make the departments of a path like "Inkoop/Leveranciers"; returns the last one. */
export function ensureUnitPath(db: Db, path: string): number | null {
  const parts = path.split('/').map(s => s.trim()).filter(Boolean).slice(0, 4);
  let parent: number | null = null;
  for (const name of parts) {
    const hit: Row | null = parent == null
      ? db.one<Row>("SELECT u.id FROM units u WHERE u.kind = 'department' AND lower(u.name) = lower(?) AND NOT EXISTS (SELECT 1 FROM unit_links l WHERE l.child = u.id) ORDER BY u.id", name)
      : db.one<Row>("SELECT u.id FROM units u JOIN unit_links l ON l.child = u.id WHERE l.parent = ? AND u.kind = 'department' AND lower(u.name) = lower(?) ORDER BY u.id", parent, name);
    parent = hit ? (hit.id as number) : createUnit(db, { kind: 'department', name, parent });
  }
  return parent;
}

// ---------------------------------------------------------------- who may build where
/** An administrator may build everywhere. A builder may build in their units and everything below them. */
export function canBuild(db: Db, me: { id: number; admin: boolean }, unit: number | null | undefined): boolean {
  if (me.admin) return true;
  if (!unit) return false;
  const up = ancestors(db, unit);
  return db.all<{ unit: number }>('SELECT unit FROM unit_builders WHERE person = ?', me.id).some(r => up.has(r.unit));
}
export const isBuilder = (db: Db, personId: number) => !!db.value('SELECT 1 FROM unit_builders WHERE person = ?', personId);
export function buildableUnits(db: Db, personId: number): Set<number> {
  const out = new Set<number>();
  for (const r of db.all<{ unit: number }>('SELECT unit FROM unit_builders WHERE person = ?', personId)) for (const d of descendants(db, r.unit)) out.add(d);
  return out;
}

// ---------------------------------------------------------------- who may use a register
export interface Access { read?: string[]; add?: string[]; edit?: string[] }
export type Action = 'read' | 'add' | 'edit';
export const parseAccess = (s: unknown): Access => {
  try { const o = typeof s === 'string' ? JSON.parse(s) : s; const pick = (k: Action) => (Array.isArray(o?.[k]) ? [...new Set<string>(o[k].map((x: unknown) => String(x).trim()).filter(Boolean))] : []); return { read: pick('read'), add: pick('add'), edit: pick('edit') }; }
  catch { return { read: [], add: [], edit: [] }; }
};
/** 'yes' / 'no' when the register names roles for this action; 'default' when it names none (then the usual rule applies). */
export function rightFor(access: Access, action: Action, me: { admin: boolean; roles: string[] }): 'yes' | 'no' | 'default' {
  if (me.admin) return 'yes';
  const roles = access[action] || [];
  if (!roles.length) return 'default';
  return roles.some(r => me.roles.some(m => m.toLowerCase() === r.toLowerCase())) ? 'yes' : 'no';
}

// ---------------------------------------------------------------- relations between items
const idsOf = (v: unknown): number[] => (Array.isArray(v) ? v : v == null || v === '' ? [] : [v]).map(Number).filter(n => Number.isInteger(n) && n > 0);
/** Make the links of one item match its data: every value of a field "from register" is one link. */
export function syncLinks(db: Db, recordId: number, fields: Field[], data: Row) {
  db.run('DELETE FROM links WHERE src = ?', recordId);
  for (const f of fields) if (f.type === 'record') for (const dst of new Set(idsOf(data[f.key]))) db.run('INSERT OR IGNORE INTO links(src, field, dst) VALUES (?,?,?)', recordId, f.key, dst);
}
export const linksTo = (db: Db, recordId: number) => db.all<{ field: string; dst: number }>('SELECT field, dst FROM links WHERE src = ? ORDER BY field, dst', recordId);
export const linksFrom = (db: Db, recordId: number) => db.all<{ src: number; field: string }>('SELECT src, field FROM links WHERE dst = ? ORDER BY src DESC LIMIT 200', recordId);

// ---------------------------------------------------------------- bringing existing data into the core (safe to run again)
export function upgradeCore(db: Db, opts: { links?: boolean } = {}) {
  db.tx(() => {
    // departments (old table) become units; people join the unit of their department
    for (const d of db.all<Row>('SELECT name, manager FROM departments')) {
      const hit = db.one<Row>("SELECT id FROM units WHERE kind = 'department' AND lower(name) = lower(?) AND NOT EXISTS (SELECT 1 FROM unit_links l WHERE l.child = units.id)", d.name);
      if (hit) db.run('UPDATE units SET manager = coalesce(manager, ?) WHERE id = ?', d.manager ?? null, hit.id);
      else createUnit(db, { kind: 'department', name: String(d.name), manager: (d.manager as number) ?? null });
    }
    for (const p of db.all<Row>("SELECT id, department FROM people WHERE department IS NOT NULL AND department != ''")) {
      const u = ensureUnitPath(db, String(p.department).split('/')[0]);
      if (u) db.run('INSERT OR IGNORE INTO unit_people(unit, person) VALUES (?,?)', u, p.id);
    }
    // folders become units
    for (const table of ['forms', 'processes']) {
      for (const r of db.all<Row>(`SELECT id, folder FROM ${table} WHERE unit IS NULL AND folder != ''`)) db.run(`UPDATE ${table} SET unit = ? WHERE id = ?`, ensureUnitPath(db, String(r.folder)), r.id);
    }
    db.run('UPDATE forms SET unit = (SELECT unit FROM processes p WHERE p.id = forms.owner_process) WHERE owner_process IS NOT NULL AND unit IS NULL');
    if (opts.links) {
      db.run('DELETE FROM links');
      for (const f of db.all<Row>('SELECT id, draft FROM forms')) {
        let fields: Field[] = [];
        try { fields = (JSON.parse(String(f.draft)).fields || []).filter((x: Field) => x.type === 'record'); } catch { /* ignore */ }
        if (!fields.length) continue;
        for (const r of db.all<Row>('SELECT id, data FROM records WHERE form_id = ?', f.id)) { try { syncLinks(db, r.id as number, fields, JSON.parse(String(r.data))); } catch { /* ignore */ } }
      }
    }
  });
}

// ---------------------------------------------------------------- search
/** One search over everything a person can look for: procedures, registers, runs and register items.
 *  Returns raw rows; the caller drops what the person may not see. */
export function search(db: Db, q: string, opts: { drafts?: boolean } = {}) {
  const term = q.trim().toLowerCase().slice(0, 80);
  if (term.length < 2) return { processes: [], registers: [], runs: [], items: [] };
  const like = '%' + term.replace(/[!%_]/g, m => '!' + m) + '%';
  const live = opts.drafts ? "status != 'archived'" : "status = 'active'";
  return {
    processes: db.all<Row>(`SELECT id, name, folder, status, code FROM processes WHERE ${live} AND (lower(name) LIKE ? ESCAPE '!' OR lower(description) LIKE ? ESCAPE '!' OR lower(code) LIKE ? ESCAPE '!') ORDER BY name LIMIT 20`, like, like, like),
    registers: db.all<Row>(`SELECT id, name, folder FROM forms WHERE kind = 'register' AND owner_process IS NULL AND status = 'active' AND (lower(name) LIKE ? ESCAPE '!' OR lower(description) LIKE ? ESCAPE '!') ORDER BY name LIMIT 20`, like, like),
    runs: db.all<Row>(`SELECT c.id, c.title, c.status, c.outcome, c.created_at, c.starter, c.data, c.seq, c.process_id, p.code AS process_code, p.name AS process FROM cases c JOIN processes p ON p.id = c.process_id
      WHERE lower(c.title) LIKE ? ESCAPE '!' OR lower(p.name) LIKE ? ESCAPE '!' OR lower(coalesce(nullif(p.code, ''), '#') || CASE WHEN p.code != '' THEN '-' ELSE '' END || printf('%04d', c.seq)) LIKE ? ESCAPE '!'
      ORDER BY c.id DESC LIMIT 60`, like, like, like),
    items: db.all<Row>(`SELECT r.id, r.form_id, r.data, f.name AS register FROM records r JOIN forms f ON f.id = r.form_id
      WHERE f.kind = 'register' AND f.owner_process IS NULL AND f.status = 'active' AND lower(r.data) LIKE ? ESCAPE '!' ORDER BY r.id DESC LIMIT 200`, like)
      // the data is stored as JSON: only a hit in a value counts, not in a field name
      .filter(r => { try { return Object.values(JSON.parse(String(r.data)) as Row).some(v => v != null && typeof v !== 'object' && String(v).toLowerCase().includes(term)); } catch { return false; } }).slice(0, 60),
  };
}
