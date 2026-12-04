-- Revision management: forms get versions like processes; a running case keeps the form versions it started with;
-- fields that are removed from a form stay known ("retired") so their data and the views over it keep working.
ALTER TABLE forms ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE forms ADD COLUMN retired TEXT NOT NULL DEFAULT '[]';
CREATE TABLE form_versions (
  id INTEGER PRIMARY KEY,
  form_id INTEGER NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  name TEXT NOT NULL,
  fields TEXT NOT NULL,
  checks TEXT NOT NULL DEFAULT '[]',
  saved_at TEXT,
  saved_by INTEGER REFERENCES persons(id) ON DELETE SET NULL,
  note TEXT,
  changes TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX ix_formver ON form_versions(form_id, version);
INSERT INTO form_versions(form_id, version, name, fields, checks, saved_at, note) SELECT id, 1, name, fields, checks, updated_at, '' FROM forms;
ALTER TABLE instances ADD COLUMN forms TEXT;
ALTER TABLE submissions ADD COLUMN form_version INTEGER;
ALTER TABLE flow_versions ADD COLUMN note TEXT;
ALTER TABLE flow_versions ADD COLUMN changes TEXT NOT NULL DEFAULT '[]';
