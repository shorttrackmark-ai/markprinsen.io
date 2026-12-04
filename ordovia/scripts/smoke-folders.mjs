// Folders (a tree like Explorer, any depth, per section) and browsing for a link.
// Local server with --var DATA_REGION:local :  BASE=http://127.0.0.1:8787 node scripts/smoke-folders.mjs
const BASE = process.env.BASE || 'http://127.0.0.1:8787';
if (!/localhost|127\.0\.0\.1/.test(BASE) && process.env.I_KNOW !== '1') { console.error('Refusing to run against', BASE); process.exit(2); }
let n = 0, failed = 0;
const ok = (cond, msg, extra) => { n++; if (!cond) { failed++; console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 300) : ''); } else console.log('  ✓', msg); };
const browser = () => {
  const jar = new Map();
  const call = async (method, path, body, raw) => {
    const cookie = [...jar].map(([k, v]) => k + '=' + v).join('; ');
    const r = await fetch(BASE + path, { method, headers: { 'content-type': raw ? 'application/octet-stream' : 'application/json', 'x-ordovia': '1', ...(cookie ? { cookie } : {}) }, body: raw ?? (body ? JSON.stringify(body) : undefined) });
    for (const sc of r.headers.getSetCookie()) { const [kv] = sc.split(';'); const i = kv.indexOf('='); const k = kv.slice(0, i), v = kv.slice(i + 1); if (!v) jar.delete(k); else jar.set(k, v); }
    const text = await r.text(); let data; try { data = JSON.parse(text); } catch { data = text; }
    return { status: r.status, data };
  };
  return { get: (p) => call('GET', p), post: (p, b) => call('POST', p, b), put: (p, b) => call('PUT', p, b), del: (p) => call('DELETE', p), raw: (p, b) => call('POST', p, null, b) };
};
const run = Date.now().toString(36);
const A = browser(), E = browser(); let r;

r = await A.post('/api/setup', { company: 'Mappen BV', name: 'Ada', email: `ada.${run}@fo.test`, password: 'password123', lang: 'en' }); ok(r.status === 200, 'a company signs up');
r = await A.post('/api/admin/areas', { name: 'Quality' }); const qa = r.data.id;
r = await A.post('/api/admin/areas', { name: 'HR' }); const ha = r.data.id;
await A.post('/api/admin/people', { name: 'Eva Employee', email: `eva.${run}@fo.test`, password: 'password123', is_admin: false, active: true }); await E.post('/api/login', { email: `eva.${run}@fo.test`, password: 'password123' });

console.log('a tree of any depth');
const mk = async (section, name, parent) => (await A.post('/api/admin/folders', { section, name, parent_id: parent || null }));
r = await mk('file', 'Handbooks'); const fh = r.data.id; ok(r.status === 200 && fh, 'a folder');
r = await mk('file', 'Calibration', fh); const fc = r.data.id; r = await mk('file', 'Tutorials', fc); const ft = r.data.id; r = await mk('file', 'Videos', ft); const fv = r.data.id; ok(fv, 'four levels deep');
r = await mk('file', 'handbooks'); ok(r.status === 409, 'the same name twice in one place is refused (also in other capitals)');
r = await mk('process', 'Handbooks'); ok(r.status === 200, 'but another section has its own tree');
r = await mk('file', 'Nope', 9999); ok(r.status === 404, 'a parent that does not exist');
r = await mk('nonsense', 'X'); ok(r.status === 400, 'an unknown section');
r = await E.post('/api/admin/folders', { section: 'file', name: 'Mine' }); ok(r.status === 403, 'only administrators make folders');
r = await E.get('/api/folders?section=file'); ok(r.status === 200 && r.data.folders.length === 4, 'everybody can see the tree', r.data.folders.length);
r = await A.put('/api/admin/folders/' + fh, { parent_id: fv }); ok(r.status === 400, 'a folder cannot be moved into its own subfolder');
r = await A.put('/api/admin/folders/' + fv, { name: 'Videos 2026' }); ok(r.status === 200, 'a folder can be renamed');
r = await A.put('/api/admin/folders/' + fv, { parent_id: fh }); ok(r.status === 200, 'and moved');
r = await A.get('/api/folders?section=file'); ok(r.data.folders.find(f => f.id === fv).parent_id === fh, 'where it then is', r.data.folders.map(f => [f.name, f.parent_id]));

console.log('files in folders, and thousands of them');
const up = async (name, text) => (await A.raw('/api/files?name=' + name + '&type=text/plain', text)).data.id;
const docs = [];
for (let i = 0; i < 3; i++) { r = await A.post('/api/admin/documents', { name: 'Tutorial ' + i, kind: 'instruction', area_id: qa, fileId: await up('t' + i + '.txt', 'x' + i), folder_id: fc }); docs.push(r.data.id); }
ok(docs.every(Boolean), 'documents are made in a folder (folder_id)');
r = await A.post('/api/admin/documents', { name: 'Old style', kind: 'policy', area_id: qa, fileId: await up('o.txt', 'o'), folder: 'Quality / ISO 9001' }); const old = r.data.id;
r = await A.get('/api/folders?section=file'); ok(r.data.folders.some(f => f.name === 'ISO 9001'), 'a text path (“Quality / ISO 9001”) still works and makes the folders', r.data.folders.map(f => f.name));
r = await A.get('/api/documents'); ok(r.data.find(d => d.id === old).folder === 'Quality / ISO 9001' && r.data.find(d => d.id === docs[0]).folder === 'Handbooks / Calibration', 'a document shows the path of its folder', r.data.map(d => d.folder));
const many = [];
for (let i = 0; i < 70; i++) { r = await A.post('/api/admin/sql', { sql: `INSERT INTO documents(name, kind, area_id, status, version, folder_id, created_at) VALUES ('Bulk file ${String(i).padStart(3, '0')}', 'other', ${qa}, 'active', 1, ${fv}, datetime('now'))` }); many.push(r.status); }
ok(many.every(x => x === 200), '(70 more files are put in one folder)');
console.log('browsing for a link: one folder at a time');
r = await E.get('/api/browse?section=file'); ok(r.status === 200 && r.data.folders.map(f => f.name).sort().join() === 'Handbooks,Quality' && r.data.items.length === 0, 'the top shows the top folders (and files that are in no folder)', r.data.folders);
r = await E.get('/api/browse?section=file&folder=' + fc); ok(r.data.path.map(p => p.name).join(' / ') === 'Handbooks / Calibration' && r.data.items.length === 3 && r.data.total === 3, 'a folder shows its path, its files and its subfolders', { path: r.data.path, n: r.data.items.length, sub: r.data.folders });
r = await E.get('/api/browse?section=file&folder=' + fv + '&limit=30'); ok(r.data.items.length === 30 && r.data.total === 70, 'a big folder comes a page at a time', { n: r.data.items.length, total: r.data.total });
r = await E.get('/api/browse?section=file&folder=' + fv + '&limit=30&offset=60'); ok(r.data.items.length === 10 && r.data.items[0].label === 'Bulk file 060', 'the last page', r.data.items.map(i => i.label));
r = await E.get('/api/browse?section=file&q=Bulk file 03'); ok(r.data.total === 10 && r.data.items.every(i => /Bulk file 03/.test(i.label)) && r.data.items[0].path === 'Handbooks / Videos 2026', 'searching looks in all folders and tells where each hit is', r.data.items.slice(0, 2));
r = await E.get('/api/browse?section=file&q=zzzz'); ok(r.data.total === 0, 'nothing found is nothing');

console.log('moving');
r = await A.post('/api/admin/folders/move', { section: 'file', ids: docs, folder_id: fh }); ok(r.status === 200 && r.data.moved === 3, 'files are moved to another folder');
r = await A.get('/api/documents'); ok(r.data.find(d => d.id === docs[1]).folder === 'Handbooks', 'which is where they now are');
r = await A.post('/api/admin/folders/move', { section: 'file', ids: [docs[0]], folder_id: null }); r = await A.get('/api/documents'); ok(r.data.find(d => d.id === docs[0]).folder === null, 'or to the top');
r = await A.post('/api/admin/folders/move', { section: 'file', ids: [docs[0]], folder_id: 9999 }); ok(r.status === 404, 'not to a folder that does not exist');
r = await A.post('/api/admin/folders/move', { section: 'process', ids: [docs[0]], folder_id: fh }); ok(r.status === 404, 'and not to a folder of another section');
r = await A.post('/api/admin/forms', { name: 'Machine', area_id: qa }); const mid = r.data.id;
r = await mk('data', 'Equipment'); const fe = r.data.id; r = await A.post('/api/admin/folders/move', { section: 'data', ids: [mid], folder_id: fe }); ok(r.data.moved === 1, 'forms and classes have folders too');
r = await A.get('/api/meta'); ok(r.data.forms.find(f => f.id === mid).folder_id === fe && r.data.forms.find(f => f.id === mid).records === 0, 'and the list says which folder, and how many filled-in forms');
r = await A.post('/api/admin/flows', { name: 'Calibrate', area_id: qa }); const pid = r.data.id; r = await mk('process', 'Quality processes'); const fp = r.data.id;
r = await A.post('/api/admin/folders/move', { section: 'process', ids: [pid], folder_id: fp }); r = await A.get('/api/admin/flows'); ok(r.data.find(f => f.id === pid).folder_id === fp, 'processes too');
r = await A.post('/api/admin/folders/move', { section: 'process', ids: [], folder_id: fp }); ok(r.status === 400, 'nothing to move is refused');

console.log('deleting a folder never deletes what is in it');
r = await A.del('/api/admin/folders/' + fc); ok(r.status === 200, 'a folder is deleted');
r = await A.get('/api/folders?section=file'); ok(!r.data.folders.some(f => f.id === fc), 'it is gone');
r = await A.get('/api/documents'); ok(r.data.find(d => d.id === docs[1]).folder === 'Handbooks' && r.data.length >= 74, 'its files are still there (in the folder above it)');

console.log('folders from departments in one click');
r = await A.post('/api/admin/flows', { name: 'Leave', area_id: ha }); const lid = r.data.id;
r = await A.post('/api/admin/folders/from-areas', {}); ok(r.status === 200 && r.data.made >= 1 && r.data.filed >= 1, 'one folder per department, everything of it filed', r.data);
r = await A.get('/api/folders?section=process'); const hr = r.data.folders.find(f => f.name === 'HR'); ok(hr, 'the HR folder exists');
r = await A.get('/api/admin/flows'); ok(r.data.find(f => f.id === lid).folder_id === hr.id && r.data.find(f => f.id === pid).folder_id === fp, 'Leave is in HR; what was already in a folder stayed where it was');

console.log(failed ? `\n${failed} of ${n} checks FAILED` : `\nall ${n} checks passed`);
process.exit(failed ? 1 : 0);
