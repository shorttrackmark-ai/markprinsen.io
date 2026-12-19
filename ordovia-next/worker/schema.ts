// The database of one company. Migrations are numbered and only ever added, never changed.
export const MIGRATIONS: string[] = [
  `
  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);
  CREATE TABLE people (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE COLLATE NOCASE, pw_hash TEXT,
    department TEXT, roles TEXT NOT NULL DEFAULT '[]', admin INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1,
    ms_tid TEXT, ms_oid TEXT, created_at TEXT NOT NULL);
  CREATE TABLE departments (name TEXT PRIMARY KEY COLLATE NOCASE, manager INTEGER REFERENCES people(id));
  CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, person_id INTEGER NOT NULL, expires_at TEXT NOT NULL);

  -- Definitions: the draft is edited; publishing copies it into versions and bumps the version number.
  CREATE TABLE forms (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', owner INTEGER, department TEXT,
    status TEXT NOT NULL DEFAULT 'draft', version INTEGER NOT NULL DEFAULT 0, review_at TEXT,
    kind TEXT NOT NULL DEFAULT 'step', draft TEXT NOT NULL DEFAULT '{"fields":[]}', updated_at TEXT NOT NULL);
  CREATE TABLE processes (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', owner INTEGER, department TEXT,
    status TEXT NOT NULL DEFAULT 'draft', version INTEGER NOT NULL DEFAULT 0, review_at TEXT,
    draft TEXT NOT NULL, updated_at TEXT NOT NULL);
  CREATE TABLE versions (
    def TEXT NOT NULL, def_id INTEGER NOT NULL, version INTEGER NOT NULL, body TEXT NOT NULL,
    note TEXT, published_by INTEGER, published_at TEXT NOT NULL, PRIMARY KEY (def, def_id, version));

  -- Runtime
  CREATE TABLE cases (
    id INTEGER PRIMARY KEY, process_id INTEGER NOT NULL, version INTEGER NOT NULL, title TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open', outcome TEXT, current TEXT, data TEXT NOT NULL DEFAULT '{}',
    starter INTEGER NOT NULL, created_at TEXT NOT NULL, closed_at TEXT);
  CREATE TABLE tasks (
    id INTEGER PRIMARY KEY, case_id INTEGER NOT NULL REFERENCES cases(id), step_id TEXT NOT NULL, name TEXT NOT NULL, type TEXT NOT NULL,
    assignee TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', due_at TEXT, overdue_logged INTEGER NOT NULL DEFAULT 0,
    done_by INTEGER, done_at TEXT, data TEXT, created_at TEXT NOT NULL);
  CREATE TABLE records (
    id INTEGER PRIMARY KEY, form_id INTEGER NOT NULL, version INTEGER NOT NULL, data TEXT NOT NULL,
    case_id INTEGER, created_by INTEGER, created_at TEXT NOT NULL, updated_at TEXT);

  -- The audit trail: append-only and hash-chained (see shared/audit.ts).
  CREATE TABLE events (
    id INTEGER PRIMARY KEY, at TEXT NOT NULL, actor INTEGER, actor_name TEXT, kind TEXT NOT NULL, subject TEXT NOT NULL,
    data TEXT NOT NULL, prev TEXT NOT NULL, hash TEXT NOT NULL);
  CREATE TRIGGER events_no_update BEFORE UPDATE ON events BEGIN SELECT RAISE(ABORT, 'the audit trail cannot be changed'); END;
  CREATE TRIGGER events_no_delete BEFORE DELETE ON events BEGIN SELECT RAISE(ABORT, 'the audit trail cannot be changed'); END;

  CREATE INDEX ix_tasks_open ON tasks(status, case_id);
  CREATE INDEX ix_cases_starter ON cases(starter);
  CREATE INDEX ix_records_form ON records(form_id);
  CREATE INDEX ix_events_subject ON events(subject);
  `,
  // 2: folders (a path such as "Inkoop/Leveranciers") and tags on every class (form, register, process)
  `
  ALTER TABLE forms ADD COLUMN folder TEXT NOT NULL DEFAULT '';
  ALTER TABLE forms ADD COLUMN tags TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE processes ADD COLUMN folder TEXT NOT NULL DEFAULT '';
  ALTER TABLE processes ADD COLUMN tags TEXT NOT NULL DEFAULT '[]';
  `,
  // 3: a form can belong to one process (it is made in a step and lives and is published with that process)
  `
  ALTER TABLE forms ADD COLUMN owner_process INTEGER;
  `,
  // 4: the core. The organisation as one tree (departments, jobs, groups; several parents allowed), who may build where,
  // register access by role, and relations between items in a table of their own (so one field can point to many items)
  `
  CREATE TABLE units (
    id INTEGER PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL, abbreviation TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '',
    manager INTEGER, active INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE unit_links (parent INTEGER NOT NULL, child INTEGER NOT NULL, PRIMARY KEY (parent, child));
  CREATE TABLE unit_people (unit INTEGER NOT NULL, person INTEGER NOT NULL, PRIMARY KEY (unit, person));
  CREATE TABLE unit_builders (unit INTEGER NOT NULL, person INTEGER NOT NULL, PRIMARY KEY (unit, person));
  ALTER TABLE forms ADD COLUMN unit INTEGER;
  ALTER TABLE processes ADD COLUMN unit INTEGER;
  ALTER TABLE forms ADD COLUMN access TEXT NOT NULL DEFAULT '{}';
  CREATE TABLE links (src INTEGER NOT NULL, field TEXT NOT NULL, dst INTEGER NOT NULL, PRIMARY KEY (src, field, dst));
  CREATE INDEX ix_links_dst ON links(dst);
  CREATE INDEX ix_unit_links_child ON unit_links(child);
  `,
  // 5: files. One store for everything that is uploaded (form attachments, photos, signatures); folders follow.
  // A file is kept in pieces of 1 MB, because one database row may not be larger than 2 MB.
  `
  CREATE TABLE files (id INTEGER PRIMARY KEY, name TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, folder INTEGER, created_by INTEGER, created_at TEXT NOT NULL);
  CREATE TABLE file_chunks (file INTEGER NOT NULL, seq INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY (file, seq));
  `,
  // 6: runs get their own number within the process (the reference is the process code + that number), and a process gets a free code
  `
  ALTER TABLE cases ADD COLUMN seq INTEGER;
  ALTER TABLE processes ADD COLUMN code TEXT NOT NULL DEFAULT '';
  UPDATE cases SET seq = (SELECT count(*) FROM cases c2 WHERE c2.process_id = cases.process_id AND c2.id <= cases.id);
  CREATE INDEX ix_cases_process ON cases(process_id, seq);
  `,
];
