// Local editing: the owner of a process or form, and the owner of its department, may change it; nobody else, and never hand it over, create or delete.
// Local server:  BASE=http://127.0.0.1:8787 node scripts/smoke-editors.mjs
const BASE = process.env.BASE || 'http://127.0.0.1:8787';
if (!/localhost|127\.0\.0\.1/.test(BASE) && process.env.I_KNOW !== '1') { console.error('Refusing to run against', BASE); process.exit(2); }
let n = 0, failed = 0;
const ok = (c, m, x) => { n++; if (!c) { failed++; console.log('  ✗', m, x !== undefined ? JSON.stringify(x).slice(0, 300) : ''); } else console.log('  ✓', m); };
const browser = () => { const jar = new Map(); const call = async (method, path, body) => { const cookie = [...jar].map(([k, v]) => k + '=' + v).join('; ');
  const r = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', 'x-ordovia': '1', ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  for (const sc of r.headers.getSetCookie()) { const [kv] = sc.split(';'); const i = kv.indexOf('='); const k = kv.slice(0, i), v = kv.slice(i + 1); if (!v) jar.delete(k); else jar.set(k, v); }
  const t = await r.text(); let d; try { d = JSON.parse(t); } catch { d = t; } return { status: r.status, data: d }; };
  return { get: (p) => call('GET', p), post: (p, b) => call('POST', p, b), put: (p, b) => call('PUT', p, b), del: (p) => call('DELETE', p) }; };
const run = Date.now().toString(36); const A = browser(), O = browser(), H = browser(), X = browser(); let r;
r = await A.post('/api/setup', { company: 'Eigenaar BV', name: 'Ada', email: `ada.${run}@ed.test`, password: 'password123', lang: 'en' }); ok(r.status === 200, 'a company signs up');
const mk = async (name, email, b) => { r = await A.post('/api/admin/people', { name, email, password: 'password123', is_admin: false, active: true }); await b.post('/api/login', { email, password: 'password123' }); r = await A.get('/api/admin/people'); return r.data.people.find(p => p.email === email).id; };
const oid = await mk('Olga Owner', `olga.${run}@ed.test`, O), hid = await mk('Hans Head', `hans.${run}@ed.test`, H); await mk('Xavier Other', `xav.${run}@ed.test`, X);
r = await A.post('/api/admin/areas', { name: 'Purchasing', owner_id: hid }); const area = r.data.id;
r = await A.post('/api/admin/flows', { name: 'Order', area_id: area }); const fid = r.data.id;
r = await A.post('/api/admin/forms', { name: 'Order form', area_id: area }); const foid = r.data.id;
r = await O.get('/api/admin/flows/' + fid); ok(r.status === 403, 'before being appointed: no editing');
r = await A.put('/api/admin/flows/' + fid, { name: 'Order', owner_id: oid, area_id: area, graph: (await A.get('/api/admin/flows/' + fid)).data.graph }); ok(r.status === 200, 'the administrator appoints an owner');
r = await O.get('/api/admin/flows/' + fid); ok(r.status === 200, 'the owner opens the process to edit');
const g = r.data.graph; g.nodes.find(x => x.type === 'end').name = 'Ordered';
r = await O.put('/api/admin/flows/' + fid, { name: 'Order (new)', graph: g, owner_id: hid, area_id: null }); ok(r.status === 200, 'the owner saves a change');
r = await A.get('/api/admin/flows/' + fid); ok(r.data.name === 'Order (new)' && r.data.owner_id === oid && r.data.area_id === area, 'the change is kept, but the owner and department were not changed by them', { o: r.data.owner_id, a: r.data.area_id });
r = await O.get('/api/admin/flows/' + fid + '/versions'); ok(r.status === 200, 'the owner sees the history');
r = await O.post('/api/admin/flows/' + fid + '/test', { inputs: {} }); ok(r.status !== 403, 'and can test it');
r = await O.post('/api/admin/flows', { name: 'New' }); ok(r.status === 403, 'but cannot create processes');
r = await O.del('/api/admin/flows/' + fid); ok(r.status === 403, 'or delete them');
r = await H.get('/api/admin/flows/' + fid); ok(r.status === 200, 'the owner of the department can edit what is in it');
r = await H.get('/api/admin/forms/' + foid); ok(r.status === 200, 'also its forms');
r = await H.put('/api/admin/forms/' + foid, { name: 'Order form 2', fields: [{ key: 'item', label: 'Item', type: 'text' }] }); ok(r.status === 200, 'and saves them');
r = await O.get('/api/admin/forms/' + foid); ok(r.status === 403, 'owning a process does not give rights over the forms next to it (that is the department owner)');
r = await X.get('/api/admin/flows/' + fid); ok(r.status === 403, 'someone else cannot');
r = await X.put('/api/admin/forms/' + foid, { name: 'Hacked', fields: [] }); ok(r.status === 403, 'nor change a form');
r = await H.post('/api/admin/flows', { name: 'Own new procedure', area_id: area }); ok(r.status === 200, 'a department owner makes a procedure in their department'); const nid = r.data.id;
r = await H.get('/api/admin/flows/' + nid); ok(r.status === 200 && r.data.owner_id, 'and it is theirs to edit');
r = await H.post('/api/admin/flows', { name: 'Elsewhere', area_id: null }); ok(r.status === 403, 'but not outside their departments');
r = await H.post('/api/admin/forms', { name: 'Own new form', area_id: area }); ok(r.status === 200, 'and a form too');
r = await O.post('/api/admin/forms', { name: 'Not mine', area_id: area }); ok(r.status === 403, 'someone who owns no department cannot create');
r = await O.get('/api/handbook'); ok(r.data.find(f => f.id === fid) && r.data.find(f => f.id === fid).canEdit === true, 'the list says which ones you may edit');
r = await X.get('/api/handbook'); ok(!r.data.find(f => f.id === fid), 'a draft is not shown to people who may not edit it');
r = await O.get('/api/admin/people'); ok(r.status === 403, 'owners get no administrator rights');
console.log(failed ? `\n${failed} of ${n} checks FAILED` : `\nall ${n} checks passed`); process.exit(failed ? 1 : 0);
