-- Folders, like Explorer: a tree of any depth per section (processes, data/forms, files, dashboards). Not limited to departments.
CREATE TABLE folders (
  id INTEGER PRIMARY KEY,
  section TEXT NOT NULL,                 -- process | data | file | dashboard
  parent_id INTEGER REFERENCES folders(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at TEXT
);
CREATE INDEX ix_folders_parent ON folders(section, parent_id);
ALTER TABLE flows ADD COLUMN folder_id INTEGER REFERENCES folders(id) ON DELETE SET NULL;
ALTER TABLE forms ADD COLUMN folder_id INTEGER REFERENCES folders(id) ON DELETE SET NULL;
ALTER TABLE documents ADD COLUMN folder_id INTEGER REFERENCES folders(id) ON DELETE SET NULL;
ALTER TABLE dashboards ADD COLUMN folder_id INTEGER REFERENCES folders(id) ON DELETE SET NULL;
-- the old two-level text folders of the file library become real folders
INSERT INTO folders(section, parent_id, name, created_at)
  SELECT DISTINCT 'file', NULL, CASE WHEN instr(folder, ' / ') > 0 THEN substr(folder, 1, instr(folder, ' / ') - 1) ELSE folder END, datetime('now')
  FROM documents WHERE folder IS NOT NULL AND folder != '';
INSERT INTO folders(section, parent_id, name, created_at)
  SELECT DISTINCT 'file', p.id, substr(d.folder, instr(d.folder, ' / ') + 3), datetime('now')
  FROM documents d JOIN folders p ON p.section = 'file' AND p.parent_id IS NULL AND p.name = substr(d.folder, 1, instr(d.folder, ' / ') - 1)
  WHERE instr(d.folder, ' / ') > 0;
UPDATE documents SET folder_id = (
  SELECT f.id FROM folders f WHERE f.section = 'file' AND (
    (instr(documents.folder, ' / ') = 0 AND f.parent_id IS NULL AND f.name = documents.folder) OR
    (instr(documents.folder, ' / ') > 0 AND f.name = substr(documents.folder, instr(documents.folder, ' / ') + 3)
       AND f.parent_id IN (SELECT id FROM folders WHERE section = 'file' AND parent_id IS NULL AND name = substr(documents.folder, 1, instr(documents.folder, ' / ') - 1)))))
WHERE folder IS NOT NULL AND folder != '';
