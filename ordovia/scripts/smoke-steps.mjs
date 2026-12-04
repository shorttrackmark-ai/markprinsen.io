// Steps ask some fields of a form; one filled-in form grows through the case; each step decides who may see what it collects.
// Local server with --var DATA_REGION:local :  BASE=http://127.0.0.1:8787 node scripts/smoke-steps.mjs
const BASE = process.env.BASE || 'http://127.0.0.1:8787';
if (!/localhost|127\.0\.0\.1/.test(BASE) && process.env.I_KNOW !== '1') { console.error('Refusing to run against', BASE); process.exit(2); }
let n = 0, failed = 0;
const ok = (cond, msg, extra) => { n++; if (!cond) { failed++; console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 400) : ''); } else console.log('  ✓', msg); };
const browser = () => {
  const jar = new Map();
  const call = async (method, path, body) => {
    const cookie = [...jar].map(([k, v]) => k + '=' + v).join('; ');
    const r = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', 'x-ordovia': '1', ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    for (const sc of r.headers.getSetCookie()) { const [kv] = sc.split(';'); const i = kv.indexOf('='); const k = kv.slice(0, i), v = kv.slice(i + 1); if (!v) jar.delete(k); else jar.set(k, v); }
    const text = await r.text(); let data; try { data = JSON.parse(text); } catch { data = text; }
    return { status: r.status, data };
  };
  return { get: (p) => call('GET', p), post: (p, b) => call('POST', p, b), put: (p, b) => call('PUT', p, b) };
};
const run = Date.now().toString(36);
const A = browser(), M = browser(), F = browser(), E = browser(); let r;
const Fd = (key, label, type = 'text', x = {}) => ({ key, label, type, ...x });

r = await A.post('/api/setup', { company: 'Stappen BV', name: 'Ada', email: `ada.${run}@st.test`, password: 'password123', lang: 'en' }); ok(r.status === 200, 'a company signs up');
r = await A.post('/api/admin/areas', { name: 'HR' }); const area = r.data.id;
r = await A.post('/api/admin/tags', { category: 'Function', value: 'Manager' }); r = await A.post('/api/admin/tags', { category: 'Function', value: 'Finance' });
const tags = (await A.get('/api/meta')).data.tags, tManager = tags.find(t => t.value === 'Manager').id, tFinance = tags.find(t => t.value === 'Finance').id;
const mk = async (name, email, tagIds) => (await A.post('/api/admin/people', { name, email, password: 'password123', is_admin: false, active: true, tagIds })).data.id;
const manager = await mk('Mia Manager', `mia.${run}@st.test`, [tManager]), finance = await mk('Fin Finance', `fin.${run}@st.test`, [tFinance]), emp = await mk('Eva Employee', `eva.${run}@st.test`, []);
await M.post('/api/login', { email: `mia.${run}@st.test`, password: 'password123' }); await F.post('/api/login', { email: `fin.${run}@st.test`, password: 'password123' }); await E.post('/api/login', { email: `eva.${run}@st.test`, password: 'password123' });

r = await A.post('/api/admin/forms', { name: 'Expense', area_id: area }); const fid = r.data.id; r = await A.get('/api/admin/forms/' + fid);
const fields = [Fd('item', 'What', 'text', { required: true }), Fd('amount', 'Amount', 'number', { required: true }), Fd('judgement', 'Manager judgement', 'textarea', { required: true }), Fd('iban', 'Bank account', 'text', { required: true }), Fd('paid_on', 'Paid on', 'date')];
r = await A.put('/api/admin/forms/' + fid, { ...r.data.form, fields, checks: [{ rule: 'amount < 1000 or LEN(judgement) > 0', message: 'Large amounts need a judgement.' }], status: 'active' }); ok(r.status === 200, 'one Expense form with fields for three different people');
const graph = () => ({
  nodes: [{ id: 's', type: 'start', name: 'Start', formId: fid, fields: ['item', 'amount'], title: '"Expense " & item' },
    { id: 'm', type: 'task', name: 'Manager judges', formId: fid, fields: ['judgement'], assignee: { type: 'tags', tagIds: [tManager] }, visibleTo: { type: 'tags', tagIds: [tManager, tFinance].slice(0, 1) } },
    { id: 'f', type: 'task', name: 'Finance pays', formId: fid, fields: ['iban', 'paid_on'], assignee: { type: 'tags', tagIds: [tFinance] }, visibleTo: { type: 'doer' } },
    { id: 'e', type: 'end', name: 'Paid' }],
  edges: [{ id: '1', from: 's', to: 'm' }, { id: '2', from: 'm', to: 'f' }, { id: '3', from: 'f', to: 'e' }],
});
r = await A.post('/api/admin/flows', { name: 'Expense claim', area_id: area }); const flow = r.data.id;
let g = graph();
const save = (graphObj) => A.put('/api/admin/flows/' + flow, { name: 'Expense claim', description: '', graph: graphObj, doc: {}, status: 'active' });
const edit = (id, patch) => ({ ...g, nodes: g.nodes.map(x => (x.id === id ? { ...x, ...patch } : x)) });
console.log('the process check');
r = await save(edit('f', { fields: ['iban', 'nope'] })); ok(r.status === 400 && r.data.issues.some(x => /asks for the field “nope”/.test(x)), 'a step that asks a field the form does not have is a problem', r.data.issues);
r = await save(edit('f', { fields: ['paid_on'] })); ok(r.status === 400 && r.data.issues.some(x => /“Bank account”.*required, but no step/.test(x)), 'a required field that no step asks for is a problem', r.data.issues);
r = await save(edit('f', { visibleTo: { type: 'tags', tagIds: [] } })); ok(r.status === 400 && r.data.issues.some(x => /choose the tags of the people/.test(x)), 'visibility by tags without tags is a problem', r.data.issues);
r = await save(g); ok(r.status === 200 && r.data.status === 'active' && r.data.issues.length === 0, 'the process with a request and two steps goes live', r.data.issues);

console.log('a case: the form grows step by step');
r = await E.post('/api/flows/' + flow + '/start', { data: { item: 'Laptop', amount: 1500 } }); ok(r.status === 200, 'Eva starts the request (item and amount)', r.data);
const iid = r.data.instanceId;
r = await M.get('/api/home'); const mt = r.data.tasks.find(t => t.instance_id === iid); ok(mt && mt.name === 'Manager judges', 'the manager gets the first step');
r = await M.get('/api/tasks/' + mt.id); ok(r.data.form.fields.map(f => f.key).join() === 'judgement' && r.data.form.partial === true, 'which asks ONE field of the form', r.data.form.fields.map(f => f.key));
ok(r.data.previous.some(p => p.data.item === 'Laptop'), 'and shows what was entered before');
r = await M.post('/api/tasks/' + mt.id + '/complete', { data: { judgement: '' } }); ok(r.status === 422, 'the field it asks is required');
r = await M.post('/api/tasks/' + mt.id + '/complete', { data: { judgement: 'Needed for work', iban: 'ignored', amount: 1 } }); ok(r.status === 200, 'the manager completes it');
r = await F.get('/api/home'); const ft = r.data.tasks.find(t => t.instance_id === iid); ok(ft && ft.name === 'Finance pays', 'Finance gets the next step');
r = await F.get('/api/tasks/' + ft.id); ok(r.data.form.fields.map(f => f.key).join() === 'iban,paid_on', 'which asks two other fields', r.data.form.fields.map(f => f.key));
ok(!r.data.previous.some(p => p.data.judgement), 'Finance does not see the manager judgement (the manager step is visible to the Manager tag only)', r.data.previous.map(p => p.task_name));
ok(r.data.previous.some(p => p.data.item === 'Laptop'), 'but does see the request');
r = await F.post('/api/tasks/' + ft.id + '/complete', { data: { iban: 'NL00BANK0123456789', paid_on: '2026-12-05' } }); ok(r.status === 200, 'Finance completes it');
r = await A.get('/api/instances/' + iid); ok(r.data.instance.status === 'done' && r.data.vars.expense.judgement === 'Needed for work' && r.data.vars.expense.iban === 'NL00BANK0123456789', 'the case is done, and its data holds the fields of all steps', r.data.vars.expense);
r = await A.post('/api/admin/sql', { sql: 'SELECT COUNT(*) AS n, MAX(judgement) AS j, MAX(iban) AS i FROM form_expense' }); ok(r.data.values[0][0] === 1 && r.data.values[0][1] === 'Needed for work' && /NL00/.test(r.data.values[0][2]), 'and the filled-in Expense form is ONE row for the case, with all fields', r.data.values);

console.log('who sees what in the case file');
const names = async (who) => (await who.get('/api/instances/' + iid)).data.submissions.map(s => s.task_name).join(' | ');
ok(/Manager judges/.test(await names(A)) && /Finance pays/.test(await names(A)), 'an administrator sees every step', await names(A));
ok(/Manager judges/.test(await names(M)) && !/Finance pays/.test(await names(M)), 'the manager sees their own step and not the finance step (doer only)', await names(M));
ok(/Finance pays/.test(await names(F)) && !/Manager judges/.test(await names(F)), 'finance sees their step and not the manager step', await names(F));
const emps = await names(E); ok(/Request/.test(emps) && !/Manager judges/.test(emps) && !/Finance pays/.test(emps), 'the employee sees the request only', emps);
r = await E.get('/api/instances/' + iid); ok(JSON.stringify(r.data.vars) === '{}', 'raw case data is for administrators and the process owner only', r.data.vars);
r = await A.get('/api/instances/' + iid); ok(r.data.submissions.find(s => s.task_name === 'Manager judges').data.judgement === 'Needed for work' && !('iban' in r.data.submissions.find(s => s.task_name === 'Manager judges').data), 'each step shows only what it collected', r.data.submissions.map(s => Object.keys(s.data)));

console.log('a rule across fields waits until everything it reads is known');
r = await E.post('/api/flows/' + flow + '/start', { data: { item: 'Chair', amount: 2000 } }); const iid2 = r.data.instanceId;
r = await M.get('/api/home'); const mt2 = r.data.tasks.find(t => t.instance_id === iid2);
r = await M.post('/api/tasks/' + mt2.id + '/complete', { data: { judgement: 'x' } }); ok(r.status === 200, 'the manager step (amount known from the request, judgement given) passes the check');

console.log('test mode: walk through without saving anything');
const test = (body) => A.post('/api/admin/flows/' + flow + '/test', { graph: g, ...body });
const cases0 = (await A.get('/api/instances')).data.length;
r = await test({ initiatorId: emp }); ok(r.status === 200 && r.data.stage === 'start' && r.data.form.fields.map(f => f.key).join() === 'item,amount', 'the test starts with the request form (item and amount)', r.data.stage);
r = await test({ initiatorId: emp, startData: { item: 'Test chair', amount: 2000 } }); ok(r.data.stage === 'open' && r.data.open.name === 'Manager judges' && r.data.open.people.map(p => p.id).join() === String(manager), 'after the request the manager step is open, and only the manager would get it', r.data.open && r.data.open.people);
r = await test({ initiatorId: emp, startData: { item: 'Test chair', amount: 2000 }, viewAs: manager }); ok(r.data.open.canDo === true && r.data.open.form.fields.map(f => f.key).join() === 'judgement', 'looking as the manager: they can do it, and see one field', r.data.open.form.fields.map(f => f.key));
r = await test({ initiatorId: emp, startData: { item: 'Test chair', amount: 2000 }, viewAs: finance }); ok(r.data.open.canDo === false, 'looking as finance: not their task');
r = await test({ initiatorId: emp, startData: { item: 'Test chair', amount: 2000 }, steps: [{ actorId: manager, data: { judgement: '' } }] }); ok(r.data.stage === 'step' && r.data.index === 0 && Object.keys(r.data.errors).length, 'an invalid step is reported with its errors', r.data.errors);
const steps = [{ actorId: manager, data: { judgement: 'Fine' } }];
r = await test({ initiatorId: emp, startData: { item: 'Test chair', amount: 2000 }, steps, viewAs: finance }); ok(r.data.stage === 'open' && r.data.open.name === 'Finance pays' && r.data.open.canDo, 'after the manager step it is finance who has the next step', r.data.open && r.data.open.name);
ok(!r.data.entries.some(e => e.data.judgement) && r.data.hiddenSteps === 1, 'and finance does not see the manager judgement (one step hidden)', r.data.entries.map(e => e.name));
r = await test({ initiatorId: emp, startData: { item: 'Test chair', amount: 2000 }, steps, viewAs: manager }); ok(r.data.entries.some(e => e.data.judgement === 'Fine'), 'the manager sees their own judgement');
r = await test({ initiatorId: emp, startData: { item: 'Test chair', amount: 2000 }, steps: [...steps, { actorId: finance, data: { iban: 'NL00BANK0123456789' } }] }); ok(r.data.stage === 'done' && r.data.outcome === 'Paid' && r.data.log.some(x => /completed by Fin Finance/.test(x)), 'the whole route ends in “Paid”, with a log', r.data.log);
r = await test({ initiatorId: emp, startData: { item: 'X', amount: 1 }, graph: { ...g, nodes: g.nodes.map(x => (x.id === 'f' ? { ...x, fields: ['iban', 'ghost'] } : x)) } }); ok(r.data.issues.some(x => /ghost/.test(x)), 'it tests what is on screen: an unsaved mistake shows up as an issue', r.data.issues);
ok((await A.get('/api/instances')).data.length === cases0 && (await A.get('/api/home')).data.tasks.length >= 0, 'and nothing was saved: no new case', cases0);
r = await E.post('/api/admin/flows/' + flow + '/test', { graph: g }); ok(r.status === 403, 'test mode is for administrators');

console.log(failed ? `\n${failed} of ${n} checks FAILED` : `\nall ${n} checks passed`);
process.exit(failed ? 1 : 0);
