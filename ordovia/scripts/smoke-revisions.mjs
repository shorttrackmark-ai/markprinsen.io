// Revision management: forms and processes keep working together when either is changed.
// Local server with --var DATA_REGION:local :  BASE=http://127.0.0.1:8787 node scripts/smoke-revisions.mjs
const BASE = process.env.BASE || 'http://127.0.0.1:8787';
if (!/localhost|127\.0\.0\.1/.test(BASE) && process.env.I_KNOW !== '1') { console.error('Refusing to run against', BASE); process.exit(2); }
let n = 0, failed = 0;
const ok = (cond, msg, extra) => { n++; if (!cond) { failed++; console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 400) : ''); } else console.log('  ✓', msg); };
const jar = new Map();
const call = async (method, path, body) => {
  const cookie = [...jar].map(([k, v]) => k + '=' + v).join('; ');
  const r = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', 'x-ordovia': '1', ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  for (const sc of r.headers.getSetCookie()) { const [kv] = sc.split(';'); const i = kv.indexOf('='); const k = kv.slice(0, i), v = kv.slice(i + 1); if (!v) jar.delete(k); else jar.set(k, v); }
  const text = await r.text(); let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: r.status, data };
};
const get = (p) => call('GET', p), post = (p, b) => call('POST', p, b), put = (p, b) => call('PUT', p, b);
const run = Date.now().toString(36);
let r;
const F = (key, label, type = 'text', x = {}) => ({ key, label, type, ...x });

r = await post('/api/setup', { company: 'Revisie BV', name: 'Rev', email: `rev.${run}@rev.test`, password: 'password123', lang: 'en' }); ok(r.status === 200, 'a company signs up');
r = await post('/api/admin/areas', { name: 'HR' }); const area = r.data.id;
const me = (await get('/api/meta')).data.people[0];
r = await post('/api/admin/forms', { name: 'Leave', area_id: area }); const fid = r.data.id;
r = await get('/api/admin/forms/' + fid); const base = r.data.form; ok(base.version === 1, 'a new form is version 1', base.version);
const v1 = [F('days', 'Days', 'number', { required: true }), F('boss', 'Boss', 'person'), F('reason', 'Reason', 'textarea')];
r = await put('/api/admin/forms/' + fid, { ...base, fields: v1, status: 'active', note: 'First fields' }); ok(r.status === 200 && r.data.version === 2 && r.data.changes.length === 3, 'adding fields makes version 2 and says what changed', r.data);
r = await post('/api/admin/forms', { name: 'Decision', area_id: area }); const did = r.data.id; r = await get('/api/admin/forms/' + did);
r = await put('/api/admin/forms/' + did, { ...r.data.form, fields: [F('decision', 'Decision', 'radio', { options: ['Approve', 'Reject'], required: true })], status: 'active' }); ok(r.status === 200, 'a decision form');
const graph = {
  nodes: [{ id: 's', type: 'start', name: 'Start', formId: fid, title: '"Leave " & days' }, { id: 'd', type: 'decision', name: 'More than 3 days?' },
    { id: 't', type: 'task', name: 'Approve', formId: did, assignee: { type: 'field', field: 'boss' } }, { id: 'e', type: 'end', name: 'Done' }],
  edges: [{ id: '1', from: 's', to: 'd' }, { id: '2', from: 'd', to: 't', condition: 'days > 3' }, { id: '3', from: 'd', to: 'e' }, { id: '4', from: 't', to: 'e' }],
};
r = await post('/api/admin/flows', { name: 'Leave request', area_id: area }); const flow = r.data.id;
r = await put('/api/admin/flows/' + flow, { name: 'Leave request', description: '', graph, doc: {}, status: 'active', note: 'First version' }); ok(r.status === 200 && r.data.status === 'active', 'the process goes live', r.data);
ok(r.data.changes.some(x => /Step “Approve” added/.test(x)), 'its revision says what changed', r.data.changes);

console.log('a case starts and keeps its form version');
r = await post('/api/flows/' + flow + '/start', { data: { days: 5, boss: me.id } }); ok(r.status === 200 && r.data.taskId, 'a case starts and waits for the approval', r.data);
const iid = r.data.instanceId, taskId = r.data.taskId;
r = await get('/api/admin/forms/' + did); const decisionForm = r.data.form;
r = await put('/api/admin/forms/' + did, { ...decisionForm, fields: [F('decision', 'Decision', 'radio', { options: ['Approve', 'Reject', 'Ask more'], required: true }), F('remarks', 'Remarks', 'textarea', { required: true })] }); ok(r.status === 200 && r.data.version === 3, 'the decision form changes while the case runs (version 3)', r.data);
r = await get('/api/tasks/' + taskId); ok(r.data.form && r.data.form.version === 2 && r.data.form.fields.length === 1, 'the running case still shows the form as it was (version 2, one field)', r.data.form && r.data.form.fields.map(f => f.key));
r = await post('/api/tasks/' + taskId + '/complete', { data: { decision: 'Approve' } }); ok(r.status === 200, 'and can be completed without the new required field', r.data);
r = await post('/api/flows/' + flow + '/start', { data: { days: 5, boss: me.id } }); const t2 = r.data.taskId;
r = await get('/api/tasks/' + t2); ok(r.data.form.version === 3 && r.data.form.fields.length === 2, 'a new case gets the new version', r.data.form.version);
r = await post('/api/tasks/' + t2 + '/complete', { data: { decision: 'Approve' } }); ok(r.status === 422, 'where the new rule applies', r.data);
r = await post('/api/tasks/' + t2 + '/complete', { data: { decision: 'Approve', remarks: 'fine' } }); ok(r.status === 200, 'and works with it');
r = await get('/api/admin/forms/' + did + '/versions'); ok(r.data.current === 3 && r.data.versions.length === 3, 'the form has three versions', r.data.versions.map(v => v.version));
ok(r.data.versions[0].changes.some(x => /Remarks” added/.test(x)) && r.data.versions.find(v => v.version === 2).records === 1, 'with what changed, and how many filled-in forms were made with each', r.data.versions.map(v => [v.version, v.records]));

console.log('a change that would break a process is refused');
r = await get('/api/admin/forms/' + fid); const leave = r.data.form;
r = await put('/api/admin/forms/' + fid, { ...leave, fields: leave.fields.filter(f => f.key !== 'days') }); ok(r.status === 409 && /Leave request/.test(r.data.error) && /days/.test(r.data.error), 'removing the field “days” (a rule reads it) is refused, naming the process', r.data);
ok(r.data.impact && r.data.impact[0].name === 'Leave request', 'with the list of processes it would break');
r = await put('/api/admin/forms/' + fid, { ...leave, fields: leave.fields.filter(f => f.key !== 'boss') }); ok(r.status === 409 && /boss/.test(r.data.error), 'removing the person field that decides who does a step is refused too', r.data.error);
r = await put('/api/admin/forms/' + fid, { ...leave, fields: leave.fields.filter(f => f.key !== 'reason') }); ok(r.status === 200 && r.data.changes.some(x => /Reason” removed/.test(x)), 'removing a field nothing needs is fine', r.data);
r = await get('/api/admin/forms/' + fid); ok(r.data.form.retired.some(x => x.key === 'reason'), 'and it stays known as a retired field');
r = await post('/api/admin/sql', { sql: 'SELECT * FROM form_leave' }); ok(r.status === 200 && r.data.columns.includes('reason') && r.data.columns.includes('days'), 'so the SQL view keeps its column (dashboards keep working)', r.data.columns);

console.log('restore an earlier version');
r = await post('/api/admin/forms/' + fid + '/restore', { version: 2 }); ok(r.status === 200 && r.data.changes.some(x => /Reason” added/.test(x)), 'version 2 can be restored (as a new version)', r.data);
r = await get('/api/admin/forms/' + fid); ok(r.data.form.fields.some(f => f.key === 'reason') && r.data.form.fields.find(f => f.key === 'days').type === 'number', 'the old fields are back', r.data.form.fields.map(f => f.key));
ok(!r.data.form.retired.some(x => x.key === 'reason'), 'and no longer retired');

console.log('data is protected');
r = await post('/api/flows/' + flow + '/start', { data: { days: 2, boss: me.id } }); ok(r.status === 200, 'there are filled-in leave forms now');
r = await get('/api/admin/forms/' + fid); const l2 = r.data.form;
r = await put('/api/admin/forms/' + fid, { ...l2, fields: l2.fields.map(f => (f.key === 'days' ? { ...f, type: 'text' } : f)) }); ok(r.status === 200, 'number to text is safe');
r = await get('/api/admin/forms/' + fid); const l3 = r.data.form;
r = await put('/api/admin/forms/' + fid, { ...l3, fields: l3.fields.map(f => (f.key === 'days' ? { ...f, type: 'date' } : f)) }); ok(r.status === 409 && /filled-in form/.test(r.data.error), 'text to date is refused because there is data', r.data.error);

console.log('processes: what changed, and who changed it');
const g2 = JSON.parse(JSON.stringify(graph)); g2.nodes.find(x => x.id === 't').name = 'Manager approval'; g2.nodes.push({ id: 'p', type: 'task', name: 'Inform HR', formId: did, assignee: { type: 'initiator' } }); g2.edges = g2.edges.filter(e => e.id !== '4').concat([{ id: '5', from: 't', to: 'p' }, { id: '6', from: 'p', to: 'e' }]);
r = await put('/api/admin/flows/' + flow, { name: 'Leave request', description: '', graph: g2, doc: {}, status: 'active', note: 'HR must be told' }); ok(r.status === 200 && r.data.version === 3, 'a changed process is a new version', r.data.version);
ok(r.data.changes.includes('Step “Inform HR” added') && r.data.changes.includes('Step “Approve” renamed to “Manager approval”'), 'with a list of what changed', r.data.changes);
r = await get('/api/admin/flows/' + flow + '/versions'); ok(r.data[0].note === 'HR must be told' && r.data[0].changes.length >= 3 && r.data[1].note === 'First version', 'the history shows the notes and changes', r.data.map(v => [v.version, v.note]));
r = await get('/api/handbook/' + flow); ok(Array.isArray(r.data.revisions) && r.data.revisions[0].version === 3 && r.data.revisions[0].changes.length > 0, 'the process page can show its revisions to everybody', r.data.revisions && r.data.revisions.length);
const g3 = JSON.parse(JSON.stringify(g2)); g3.edges.find(e => e.id === '2').condition = 'weeks > 1';
r = await put('/api/admin/flows/' + flow, { name: 'Leave request', description: '', graph: g3, doc: {}, status: 'active' }); ok(r.status === 200 && r.data.status === 'draft' && r.data.issues.some(x => /weeks/.test(x)), 'a process that uses a field nobody has goes back to draft', r.data.issues);
r = await post('/api/flows/' + flow + '/start', { data: { days: 5, boss: me.id } }); ok(r.status === 409 || r.status === 400, 'and is not started by accident', r.status);

console.log(failed ? `\n${failed} of ${n} checks FAILED` : `\nall ${n} checks passed`);
process.exit(failed ? 1 : 0);
