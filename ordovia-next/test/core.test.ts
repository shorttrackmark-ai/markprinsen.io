import { describe, it, expect, beforeEach } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { MIGRATIONS } from '../worker/schema';
import { type Db, createUnit, updateUnit, linkUnit, moveUnit, deleteUnit, setUnitBuilders, setUnitPeople, units, ancestors, descendants, unitPath, ensureUnitPath, canBuild, isBuilder, buildableUnits, parseAccess, rightFor, syncLinks, linksTo, linksFrom, upgradeCore, CoreError } from '../worker/core';
import type { Field } from '../shared/model';

// the same SQL the Worker runs, on node's own SQLite
function open(): Db {
  const raw = new DatabaseSync(':memory:'); let depth = 0;
  for (const m of MIGRATIONS) raw.exec(m);
  const norm = (b: unknown[]) => b.map(v => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v)) as any[];
  const db: Db = {
    all: (q, ...b) => raw.prepare(q).all(...norm(b)) as any,
    one: (q, ...b) => (raw.prepare(q).get(...norm(b)) as any) ?? null,
    value: (q, ...b) => { const r = raw.prepare(q).get(...norm(b)) as any; return r ? (Object.values(r)[0] as any) : null; },
    run: (q, ...b) => Number(raw.prepare(q).run(...norm(b)).changes),
    insert: (q, ...b) => Number((raw.prepare(q + ' RETURNING id').get(...norm(b)) as any).id),
    tx: fn => { if (depth++) { try { return fn(); } finally { depth--; } } raw.exec('BEGIN'); try { const r = fn(); raw.exec('COMMIT'); return r; } catch (e) { raw.exec('ROLLBACK'); throw e; } finally { depth = 0; } },
  };
  return db;
}
const code = (fn: () => unknown) => { try { fn(); } catch (e) { return (e as CoreError).code; } return null; };

describe('the organisation tree', () => {
  let db: Db;
  beforeEach(() => { db = open(); });
  it('builds a tree of departments, jobs and groups and refuses a loop', () => {
    const inkoop = createUnit(db, { name: 'Inkoop' });
    const lev = createUnit(db, { name: 'Leveranciers', parent: inkoop });
    const job = createUnit(db, { kind: 'job', name: 'Inkoper', parent: inkoop });
    expect(unitPath(db, lev)).toBe('Inkoop/Leveranciers');
    expect([...descendants(db, inkoop)].sort()).toEqual([inkoop, lev, job].sort());
    expect(code(() => linkUnit(db, lev, inkoop))).toBe('cycle');
    expect(code(() => moveUnit(db, inkoop, lev))).toBe('cycle');
    expect(code(() => createUnit(db, { name: '  ' }))).toBe('invalid');
    expect(code(() => createUnit(db, { kind: 'planet', name: 'X' }))).toBe('invalid');
  });
  it('lets a unit have several parents (a job in two departments)', () => {
    const a = createUnit(db, { name: 'Inkoop' }), b = createUnit(db, { name: 'Operatie' });
    const j = createUnit(db, { kind: 'job', name: 'Magazijnbeheerder', parent: a });
    linkUnit(db, b, j);
    expect([...ancestors(db, j)].sort()).toEqual([a, b, j].sort());
    moveUnit(db, j, b);
    expect(units(db).find(u => u.id === j)!.parents).toEqual([b]);
  });
  it('refuses to delete a unit that has children or is used, and cleans up otherwise', () => {
    const d = createUnit(db, { name: 'Inkoop' }), c = createUnit(db, { name: 'Leveranciers', parent: d });
    expect(code(() => deleteUnit(db, d))).toBe('has_children');
    db.run("INSERT INTO forms(name, draft, updated_at, unit) VALUES ('X', '{}', 'now', ?)", c);
    expect(code(() => deleteUnit(db, c))).toBe('in_use');
    db.run('UPDATE forms SET unit = NULL');
    setUnitPeople(db, c, [1, 2, 2]);
    deleteUnit(db, c);
    expect(db.value('SELECT count(*) FROM unit_people')).toBe(0);
    expect(db.value('SELECT count(*) FROM unit_links')).toBe(0);
  });
  it('turns a folder path into departments, reusing what is there', () => {
    const top = createUnit(db, { name: 'Operatie' });
    const leaf = ensureUnitPath(db, 'operatie/Onderhoud');
    expect(unitPath(db, leaf)).toBe('Operatie/Onderhoud');
    expect(ensureUnitPath(db, 'Operatie/Onderhoud')).toBe(leaf);
    expect(units(db).filter(u => u.name.toLowerCase() === 'operatie')).toHaveLength(1);
    expect(units(db).find(u => u.id === leaf)!.parents).toEqual([top]);
  });
});

describe('who may build where', () => {
  it('gives builders their unit and everything below, and administrators everything', () => {
    const db = open();
    const inkoop = createUnit(db, { name: 'Inkoop' }), lev = createUnit(db, { name: 'Leveranciers', parent: inkoop }), hr = createUnit(db, { name: 'HR' });
    setUnitBuilders(db, inkoop, [7]);
    const me = { id: 7, admin: false }, boss = { id: 1, admin: true };
    expect(canBuild(db, me, inkoop)).toBe(true);
    expect(canBuild(db, me, lev)).toBe(true);
    expect(canBuild(db, me, hr)).toBe(false);
    expect(canBuild(db, me, null)).toBe(false);
    expect(canBuild(db, boss, hr)).toBe(true);
    expect(isBuilder(db, 7)).toBe(true);
    expect(isBuilder(db, 8)).toBe(false);
    expect([...buildableUnits(db, 7)].sort()).toEqual([inkoop, lev].sort());
  });
});

describe('register access by role', () => {
  const me = (roles: string[], admin = false) => ({ admin, roles });
  it('means "the usual rule" when no role is named, and checks roles when some are', () => {
    const a = parseAccess({ read: ['Financiën'], edit: ['Financiën', ' Kwaliteit '] });
    expect(rightFor(a, 'add', me([]))).toBe('default');
    expect(rightFor(a, 'read', me(['financiën']))).toBe('yes');
    expect(rightFor(a, 'read', me(['HR']))).toBe('no');
    expect(rightFor(a, 'edit', me(['Kwaliteit']))).toBe('yes');
    expect(rightFor(a, 'read', me([], true))).toBe('yes');
    expect(parseAccess('not json')).toEqual({ read: [], add: [], edit: [] });
  });
});

describe('relations between items', () => {
  const fields: Field[] = [{ key: 'name', label: 'N', type: 'text' }, { key: 'machine', label: 'Machine', type: 'record', recordForm: 1 }, { key: 'parts', label: 'Parts', type: 'record', recordForm: 2 }];
  it('keeps one link per referenced item, for one or many values, in both directions', () => {
    const db = open();
    syncLinks(db, 10, fields, { name: 'x', machine: 5, parts: [21, 22, 22] });
    expect(linksTo(db, 10)).toEqual([{ field: 'machine', dst: 5 }, { field: 'parts', dst: 21 }, { field: 'parts', dst: 22 }]);
    expect(linksFrom(db, 5)).toEqual([{ src: 10, field: 'machine' }]);
    syncLinks(db, 10, fields, { machine: null, parts: [22] });
    expect(linksTo(db, 10)).toEqual([{ field: 'parts', dst: 22 }]);
    expect(linksFrom(db, 5)).toEqual([]);
  });
});

describe('bringing existing data into the core', () => {
  it('builds departments, membership, folder units and links from the old tables, and can run twice', () => {
    const db = open();
    db.run("INSERT INTO people(id, name, email, department, created_at) VALUES (1, 'A', 'a@x', 'Operatie', 'now'), (2, 'B', 'b@x', NULL, 'now')");
    db.run("INSERT INTO departments(name, manager) VALUES ('Operatie', 1)");
    db.run("INSERT INTO forms(id, name, kind, draft, folder, updated_at) VALUES (1, 'Machines', 'register', '{\"fields\":[]}', 'Operatie/Onderhoud', 'now'), (2, 'Afwijking', 'register', '{\"fields\":[{\"key\":\"m\",\"label\":\"M\",\"type\":\"record\",\"recordForm\":1}]}', 'Operatie/Onderhoud', 'now')");
    db.run("INSERT INTO processes(id, name, draft, folder, updated_at) VALUES (1, 'P', '{}', 'Inkoop', 'now')");
    db.run("INSERT INTO records(id, form_id, version, data, created_at) VALUES (9, 1, 1, '{}', 'now'), (10, 2, 1, '{\"m\":9}', 'now')");
    upgradeCore(db, { links: true });
    upgradeCore(db, { links: true });
    const all = units(db);
    expect(all.map(u => u.name).sort()).toEqual(['Inkoop', 'Onderhoud', 'Operatie']);
    const op = all.find(u => u.name === 'Operatie')!;
    expect(op.manager).toBe(1);
    expect(op.people).toEqual([1]);
    const forms = db.all<{ id: number; unit: number }>('SELECT id, unit FROM forms ORDER BY id');
    expect(unitPath(db, forms[0].unit)).toBe('Operatie/Onderhoud');
    expect(forms[1].unit).toBe(forms[0].unit);
    expect(unitPath(db, db.value('SELECT unit FROM processes')!)).toBe('Inkoop');
    expect(linksFrom(db, 9)).toEqual([{ src: 10, field: 'm' }]);
    expect(db.value('SELECT count(*) FROM links')).toBe(1);
    updateUnit(db, op.id, { name: 'Operations' });
    expect(unitPath(db, forms[0].unit)).toBe('Operations/Onderhoud');
  });
});

describe('run numbers', () => {
  it('count per process and carry on from the highest', async () => {
    const db = open();
    const { runRef } = await import('../shared/logic');
    const ins = (p: number) => db.insert('INSERT INTO cases(process_id, version, title, data, starter, created_at, seq) VALUES (?,?,?,?,?,?,(SELECT coalesce(max(seq), 0) + 1 FROM cases WHERE process_id = ?))', p, 1, 't', '{}', 1, 'now', p);
    ins(1); ins(1); ins(2); const c = ins(1);
    expect(db.value<number>('SELECT seq FROM cases WHERE id = ?', c)).toBe(3);
    expect(db.value<number>('SELECT seq FROM cases WHERE process_id = 2')).toBe(1);
    expect(runRef('INK', 7)).toBe('INK-0007'); expect(runRef('', 7)).toBe('#0007');
  });
});

describe('search', () => {
  it('finds procedures, runs by reference and items by value, not by field name', async () => {
    const db = open();
    const { search } = await import('../worker/core');
    db.run("INSERT INTO processes(id, name, draft, updated_at, status, code) VALUES (1, 'Bestelling plaatsen', '{}', 'x', 'active', 'INK')");
    db.run("INSERT INTO cases(process_id, version, title, data, starter, created_at, seq) VALUES (1, 1, 'Bestelling – Anna', '{}', 1, 'x', 7)");
    db.run("INSERT INTO forms(id, name, kind, status, updated_at) VALUES (5, 'Leveranciers', 'register', 'active', 'x')");
    db.run(`INSERT INTO records(form_id, version, data, created_at) VALUES (5, 1, '{"naam":"Veiligheid BV","land":"NL"}', 'x')`);
    expect(search(db, 'bestel').processes).toHaveLength(1);
    expect(search(db, 'ink-0007').runs).toHaveLength(1);
    expect(search(db, 'veiligheid').items).toHaveLength(1);
    expect(search(db, 'naam').items).toHaveLength(0);
    expect(search(db, 'lever').registers).toHaveLength(1);
    expect(search(db, '%').processes).toHaveLength(0);
  });
});
