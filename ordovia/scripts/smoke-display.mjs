// Forms can show things without asking anything: a text block and a file or image (stored as a "heading" with show = text | file).
// Local server:  BASE=http://127.0.0.1:8787 node scripts/smoke-display.mjs
const BASE = process.env.BASE || 'http://127.0.0.1:8787';
if (!/localhost|127\.0\.0\.1/.test(BASE) && process.env.I_KNOW !== '1') { console.error('Refusing to run against', BASE); process.exit(2); }
let n = 0, failed = 0;
const ok = (c, m, x) => { n++; if (!c) { failed++; console.log('  ✗', m, x !== undefined ? JSON.stringify(x).slice(0, 300) : ''); } else console.log('  ✓', m); };
const jar = new Map();
const call = async (method, path, body, raw) => {
  const cookie = [...jar].map(([k, v]) => k + '=' + v).join('; ');
  const r = await fetch(BASE + path, { method, headers: { 'content-type': raw ? 'application/octet-stream' : 'application/json', 'x-ordovia': '1', ...(cookie ? { cookie } : {}) }, body: raw ?? (body ? JSON.stringify(body) : undefined) });
  for (const sc of r.headers.getSetCookie()) { const [kv] = sc.split(';'); const i = kv.indexOf('='); const k = kv.slice(0, i), v = kv.slice(i + 1); if (!v) jar.delete(k); else jar.set(k, v); }
  const t = await r.text(); let d; try { d = JSON.parse(t); } catch { d = t; } return { status: r.status, data: d };
};
const run = Date.now().toString(36); let r;
r = await call('POST', '/api/setup', { company: 'Toon BV', name: 'Ada', email: `ada.${run}@d.test`, password: 'password123', lang: 'en' }); ok(r.status === 200, 'a company signs up');
r = await call('POST', '/api/admin/areas', { name: 'Quality' }); const qa = r.data.id;
r = await call('POST', '/api/files?name=plan.png&type=image/png', null, new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]));
const fileId = r.data.id; ok(fileId, 'a picture is uploaded');
r = await call('POST', '/api/admin/documents', { name: 'Floor plan', kind: 'instruction', area_id: qa, fileId }); const docId = r.data.id; ok(docId, 'it becomes a document in Files');
r = await call('POST', '/api/admin/forms', { name: 'Safety check', area_id: qa }); const fid = r.data.id;
const fields = [
  { key: 'intro', label: 'Read this first', type: 'heading', show: 'text', text: 'Wear **gloves**.\nAsk if unsure.' },
  { key: 'plan', label: 'Floor plan', type: 'heading', show: 'file', documentId: docId },
  { key: 'ok', label: 'All fine?', type: 'checkbox', required: false },
];
r = await call('PUT', '/api/admin/forms/' + fid, { fields }); ok(r.status === 200, 'the form is saved with a text block and a shown file', r.data);
r = await call('GET', '/api/meta'); const f = r.data.forms.find(x => x.id === fid);
ok(f.fields[0].show === 'text' && f.fields[0].text.includes('gloves') && f.fields[1].documentId === docId, 'both are kept as they were', f.fields);
r = await call('POST', `/api/forms/${fid}/records`, { data: { ok: true } }); ok(r.status === 200, 'filling the form needs nothing for them', r.data);
r = await call('GET', `/api/forms/${fid}/records`); ok(!r.data.columns.includes('intro') && !r.data.columns.includes('plan'), 'they are not columns of the data', r.data.columns);
r = await call('GET', '/api/documents'); const d = r.data.find(x => x.id === docId); ok(d && d.file_id === fileId && String(d.mime).startsWith('image/'), 'the form can find the file through the document (current version)', d);
r = await call('POST', '/api/admin/forms', { name: 'Report', area_id: qa }); const rid = r.data.id;
await call('PUT', '/api/admin/forms/' + rid, { fields: [{ key: 'dept', label: 'Department', type: 'select', optionsFrom: { type: 'areas' }, options: [] }] });
r = await call('GET', '/api/forms/' + rid + '/records'); ok(r.data.form.fields[0].options.includes('Quality'), 'a choice field can take its options from the departments', r.data.form.fields[0].options);
r = await call('POST', '/api/admin/areas', { name: 'Warehouse' }); r = await call('GET', '/api/forms/' + rid + '/records'); ok(r.data.form.fields[0].options.includes('Warehouse'), 'a new department shows up by itself');
r = await call('POST', '/api/forms/' + rid + '/records', { data: { dept: 'Warehouse' } }); ok(r.status === 200, 'and can be chosen');
r = await call('POST', '/api/forms/' + rid + '/records', { data: { dept: 'Nowhere' } }); ok(r.status === 422, 'something that is not on the list is refused', r.status);
console.log(failed ? `\n${failed} of ${n} checks FAILED` : `\nall ${n} checks passed`); process.exit(failed ? 1 : 0);
