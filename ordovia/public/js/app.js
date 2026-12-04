/* Ordovia app: shell, pages and boot. */
(function () {
  'use strict';
  const FB = window.FB;
  const { esc, $, $$, el, fmtDate, richText, toast, modal, table, download, toCSV } = FB.ui;
  const P = FB.pages;
  const api = FB.api;

  // ---------------- shell ----------------
  const healthBadge = () => { const h = FB.state.health; return h && (h.counts.error + h.counts.warn) ? String(h.counts.error + h.counts.warn) : ''; };
  FB.shell = function (path) {
    const u = FB.state.user, m = FB.state.meta || {};
    const link = (href, icon, label, prefix, badge) => {
      const active = path === href.slice(1) || (prefix && prefix.split('|').some(p => path.startsWith(p)));
      return `<a href="${href}" class="nav-link ${active ? 'active' : ''}"><span class="ico">${icon}</span><span>${label}</span>${badge ? `<b class="badge">${badge}</b>` : ''}</a>`;
    };
    const inMore = ['/admin/api', '/admin/activity', '/admin/sql'].some(p => path.startsWith(p));
    $('#nav').innerHTML = `<div class="nav-group">
      ${link('#/', '▤', 'My tasks', null, m.openTasks)}
      ${link('#/processes', '⟳', 'Processes', '/processes|/handbook|/cases|/admin/flows|/admin/templates|/admin/ai')}
      ${link('#/data', '▦', 'Data', '/data|/objects')}
      ${link('#/documents', '❏', 'Files', '/documents')}
      ${link('#/dashboards', '▣', 'Dashboard', '/dashboards')}</div>
      ${FB.isAdmin() ? `<div class="nav-title">Management</div><div class="nav-group">
      ${link('#/admin/forms', '☰', 'Forms', '/admin/forms')}
      ${link('#/admin/areas', '◫', 'Departments', '/admin/areas|/areas|/area/')}
      ${link('#/admin/people', '☺', 'People &amp; roles', '/admin/people')}
      ${link('#/admin/health', '✚', 'Health', '/admin/health', healthBadge())}
      ${link('#/admin/settings', '⚙', 'Settings', '/admin/settings')}
      ${FB.state.settings.billing ? link('#/admin/billing', '€', 'Plan &amp; billing', '/admin/billing') : ''}
      <details class="nav-more" ${inMore ? 'open' : ''}><summary>More</summary>
      ${link('#/admin/api', '⇌', 'API & web forms', '/admin/api')}
      ${link('#/admin/activity', '☷', 'Activity', '/admin/activity')}
      ${link('#/admin/sql', '⌘', 'SQL console')}</details></div>` : ''}`;
    if (FB.isAdmin() && FB.loadHealthCount) FB.loadHealthCount();
    $('#who').innerHTML = `<a class="who-link" href="#/me" title="What Ordovia knows about you"><span class="avatar">${esc(u.name.split(' ').map(s => s[0]).slice(0, 2).join(''))}</span><span class="who-name">${esc(u.name)}</span></a>`;
    const dc = $('#demoCtl');
    if (dc && FB.state.settings.demoSite) {
      dc.innerHTML = `<span class="demo-pill" title="The example resets every night and sends nothing anywhere">Example</span><select id="demoWho" aria-label="Look through someone else's eyes">${PERSONAS.map(([k, l]) => `<option value="${k}" ${(k === 'admin' ? 'demo@example.com' : k + '@example.com') === u.email ? 'selected' : ''}>${esc(l.split(' – ')[0])}</option>`).join('')}</select><button class="btn small ghost" id="demoReset" title="Throw away all changes and start fresh">Reset</button><button class="btn small" id="demoLeave" title="Back to your own workspace">Exit example</button>`;
      $('#demoLeave').onclick = async () => { try { await api.post('/demo/leave'); location.hash = '#/'; location.reload(); } catch (err) { toast(err.message, 'error'); } };
      $('#demoWho').onchange = (e) => enterDemo(e.target.value);
      $('#demoReset').onclick = async () => { if (!confirm('Reset the example to its starting state?')) return; try { await api.post('/demo/reset'); await enterDemo('admin'); toast('The example is fresh again', 'ok'); } catch (err) { toast(err.message, 'error'); } };
    }
    $('#brandName').textContent = FB.state.settings.company && FB.state.settings.company !== 'Ordovia' ? FB.state.settings.company : 'Ordovia';
  };
  FB.refreshBadge = () => refreshBadge();
  const refreshBadge = async () => { try { await FB.loadMeta(); FB.shell((location.hash || '#/').slice(1).split('?')[0] || '/'); } catch (e) { /* ignore */ } };

  // ---------------- setup & login ----------------
  const PERSONAS = [['admin', 'Admin – builds processes, forms and dashboards'], ['anna', 'Anna – Manager, Sales'], ['bram', 'Bram – Employee, Sales'], ['carla', 'Carla – Employee, Operations'], ['daan', 'Daan – Manager, Operations'], ['eva', 'Eva – Finance']];
  const enterDemo = async (as) => { try { await api.post('/demo/enter', { as }); await FB.loadMeta(); location.hash = '#/'; FB.render(); } catch (err) { toast(err.message, 'error'); } };
  FB.enterDemo = enterDemo;
  const exampleButton = () => (FB.state.settings.canTryExample ? '<button type="button" class="btn block example-btn" data-example>▶ Try the example – no login needed</button>' : '');
  const wireExample = (root) => { const b = $('[data-example]', root); if (b) b.onclick = async () => { b.disabled = true; b.textContent = 'Preparing the example…'; try { await api.post('/demo/enter', { as: 'admin' }); location.hash = '#/'; location.reload(); } catch (err) { toast(err.message, 'error'); b.disabled = false; b.textContent = '▶ Try the example – no login needed'; } }; };
  P.login = function (main) {
    // entrances from the website: #/signup opens the sign-up form, #/try opens the example at once
    if (location.hash === '#/try') { main.innerHTML = '<div class="login-wrap"><div class="card login"><p class="muted">Preparing the example…</p></div></div>'; enterDemo('admin'); return; }
    if (location.hash === '#/signup' && !FB.state.settings.demoSite) return P.setup(main);
    if (FB.state.settings.demoSite) {
      main.innerHTML = `<div class="login-wrap"><div class="card login"><div class="brand big"><span class="logo-mark">◆</span> Ordovia – example</div>
        <p class="muted">A small company with people, forms, three processes and a dashboard. Click around, start a process, approve a task – the example resets every night and sends nothing anywhere.</p>
        <button class="btn primary block" id="demoGo">Enter the example</button>
        <p class="small muted">Or look through someone else's eyes:</p>${PERSONAS.slice(1).map(([k, l]) => `<button type="button" class="chip" data-as="${k}">${esc(l)}</button>`).join('')}</div></div>`;
      $('#demoGo', main).onclick = (e) => { e.target.disabled = true; e.target.textContent = 'Preparing the example…'; enterDemo('admin'); };
      $$('[data-as]', main).forEach(b => b.onclick = () => { b.disabled = true; enterDemo(b.dataset.as); });
      return;
    }
    if (FB.state.setup) return P.setup(main);
    main.innerHTML = `<div class="login-wrap"><form class="card login" id="loginForm">
      <div class="brand big"><span class="logo-mark">◆</span> ${esc(FB.state.settings.company || 'Ordovia')}</div>
      <p class="muted">Processes, forms, handbook and dashboards – all linked.</p>
      <label>E-mail<input name="email" type="email" autocomplete="username" required></label>
      <label>Password<input name="password" type="password" autocomplete="current-password" required></label>
      <button class="btn primary block">Sign in</button>
      ${FB.msButton('/api/ms/start?mode=login', 'Sign in with Microsoft')}
      <p class="small muted center"><a href="#" id="forgot">Forgot your password?</a></p>
      <p class="small muted center">New here? <a href="#" id="newCo">Create your company</a> – free for 14 days.</p>
      ${exampleButton()}
      ${FB.langSwitchHtml()}
      ${FB.legalLinks()}
      ${FB.state.settings.demo ? `<div class="demo-users"><p class="small muted">Demo colleagues (password <code>demo1234</code>):</p>
        ${[['anna', 'Anna – Manager, Sales'], ['bram', 'Bram – Employee, Sales'], ['carla', 'Carla – Employee, Operations'], ['daan', 'Daan – Manager, Operations'], ['eva', 'Eva – Finance']]
          .map(([k, l]) => `<button type="button" class="chip" data-email="${k}@example.com">${esc(l)}</button>`).join('')}</div>` : ''}
    </form></div>`;
    wireExample(main); FB.wireLang(main);
    $('#newCo', main).onclick = (e) => { e.preventDefault(); P.setup(main); };
    $('#forgot', main).onclick = (e) => { e.preventDefault(); FB.forgotPassword(); };
    const f = $('#loginForm');
    $$('[data-email]', f).forEach(b => b.onclick = () => { f.email.value = b.dataset.email; f.password.value = 'demo1234'; f.requestSubmit(); });
    f.onsubmit = async (e) => {
      e.preventDefault();
      try { await api.post('/login', { email: f.email.value, password: f.password.value }); await FB.loadMeta(); location.hash = '#/'; FB.render(); }
      catch (err) { toast(err.message, 'error'); }
    };
  };

  P.setup = function (main) {
    main.innerHTML = `<div class="login-wrap"><form class="card login" id="setupForm">
      <div class="brand big"><span class="logo-mark">◆</span> Welcome to Ordovia</div>
      <p class="muted">Create your workspace and the first administrator.</p>
      <label>Company name<input name="company" required placeholder="Acme BV"></label>
      <label>Your name<input name="name" required autocomplete="name"></label>
      <label>E-mail<input name="email" type="email" required autocomplete="username"></label>
      <label>Password <small class="muted">(at least 8 characters)</small><input name="password" type="password" minlength="8" required autocomplete="new-password"></label>
      <label class="check"><input type="checkbox" name="demo"><span>Add the example company (colleagues, forms, processes, dashboard) so I can explore – leave unticked for a clean start</span></label>
      <p class="small muted" data-notranslate>${FB.i18n.lang === 'nl' ? 'Door een bedrijf aan te maken ga je akkoord met de <a href="/legal/terms.nl.html" target="_blank" rel="noopener">voorwaarden</a> en de <a href="/legal/privacy.nl.html" target="_blank" rel="noopener">privacyverklaring</a>.' : 'By creating a company you agree to the <a href="/legal/terms.en.html" target="_blank" rel="noopener">terms</a> and the <a href="/legal/privacy.en.html" target="_blank" rel="noopener">privacy statement</a>.'}</p>
      <button class="btn primary block">Create workspace</button>
      <p class="small muted center">Already have an account? <a href="#" id="haveCo">Sign in</a></p>${exampleButton()}${FB.langSwitchHtml()}${FB.legalLinks()}</form></div>`;
    wireExample(main); FB.wireLang(main);
    $('#haveCo', main).onclick = (e) => { e.preventDefault(); FB.state.setup = false; P.login(main); };
    const f = $('#setupForm');
    f.onsubmit = async (e) => {
      e.preventDefault();
      const btn = $('button', f); btn.disabled = true; btn.textContent = 'Setting up…';
      try {
        await api.post('/setup', { company: f.company.value, name: f.name.value, email: f.email.value, password: f.password.value, demo: f.demo.checked, lang: FB.i18n.lang });
        await boot();
      } catch (err) { toast(err.message, 'error'); btn.disabled = false; btn.textContent = 'Create workspace'; }
    };
  };

  /** "due in 2 days", "due today", "overdue 3 days" – what a person needs to know, not a timestamp. */
  const dueText = (iso) => {
    if (!iso) return '';
    const d = Math.round((Date.parse(String(iso).replace(' ', 'T') + 'Z') - Date.now()) / 86400000);
    return d < 0 ? `overdue ${-d} day${d === -1 ? '' : 's'}` : d === 0 ? 'due today' : `due in ${d} day${d === 1 ? '' : 's'}`;
  };
  FB.dueText = dueText;

  /** "I'm away until…, my deputy covers my tasks." Tasks that would go to me also go to the deputy until that date. */
  FB.awayModal = () => {
    const u = FB.state.user, others = FB.state.meta.people.filter(p => p.id !== u.id);
    const away = !!(u.away_until && u.away_until >= new Date().toISOString().slice(0, 10));
    const m = modal("I'm away", `<form id="awf"><p class="muted small">While you are away, your deputy receives the tasks that would go to you, including the ones already waiting.</p>
      <label>Away until<input type="date" name="until" value="${esc(away ? u.away_until : '')}"></label>
      <label>Deputy<select name="dep"><option value="">– choose –</option>${others.map(p => `<option value="${p.id}" ${p.id === u.deputy_id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
      <div class="form-actions">${away ? '<button type="button" class="btn ghost" id="awBack">I\'m back</button>' : ''}<button class="btn primary">Save</button></div></form>`);
    const save = async (body) => { try { await api.put('/me/away', body); const s = await api.get('/session'); FB.state.user = s.user; await FB.loadMeta(); m.close(); toast(body.away_until ? 'Saved' : 'Welcome back', 'ok'); FB.render(); } catch (err) { toast(err.message, 'error'); } };
    $('#awf', m.root).onsubmit = (e) => { e.preventDefault(); save({ away_until: e.target.until.value || null, deputy_id: e.target.dep.value ? Number(e.target.dep.value) : null }); };
    const back = $('#awBack', m.root); if (back) back.onclick = () => save({ away_until: null, deputy_id: null });
  };

  // ---------------- my tasks ----------------
  FB.route('/', async (main) => {
    const u = FB.state.user;
    const h = await api.get('/home');
    const today = new Date().toISOString().slice(0, 10), away = !!(u.away_until && u.away_until >= today), deputy = away ? ((FB.state.meta.people.find(p => p.id === u.deputy_id) || {}).name || 'your deputy') : '';
    const late = h.tasks.filter(t => t.overdue).length;
    main.innerHTML = `<div class="page"><div class="page-head"><div><h1>Hi ${esc(u.name.split(' ')[0])}</h1>
      <p class="muted">${h.tasks.length ? `You have <b>${h.tasks.length}</b> task${h.tasks.length === 1 ? '' : 's'} waiting${late ? `, <span class="danger-text">${late} overdue</span>` : ''}.` : 'Nothing is waiting for you.'}</p>${away ? `<p class="small away-note">You are marked as away until <b>${esc(u.away_until)}</b>. ${esc(deputy)} covers your tasks.</p>` : ''}</div><div class="actions"><button class="btn small" id="awayBtn">${away ? 'Change absence' : 'I\'m away…'}</button></div></div>
      ${FB.isAdmin() && !h.flows.length ? '<div id="firstProc"></div>' : ''}
      ${FB.isAdmin() && !h.flows.length && !h.tasks.length ? '' : `<section><h2>Your tasks <span class="count">${h.tasks.length}</span></h2>
      ${h.tasks.length ? `<div class="task-list">${h.tasks.map(t => `<a class="card task-row ${t.overdue ? 'overdue' : ''}" href="#/task/${t.id}">
        <div><b>${esc(t.name)}</b>${t.escalated ? ' <span class="status s-stuck">overdue – handed to you</span>' : ''}<div class="muted small">${esc(t.process)}</div></div>
        <div class="right small">${t.due_at ? `<span class="${t.overdue ? 'danger-text' : 'muted'}">${esc(dueText(t.due_at))}</span>` : `<span class="muted">${esc(fmtDate(t.created_at))}</span>`}</div></a>`).join('')}</div>`
        : '<div class="empty-state card"><p>All done. New tasks show up here the moment a process needs you.</p></div>'}</section>
      <section><h2>Start a process</h2>${h.flows.length > 6 ? '<div class="filters"><input type="search" id="stQ" placeholder="Find a process…"></div>' : ''}<div id="stList"></div></section>
      <section><h2>Your recent cases</h2><div id="mineList"></div></section>`}</div>`;
    const drawStart = (q) => {
      if (!$('#stList', main)) return;
      const shown = h.flows.filter(f => !q || (f.name + ' ' + (f.description || '')).toLowerCase().includes(q.toLowerCase()));
      $('#stList', main).innerHTML = FB.org.group(shown, f => f.area_id).map(g => `<div class="start-area">${g.area ? `<div class="start-area-head"><a href="#/area/${g.area.id}">${FB.org.chip(g.area.id)}</a></div>` : ''}<div class="start-grid">${g.items.map(f => `<button class="card start-card" data-start="${f.id}"><b>${esc(f.name)} ${FB.org.status(f.status)}</b><span class="muted small">${esc(f.description || '')}</span></button>`).join('')}</div></div>`).join('') || (q ? '<p class="muted">No process matches.</p>' : '<p class="muted">No process to start yet.</p>');
      $$('[data-start]', main).forEach(b => b.onclick = () => FB.org.start(h.flows.find(f => f.id === Number(b.dataset.start)), b));
    };
    drawStart('');
    if ($('#firstProc', main)) FB.firstProcess($('#firstProc', main));
    $('#awayBtn', main).onclick = () => FB.awayModal();
    const stq = $('#stQ', main); if (stq) stq.oninput = () => drawStart(stq.value);
    if ($('#mineList', main)) FB.org.register($('#mineList', main), h.mine, [
      { label: 'Case', cell: c => `<a href="#/processes/${c.id}"><b>${esc(c.title)}</b></a>`, sort: c => c.title.toLowerCase() },
      { label: 'Status', cell: c => `<span class="status s-${esc(c.status)}">${esc(c.status)}</span>${c.outcome ? ' ' + esc(c.outcome) : ''}`, sort: c => c.status },
      { label: 'Started', cell: c => esc(fmtDate(c.created_at).slice(0, 10)), sort: c => c.created_at },
    ], { href: c => '#/processes/' + c.id, empty: 'None yet.', one: 'case', many: 'cases' });
    clickableRows(main);
  });
  function clickableRows(root) { $$('tr[data-href]', root).forEach(r => r.onclick = () => FB.go(r.dataset.href)); }
  const formById = (id) => FB.state.meta.forms.find(f => f.id === Number(id));

  // ---------------- task ----------------
  FB.route('/task/:id', async (main, { id }) => {
    const d = await api.get('/tasks/' + Number(id));
    const t = d.task, form = t.form_id ? (d.form || formById(t.form_id)) : null;
    main.innerHTML = `<div class="page"><div class="page-head"><div><a class="crumb" href="#/processes/${t.instance_id}">← ${esc(t.process)}</a><h1>${esc(t.name)}</h1>
      <p class="muted small">${t.status === 'open' && t.due_at ? `<span class="${t.due_at < new Date().toISOString().slice(0, 19).replace('T', ' ') ? 'danger-text' : ''}">${esc(dueText(t.due_at))}</span> · ` : ''}for ${d.canComplete ? 'you' : esc(d.assignee)}</p></div><div class="actions">${d.canReassign ? '<button class="btn small" id="reassign">Reassign…</button>' : ''}<span class="status s-${esc(t.status)}">${esc(t.status)}</span></div></div>
      ${t.status === 'open' && d.round > 1 ? `<div class="card instructions"><b>This step came back (round ${d.round}).</b> Your earlier answers are filled in. See the reason in the earlier steps on the right, correct what is needed and send it on.</div>` : ''}
      ${d.escalated && t.status === 'open' ? '<div class="card instructions escalated"><b>This task is overdue.</b> It was also handed to the process owner, who can complete or reassign it.</div>' : ''}
      ${d.instructions ? `<div class="card instructions"><h4>Work instruction</h4><p>${richText(d.instructions)}</p></div>` : ''}
      ${(d.documents || []).length ? `<div class="card instructions"><h4>Documents for this step</h4>${FB.org.docLinks(d.documents)}</div>` : ''}
      ${(d.links || []).length ? `<div class="card instructions"><h4>Linked at this step</h4>${FB.org.linkList(d.links)}</div>` : ''}
      <div class="two-col"><div class="card" id="taskForm"></div>
      <aside>${d.previous.length ? `<h3>Earlier in this case</h3>${d.previous.map(s => { const f = formById(s.form_id); return f ? `<div class="card prev"><div class="muted small">${esc(s.task_name || f.name)} · ${esc(s.who || 'automatic')} · ${esc(fmtDate(s.created_at))}</div>${FB.forms.summary(f, s.data)}</div>` : ''; }).join('')}` : `<h3>This case</h3><div class="card prev"><div class="small">Started${d.case.starter ? ' by <b>' + esc(d.case.starter) + '</b>' : ''} on ${esc(fmtDate(d.case.started_at))}</div><div class="small"><a href="#/processes/${d.case.id}">Open the whole case</a></div></div>`}</aside></div></div>`;
    const rb = $('#reassign', main);
    if (rb) rb.onclick = () => {
      const m = modal('Reassign “' + t.name + '”', `<form id="raf"><label>Give this task to<select name="p" required><option value="">– choose a person –</option>${FB.state.meta.people.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></label><div class="form-actions"><button class="btn primary">Reassign</button></div></form>`);
      $('#raf', m.root).onsubmit = async (e) => { e.preventDefault(); try { await api.post(`/tasks/${t.id}/reassign`, { personId: Number(e.target.p.value) }); m.close(); toast('Reassigned', 'ok'); FB.render(); } catch (err) { toast(err.message, 'error'); } };
    };
    const box = $('#taskForm', main);
    if (t.status !== 'open') { box.innerHTML = `<p class="muted">Completed ${esc(fmtDate(t.completed_at))}.</p>${d.submission && form ? FB.forms.summary(form, d.submission.data) : ''}`; return; }
    if (!d.canComplete) { box.innerHTML = `<p>This task is assigned to: <b>${esc(d.assignee)}</b>.</p>`; return; }
    const complete = async (data) => {
      const r = await api.post(`/tasks/${t.id}/complete`, { data });
      toast('Task completed', 'ok'); refreshBadge();
      FB.go(r.taskId ? '#/task/' + r.taskId : '#/processes/' + r.instanceId);
    };
    if (!form) { box.innerHTML = '<p>This task has no form.</p><button class="btn primary" id="done">Mark as done</button>'; $('#done', box).onclick = () => complete({}).catch(e => toast(e.message, 'error')); return; }
    if (form.description) box.insertAdjacentHTML('beforeend', `<p class="muted">${esc(form.description)}</p>`);
    // enter once: simple fields (text, number, date, e-mail, choices, people, records) that an earlier step of this case already filled in come across;
    // yes/no and radio answers and long text stay empty unless the builder says "always". Later answers win.
    const SIMPLE = ['text', 'number', 'date', 'email', 'select', 'person', 'record'];
    const prefill = {};
    for (const s of d.previous) {
      const pf = formById(s.form_id); if (!pf) continue;
      for (const f of form.fields) {
        const again = s.form_id === form.id && !['calc', 'heading', 'file'].includes(f.type);   // the same form comes back: every earlier answer is kept
        if (f.prefill === false || (f.prefill !== true && !again && !SIMPLE.includes(f.type))) continue;
        const src = pf.fields.find(x => x.key === f.key && x.type === f.type), v = s.data[f.key];
        if (src && v != null && v !== '') prefill[f.key] = { value: v, label: s.data[f.key + '_label'], from: s.task_name || pf.name };
      }
    }
    await FB.forms.open(box, form, { context: d.vars, prefill, submitLabel: 'Complete task', onSubmit: complete });
    if (d.afterwards) box.insertAdjacentHTML('beforeend', `<p class="muted small next-hint">${esc(d.afterwards)}</p>`);
  });

  // ---------------- processes ----------------
  FB.route('/processes/:id', async (main, { id }) => {
    const d = await api.get('/instances/' + Number(id));
    const inst = d.instance;
    const caseFile = d.submissions.length ? d.submissions.map(s => { const f = formById(s.form_id); return f ? `<div class="card prev"><div class="muted small">${esc(s.task_name || f.name)}${s.who ? ' · ' + esc(s.who) : ''} · ${esc(fmtDate(s.created_at))}</div>${FB.forms.summary(f, s.data)}</div>` : ''; }).join('') : '<p class="muted">Nothing has been filled in yet.</p>';
    const done = new Set(d.tasks.filter(t => t.status === 'done').map(t => t.node_id));
    const waiting = (d.timers || []).filter(t => !t.fired_at);
    const open = new Set(d.tasks.filter(t => t.status === 'open').map(t => t.node_id).concat(waiting.map(t => t.node_id)));
    main.innerHTML = `<div class="page"><div class="page-head"><div><a class="crumb" href="#/cases">← Cases</a><h1>${esc(inst.title)}</h1>
      <p class="muted">${esc(inst.flow)}${d.subject ? ` · about <a href="#/objects/${d.subject.formId}/${d.subject.id}">${esc(d.subject.form)}: ${esc(d.subject.label)}</a>` : ''} · started by ${esc(inst.started_by || '?')} · ${esc(fmtDate(inst.created_at))}</p></div>
      <div class="actions"><span class="status s-${esc(inst.status)}">${esc(inst.status)}${inst.outcome ? ' · ' + esc(inst.outcome) : ''}</span>
      <a class="btn small" href="#/processes/${inst.id}/report">Report</a>${FB.isAdmin() ? '<button class="btn danger ghost small" id="pDel">Delete</button>' : ''}</div></div>
      <div class="card mini-flow">${FB.flows.static(d.graph, done, open)}</div>
      <div class="two-col"><div><h3>Tasks</h3>${waiting.map(w => `<div class="card task-row"><div><b>${esc(w.name)}</b><div class="muted small">Waiting until ${esc(fmtDate(w.wake_at))}</div></div><span class="status s-open">waiting</span></div>`).join('')}${d.tasks.map(t => `<a class="card task-row" href="#/task/${t.id}"><div><b>${esc(t.name)}</b><div class="muted small">${t.status === 'done' ? `Done by ${esc(t.who)} · ${esc(fmtDate(t.completed_at))}` : esc(t.assignee)}</div></div><span class="status s-${esc(t.status)}">${esc(t.status)}</span></a>`).join('') || '<p class="muted">No tasks.</p>'}
        <h3>Case file</h3>${caseFile}${d.seeAll ? `<details><summary>Process variables</summary><pre class="code small">${esc(JSON.stringify(d.vars, null, 2))}</pre></details>` : ''}</div>
      <div><h3>Timeline</h3><ol class="timeline">${d.events.map(e => `<li><span class="muted small">${esc(fmtDate(e.created_at))}</span>${esc(e.message)}</li>`).join('')}</ol></div></div></div>`;
    const del = $('#pDel', main);
    if (del) del.onclick = async () => { if (confirm('Delete this process and its tasks?')) { await api.del('/instances/' + inst.id); refreshBadge(); FB.go('#/cases'); } };
  });

  // ---------------- handbook ----------------
  FB.route('/handbook/:id', async (main, { id }) => {
    const h = await api.get('/handbook/' + Number(id));
    const order = orderSteps(h.graph);
    const steps = order.map(nid => h.steps.find(s => s.id === nid)).filter(s => s && s.type !== 'start');
    const typeLabel = { task: 'Task', decision: 'Decision', action: 'Calculation', record: 'Record', webhook: 'Integration', end: 'End' };
    main.innerHTML = `<div class="page handbook"><div class="page-head"><div><a class="crumb" href="#/processes">← Processes</a><h1>${FB.org.kind('process')} ${esc(h.name)}</h1>
      <p class="muted">${h.area ? `<a href="#/area/${h.area_id}">${esc(h.area)}</a> · ` : ''}Version ${h.version} · last changed ${esc(fmtDate(h.updated_at))}${h.stats && h.stats.runs ? ` · ${h.stats.runs} runs, avg. ${h.stats.avg_hours ?? '–'} h` : ''} ${FB.org.status(h.status)}</p>
      ${h.reviewDue ? `<p class="small ${h.overdue ? 'warn-text' : 'muted'}">${h.overdue ? '⚠ Review was due' : 'Next review'} ${esc(h.reviewDue)}${h.reviewedAt ? ` · last reviewed ${esc(fmtDate(h.reviewedAt).slice(0, 10))}` : ''}</p>` : ''}</div>
      <div class="actions">${h.canEdit ? `<a class="btn primary" href="#/admin/flows/${h.id}">Edit this process</a>` : ''}${h.canReview ? '<button class="btn" id="hbReview">Mark as reviewed</button>' : ''}${h.canReview ? `<a class="btn" href="#/handbook/${h.id}/insight">Performance</a>` : ''}<button class="btn" data-print>Print</button>${FB.isAdmin() ? `<a class="btn" href="#/admin/flows/${h.id}">Edit flow</a>` : ''}</div></div>
      <div class="doc-grid">
        <div class="card"><h4>Purpose</h4><p>${richText(h.doc.purpose || h.description || '–')}</p></div>
        <div class="card"><h4>Owner</h4><p>${esc(h.owner || h.doc.owner || '–')}</p><h4>Scope</h4><p>${esc(h.doc.scope || '–')}</p></div>
        <div class="card"><h4>Records</h4><p>${esc(h.doc.records || '–')}</p></div></div>
      <div class="card mini-flow">${FB.flows.static(h.graph)}</div>
      <div id="hbLinks"></div>
      <h2>Steps</h2><ol class="steps">${steps.map(s => `<li class="step step-${s.type}"><div class="step-head"><b>${esc(s.name)}</b><span class="tag">${typeLabel[s.type] || s.type}</span></div>
        ${s.responsible ? `<div class="small"><span class="muted">Responsible:</span> ${esc(s.responsible)}${s.dueHours ? ` · <span class="muted">within</span> ${s.dueHours} h` : ''}</div>` : ''}
        ${s.form ? `<div class="small"><span class="muted">Form:</span> ${esc(s.form)}</div>` : ''}
        ${s.instructions ? `<div class="step-instr">${richText(s.instructions)}</div>` : ''}
        ${(s.documents || []).length ? `<div class="step-docs">${FB.org.docLinks(s.documents)}</div>` : ''}
        ${(s.links || []).length ? `<div class="step-docs">${FB.org.linkList(s.links)}</div>` : ''}
        ${s.next.length > 1 ? `<div class="small muted">${s.next.map(n => `${esc(n.when || 'otherwise')} → ${esc(n.to)}`).join(' · ')}</div>` : ''}</li>`).join('')}</ol></div>`;
    FB.org.links($('#hbLinks', main), { type: 'flow', id: h.id }, { title: 'Links', outLabel: 'Refers to', inLabel: 'Linked from' });
    if ((h.revisions || []).length > 1 || (h.revisions || []).some(r => r.changes.length || r.note)) main.querySelector('.page').insertAdjacentHTML('beforeend', `<h2>Revisions</h2><div class="table-wrap"><table class="grid"><thead><tr><th>Version</th><th>Date</th><th>By</th><th>What changed</th></tr></thead><tbody>${h.revisions.map(r => `<tr><td>v${r.version}${r.version === h.version ? ' <span class="muted">(current)</span>' : ''}</td><td>${esc(fmtDate(r.saved_at))}</td><td>${esc(r.who || '–')}</td><td>${r.note ? `<b>${esc(r.note)}</b><br>` : ''}<span class="small">${r.changes.length ? r.changes.map(esc).join('<br>') : '<span class="muted">–</span>'}</span></td></tr>`).join('')}</tbody></table></div>`);
    const rv = $('#hbReview', main);
    if (rv) rv.onclick = async () => { try { await api.post(`/flows/${h.id}/review`); toast('Marked as reviewed', 'ok'); FB.render(); } catch (e) { toast(e.message, 'error'); } };
  });
  /** Order steps roughly in flow order (breadth-first from Start). */
  function orderSteps(g) {
    const start = g.nodes.find(n => n.type === 'start'); if (!start) return g.nodes.map(n => n.id);
    const seen = new Set([start.id]), q = [start.id], out = [];
    while (q.length) { const id = q.shift(); out.push(id); g.edges.filter(e => e.from === id).forEach(e => { if (!seen.has(e.to)) { seen.add(e.to); q.push(e.to); } }); }
    return out.concat(g.nodes.map(n => n.id).filter(id => !seen.has(id)));
  }

  // ---------------- data ----------------
  FB.route('/data', async (main) => {
    await FB.loadMeta();
    const forms = FB.state.meta.forms, admin = FB.isAdmin();
    const st = { q: '', area: '', status: 'live', kind: 'data' };
    main.innerHTML = `<div class="page page-wide"><div class="page-head"><div><h1>Data</h1><p class="muted">Everything people entered, in folders. A <b>class</b> or <b>form</b> is the design; the <b>objects</b> and <b>filled-in forms</b> are what really exists.</p></div>${admin ? '<div class="actions"><button class="btn" id="dtNewForm">+ New form</button><button class="btn primary" id="dtNewClass">+ New class</button></div>' : FB.org.canCreate() ? '<div class="actions"><button class="btn primary" id="dtNewForm">+ New form</button></div>' : ''}</div>
      <details class="legend"><summary>What is the difference between a class, an object and a filled-in form?</summary>
        <div class="legend-grid"><div><span class="kind kind-design">Class</span> a kind of thing you keep track of, like <b>Machine</b>. It says which fields every machine has.</div>
        <div><span class="kind kind-instance">Object</span> one actual thing of that class, like <b>Forklift 3</b>. It has its own page, with its history.</div>
        <div><span class="kind kind-design">Form</span> a set of fields people fill in, like <b>Leave request</b>.</div>
        <div><span class="kind kind-instance">Filled-in form</span> one form that somebody filled in, like <b>the leave request of Anna on 3 March</b>.</div></div>
        <p class="small muted">The same goes for processes: a <span class="kind kind-design">Process</span> is the design, a <span class="kind kind-instance">Case</span> is one time it runs.</p></details>
      <div id="dtFilters"></div><div id="dtExplorer"></div></div>`;
    const link = (f) => '#/' + (f.is_class ? 'objects' : 'data') + '/' + f.id;
    const text = (f) => f.name + ' ' + (f.description || '');
    const kindOk = (f) => st.kind === 'all' || (st.kind === 'step' ? f.kind === 'step' : f.kind !== 'step');
    let ex = null;
    const renderItems = (host, items, ctx) => {
      if (!items.length) { host.innerHTML = '<p class="muted register-empty">Nothing here yet. Filled-in forms and objects show up here as soon as a process collects them, or when you add them.</p>'; return; }
      const sorted = items.slice().sort((a, b) => a.name.localeCompare(b.name));
      host.innerHTML = `<div class="table-wrap"><table class="grid register"><thead><tr><th>Name</th><th>Contains</th><th>What it is for</th><th>You can see</th><th>You can add</th><th></th></tr></thead><tbody>${sorted.map(f => `<tr class="clickable" data-href="${link(f)}" ${admin ? `data-drag="${f.id}" draggable="true"` : ''}>
        <td>${FB.org.kind(f.is_class ? 'class' : 'form')} <a href="${link(f)}"><b>${esc(f.name)}</b></a> ${FB.org.status(f.status)}${ctx.searching && ctx.path(f) ? `<div class="small muted">in ${esc(ctx.path(f))}</div>` : ''}</td>
        <td>${f.is_class ? `${FB.org.kind('object')} <b>${f.records}</b> ${f.records === 1 ? 'object' : 'objects'}` : `${FB.org.kind('filled')} <b>${f.records}</b> ${f.records === 1 ? 'filled-in form' : 'filled-in forms'}`}</td>
        <td class="clip">${esc(f.description || '')}</td><td>${f.canView ? 'All' : 'Your own'}</td><td>${f.canAdd ? 'Yes' : '–'}</td>
        <td class="actions-cell">${admin ? `<button class="btn small ghost" data-move="${f.id}">Move…</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`;
      $$('tr[data-href]', host).forEach(tr => tr.onclick = (e) => { if (!e.target.closest('a, button')) location.hash = tr.dataset.href; });
    };
    FB.org.filters($('#dtFilters', main), st, { status: admin, placeholder: 'Search data…' }, () => ex && ex.refresh());
    const kindSel = document.createElement('select'); kindSel.setAttribute('aria-label', 'Show');
    kindSel.innerHTML = '<option value="data">Classes and forms</option><option value="step">Forms used only inside processes</option><option value="all">Everything</option>';
    kindSel.onchange = () => { st.kind = kindSel.value; ex.refresh(); }; $('.filters', main).appendChild(kindSel);
    const nc = $('#dtNewClass', main); if (nc) nc.onclick = () => FB.newClass();
    const nf = $('#dtNewForm', main); if (nf) nf.onclick = () => FB.org.newItem('New form', { placeholder: 'e.g. Expense details' }, async ({ name, area_id }) => { const r = await api.post('/admin/forms', { name, area_id }); await FB.loadMeta(); FB.go('#/admin/forms/' + r.id); });
    ex = await FB.explorer($('#dtExplorer', main), { section: 'data', noun: 'items', root: 'All data', items: forms, visible: (f) => FB.org.match(f, st, text(f)) && kindOk(f), searching: () => !!st.q, renderItems, onChanged: async () => { await FB.loadMeta(); FB.render(); } });
  });

  FB.route('/data/:id', async (main, { id }) => {
    let res = await api.get(`/forms/${Number(id)}/records`);
    const form = formById(id) || res.form;
    let q = '';
    main.innerHTML = `<div class="page page-wide"><div class="page-head"><div><a class="crumb" href="#/data">← Data</a><h1>${FB.org.kind('form')} ${esc(form.name)} <span class="count" id="dCount"></span></h1>
      <p class="kind-strip instance">The rows below are <b>filled-in forms</b>: what people really entered with the form <b>${esc(form.name)}</b>.</p><p class="muted small">${res.scope === 'all' ? 'All records' : 'Only your own records'} · SQL view <code>form_${esc(form.slug)}</code></p></div>
      <div class="actions"><input type="search" id="dSearch" placeholder="Search…"><button class="btn" id="dCsv">Export CSV</button>
      ${(FB.isAdmin() || formById(form.id)?.canEdit) ? `<a class="btn" href="#/admin/forms/${form.id}">Edit form</a>` : ''}${res.canAdd ? '<button class="btn primary" id="dNew">+ New record</button>' : ''}</div></div>
      <div id="dTable"></div></div>`;
    const filtered = () => q ? { columns: res.columns, values: res.values.filter(r => r.some(v => String(v ?? '').toLowerCase().includes(q.toLowerCase()))) } : res;
    function draw() {
      const rows = filtered();
      $('#dTable').innerHTML = table(rows, { rowAttr: (r) => `data-sub="${r[0]}" class="clickable"` });
      $('#dCount').textContent = rows.values.length;
      $$('tr[data-sub]').forEach(r => r.onclick = () => showRecord(Number(r.dataset.sub)));
    }
    const reload = async () => { res = await api.get(`/forms/${form.id}/records`); draw(); };
    $('#dSearch', main).oninput = (e) => { q = e.target.value; draw(); };
    $('#dCsv', main).onclick = () => { const r = filtered(); download(form.slug + '.csv', toCSV(r.columns, r.values), 'text/csv'); };
    const nb = $('#dNew', main);
    if (nb) nb.onclick = async () => {
      const box = document.createElement('div');
      const m = modal('New ' + form.name, box, { wide: true });
      await FB.forms.open(box, form, { context: { initiator: FB.profileOf(FB.state.user.id) }, submitLabel: 'Save record', onCancel: m.close,
        onSubmit: async (data) => { await api.post(`/forms/${form.id}/records`, { data }); m.close(); toast('Record saved', 'ok'); reload(); } });
    };
    async function showRecord(sid) {
      const r = await api.get('/records/' + sid);
      const s = r.record;
      const body = el(`<div><p class="muted small">#${s.id} · ${esc(s.who || 'automatic')} · ${esc(fmtDate(s.created_at))}${s.updated_at ? ` · updated ${esc(fmtDate(s.updated_at))}` : ''}${s.instance_id ? ` · <a href="#/processes/${s.instance_id}">process #${s.instance_id}</a>` : ''}</p>
        <div id="recBody">${FB.forms.summary(form, s.data)}</div>
        ${r.linkedFrom.length ? `<h4>Linked from</h4><ul class="linked">${r.linkedFrom.map(l => `<li><a href="#/data/${l.formId}">${esc(l.form)}</a> #${l.id}</li>`).join('')}</ul>` : ''}
        ${r.canEdit ? '<div class="form-actions"><button class="btn danger ghost" id="rDel">Delete</button><button class="btn" id="rEdit">Edit</button></div>' : ''}</div>`);
      const m = modal(form.name + ' #' + s.id, body, { wide: true });
      const del = $('#rDel', body);
      if (del) del.onclick = async () => { if (confirm('Delete this record?')) { await api.del('/records/' + sid); m.close(); reload(); } };
      const ed = $('#rEdit', body);
      if (ed) ed.onclick = async () => {
        const holder = $('#recBody', body); holder.innerHTML = ''; ed.parentElement.remove();
        await FB.forms.open(holder, form, { values: s.data, context: { initiator: FB.profileOf(s.person_id || FB.state.user.id) }, submitLabel: 'Save changes', onCancel: m.close,
          onSubmit: async (data) => { await api.put('/records/' + sid, { data }); m.close(); toast('Record updated', 'ok'); reload(); } });
      };
    }
    draw();
    const openId = Number(FB.query().get('open')); if (openId) showRecord(openId).catch(() => {});
  });

  // ---------------- dashboards ----------------
  FB.route('/dashboards', (main) => FB.dashboards.listPage(main));
  FB.route('/dashboards/:id', (main, { id }) => FB.dashboards.page(main, Number(id)));

  // ---------------- admin: forms ----------------
  FB.route('/admin/forms', async (main) => {
    const forms = await api.get('/admin/forms');
    const st = { q: '', area: '', status: 'live' };
    main.innerHTML = `<div class="page page-wide"><div class="page-head"><h1>Forms</h1><div class="actions"><button class="btn primary" id="nf">+ New form</button></div></div><div id="fmFilters"></div><div id="fmList"></div></div>`;
    const draw = () => {
      const shown = forms.filter(f => FB.org.match(f, st, f.name + ' ' + f.slug + ' ' + (f.description || '')));
      const rows = FB.org.group(shown, f => f.area_id).flatMap(g => g.items);
      $('#fmList', main).innerHTML = table({ columns: ['Form', 'Area', 'Status', 'Fields', 'Records', 'Used in', 'SQL view', 'Updated'], values: rows.map(f => [f.name, '', f.status, f.fields, f.records, f.usedIn ? f.usedIn + ' process' + (f.usedIn > 1 ? 'es' : '') : '–', 'form_' + f.slug, fmtDate(f.updated_at)]) },
        { rowAttr: (r, i) => `data-href="#/admin/forms/${rows[i].id}" class="clickable"` });
      $$('#fmList tbody tr', main).forEach((tr, i) => { const tds = tr.children; if (tds[1]) tds[1].innerHTML = FB.org.chip(rows[i].area_id) || '<span class="muted">–</span>'; if (tds[2]) tds[2].innerHTML = FB.org.status(rows[i].status) || 'active'; });
      clickableRows(main);
    };
    FB.org.filters($('#fmFilters', main), st, { status: true, placeholder: 'Search forms…' }, draw);
    draw();
    $('#nf', main).onclick = () => FB.org.newItem('New form', { placeholder: 'e.g. Expense details', area_id: st.area && st.area !== 'none' ? Number(st.area) : null }, async ({ name, area_id }) => { const r = await api.post('/admin/forms', { name, area_id }); await FB.loadMeta(); FB.go('#/admin/forms/' + r.id); });
  }, { admin: true });
  FB.route('/admin/forms/:id', (main, { id }) => FB.forms.builder(main, Number(id)));   // administrators and the owners (the server decides)

  // ---------------- admin: flows ----------------
  // (the list of processes is the Processes page, see processes.js)
  FB.route('/admin/flows/:id', (main, { id }) => FB.flows.designer(main, Number(id)));

  // ---------------- admin: people ----------------
  FB.route('/admin/people', async (main) => {
    const { people, tags, categories: cats, personFields: pfields } = await api.get('/admin/people');
    main.innerHTML = `<div class="page page-wide"><div class="page-head"><h1>People &amp; tags</h1><div class="actions"><button class="btn" id="nat">Attributes…</button><button class="btn" id="nt">+ Tag</button><button class="btn primary" id="np">+ Person</button></div></div>
      <p class="muted">Tags (department, location, team, …) and attributes (job title, employee number, …) decide who can start a process, who receives a task and who sees which data.</p>
      <div class="table-wrap"><table class="grid"><thead><tr><th>Name</th><th>E-mail</th>${pfields.map(f => `<th>${esc(f.label)}</th>`).join('')}${cats.map(c => `<th>${esc(c)}</th>`).join('')}<th>Admin</th><th></th></tr></thead><tbody>
      ${people.map(p => `<tr class="${p.active ? '' : 'inactive'}"><td>${esc(p.name)}${p.invited_at ? ' <span class="tag" title="Has not chosen a password yet">invited</span>' : ''}</td><td>${esc(p.email)}</td>
        ${pfields.map(f => `<td>${p.attrs[f.key] == null || p.attrs[f.key] === '' ? '<span class="muted">–</span>' : esc(String(p.attrs[f.key]))}</td>`).join('')}
        ${cats.map(c => `<td>${tags.filter(t => t.category === c && p.tagIds.includes(t.id)).map(t => `<span class="tag">${esc(t.value)}</span>`).join(' ')}</td>`).join('')}
        <td>${p.is_admin ? '✓' : ''}</td><td><button class="btn small" data-edit="${p.id}">Edit</button>${p.invited_at ? ` <button class="btn small" data-reinvite="${p.id}">Send invitation again</button>` : ''}</td></tr>`).join('')}</tbody></table></div>
      <h2>Tags</h2><div class="tag-cloud">${cats.map(c => `<div class="card"><h4>${esc(c)}</h4>${tags.filter(t => t.category === c).map(t => `<span class="tag">${esc(t.value)} <button class="tag-x" data-deltag="${t.id}" title="Delete tag">×</button></span>`).join(' ')}</div>`).join('')}</div></div>`;
    const done = async () => { await FB.loadMeta(); FB.render(); };
    $('#np', main).onclick = () => editPerson(null);
    $('#nat', main).onclick = () => editAttributes();
    $$('[data-edit]', main).forEach(b => b.onclick = () => editPerson(Number(b.dataset.edit)));
    $$('[data-reinvite]', main).forEach(b => b.onclick = async () => { try { FB.showInvite(await api.post('/admin/people/' + b.dataset.reinvite + '/invite', {})); } catch (err) { toast(err.message, 'error'); } });
    $$('[data-deltag]', main).forEach(b => b.onclick = async () => { if (confirm('Delete this tag from everyone?')) { await api.del('/admin/tags/' + b.dataset.deltag); done(); } });
    $('#nt', main).onclick = () => {
      const m = modal('New tag', `<form id="tf"><label>Category<input name="category" list="cats" required placeholder="e.g. Department"><datalist id="cats">${cats.map(c => `<option>${esc(c)}</option>`).join('')}</datalist></label>
        <label>Value<input name="value" required placeholder="e.g. Marketing"></label><div class="form-actions"><button class="btn primary">Add tag</button></div></form>`);
      $('#tf', m.root).onsubmit = async (e) => { e.preventDefault(); try { await api.post('/admin/tags', { category: e.target.category.value, value: e.target.value.value }); m.close(); done(); } catch (err) { toast(err.message, 'error'); } };
    };
    function editPerson(pid) {
      const p = pid ? people.find(x => x.id === pid) : { name: '', email: '', is_admin: 0, active: 1, tagIds: [], attrs: {} };
      const attrInput = (f, v) => {
        const nm = `name="attr:${esc(f.key)}"`;
        if (f.type === 'select' || f.type === 'radio') return `<select ${nm}><option value="">–</option>${(f.options || []).map(o => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
        if (f.type === 'checkbox') return `<input type="checkbox" ${nm} ${v ? 'checked' : ''}>`;
        if (f.type === 'textarea') return `<textarea ${nm} rows="2">${esc(v ?? '')}</textarea>`;
        return `<input ${nm} type="${['number', 'date', 'email'].includes(f.type) ? f.type : 'text'}" step="any" value="${esc(v ?? '')}">`;
      };
      const m = modal(pid ? 'Edit person' : 'New person', `<form id="pf">
        <label>Name<input name="name" required value="${esc(p.name)}"></label>
        <label>E-mail<input name="email" type="email" required value="${esc(p.email)}"></label>
        <label>Password ${pid ? '<small class="muted">(leave empty to keep)</small>' : '<small class="muted">(leave empty: we e-mail an invitation and they choose their own)</small>'}<input name="password" type="password" minlength="8" autocomplete="new-password"></label>
        <fieldset><legend>Absence</legend><div class="row2"><label>Away until<input type="date" name="away_until" value="${esc(p.away_until || '')}"></label><label>Deputy<select name="deputy_id"><option value="">–</option>${people.filter(x => x.id !== pid && x.active).map(x => `<option value="${x.id}" ${x.id === p.deputy_id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label></div></fieldset>
        ${pfields.length ? `<fieldset><legend>Attributes</legend><div class="row2">${pfields.map(f => `<label>${esc(f.label)}${attrInput(f, p.attrs[f.key])}</label>`).join('')}</div></fieldset>` : ''}
        ${cats.map(c => `<fieldset><legend>${esc(c)}</legend>${tags.filter(t => t.category === c).map(t => `<label class="check inline"><input type="checkbox" name="tag" value="${t.id}" ${p.tagIds.includes(t.id) ? 'checked' : ''}><span>${esc(t.value)}</span></label>`).join('')}</fieldset>`).join('')}
        <label class="check"><input type="checkbox" name="is_admin" ${p.is_admin ? 'checked' : ''}><span>Administrator (builds flows, forms, dashboards; uses SQL)</span></label>
        <label class="check"><input type="checkbox" name="active" ${p.active ? 'checked' : ''}><span>Active</span></label>
        <div class="form-actions"><button class="btn primary">Save</button></div></form>`);
      $('#pf', m.root).onsubmit = async (e) => {
        e.preventDefault();
        const f = e.target;
        const body = { name: f.name.value, email: f.email.value, password: f.password.value || undefined, is_admin: f.is_admin.checked, active: f.active.checked, tagIds: $$('input[name="tag"]:checked', f).map(c => Number(c.value)), away_until: f.away_until.value || null, deputy_id: f.deputy_id.value ? Number(f.deputy_id.value) : null,
          attrs: Object.fromEntries(pfields.map(af => { const i = f.elements['attr:' + af.key]; return [af.key, !i ? null : af.type === 'checkbox' ? i.checked : af.type === 'number' ? (i.value === '' ? null : Number(i.value)) : (i.value === '' ? null : i.value)]; })) };
        try { let out; if (pid) await api.put('/admin/people/' + pid, body); else out = await api.post('/admin/people', body); m.close(); if (out && out.invite) FB.showInvite(out.invite); else toast('Saved', 'ok'); done(); }
        catch (err) { toast(err.data && err.data.errors ? Object.values(err.data.errors)[0] : err.message, 'error'); }
      };
    }
    /** Which attributes every person has: the Person class. */
    function editAttributes() {
      const rows = pfields.map(f => ({ ...f }));
      const m = modal('Person attributes', '<div id="paBox"></div>', { wide: true });
      const TYPES = [['text', 'Text'], ['select', 'Dropdown'], ['number', 'Number'], ['date', 'Date'], ['email', 'E-mail'], ['checkbox', 'Yes / no'], ['textarea', 'Long text']];
      const draw = () => {
        $('#paBox', m.root).innerHTML = `<p class="muted small">Attributes every person has, besides name and e-mail. A flow can send a task to “everyone whose job title is Metrologist”, and formulas can read them (<code>initiator.job_title</code>).</p>
          ${rows.map((f, i) => `<div class="check-row pa-row" data-i="${i}"><input data-k="label" value="${esc(f.label || '')}" placeholder="Name, e.g. Job title"><select data-k="type">${TYPES.map(([v, l]) => `<option value="${v}" ${f.type === v ? 'selected' : ''}>${l}</option>`).join('')}</select><button type="button" class="icon-btn danger" data-del="${i}" title="Remove">×</button>
            ${f.type === 'select' ? `<input data-k="options" class="pa-options" value="${esc((f.options || []).join(', '))}" placeholder="Options, separated by commas">` : ''}</div>`).join('') || '<p class="muted">No attributes yet.</p>'}
          <div class="form-actions"><button type="button" class="btn" id="paAdd">+ Attribute</button><button type="button" class="btn primary" id="paSave">Save</button></div>`;
        $$('[data-i]', m.root).forEach(row => { const i = Number(row.dataset.i); $$('[data-k]', row).forEach(inp => inp.onchange = () => { const k = inp.dataset.k; rows[i][k] = k === 'options' ? inp.value.split(',').map(x => x.trim()).filter(Boolean) : inp.value; if (k === 'type') draw(); }); });
        $$('[data-del]', m.root).forEach(b => b.onclick = () => { rows.splice(Number(b.dataset.del), 1); draw(); });
        $('#paAdd', m.root).onclick = () => { rows.push({ label: '', type: 'text' }); draw(); };
        $('#paSave', m.root).onclick = async () => {
          try { await api.put('/admin/person-fields', { fields: rows.filter(r => (r.label || '').trim()).map(r => ({ key: r.key, label: r.label, type: r.type, ...(r.type === 'select' ? { options: r.options || [] } : {}) })) }); m.close(); toast('Saved', 'ok'); await FB.loadMeta(); FB.render(); }
          catch (err) { toast(err.message, 'error'); }
        };
      };
      draw();
    }
  }, { admin: true });

  // ---------------- admin: SQL console ----------------
  FB.route('/admin/sql', async (main) => {
    const cat = await api.get('/admin/catalog');
    let last = '';
    try { last = sessionStorage.getItem('ordovia.sql') || ''; } catch (e) { /* storage blocked */ }
    main.innerHTML = `<div class="page page-wide"><div class="page-head"><h1>SQL console</h1></div>
      <div class="sql-layout"><aside class="card schema"><h4>Schema</h4>${cat.map(o => `<details><summary><span class="muted small">${o.type}</span> ${esc(o.name)}</summary><ul>${o.columns.map(c => `<li><code>${esc(c)}</code></li>`).join('')}</ul></details>`).join('')}</aside>
      <div><textarea id="sql" class="mono sql-input" rows="8" spellcheck="false">${esc(last || "SELECT value AS department, count(*) AS people\nFROM v_people WHERE category = 'Department'\nGROUP BY 1 ORDER BY 2 DESC")}</textarea>
      <div class="form-actions left"><button class="btn primary" id="run">Run (Ctrl+Enter)</button><button class="btn" id="csv">Export CSV</button><span class="muted small">One statement at a time · full read/write access · passwords are never shown</span></div>
      <div id="out"></div></div></div></div>`;
    let res = null;
    const run = async () => {
      const sql = $('#sql').value;
      try { sessionStorage.setItem('ordovia.sql', sql); } catch (e) { /* ignore */ }
      try { res = await api.post('/admin/sql', { sql }); $('#out').innerHTML = `<p class="muted small">${res.values.length} rows · ${res.ms} ms</p>` + table(res); }
      catch (e) { $('#out').innerHTML = `<pre class="error">${esc(e.message)}</pre>`; }
    };
    $('#run', main).onclick = run;
    $('#sql', main).onkeydown = (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); run(); } };
    $('#csv', main).onclick = () => { if (res) download('query.csv', toCSV(res.columns, res.values), 'text/csv'); };
  }, { admin: true });

  // ---------------- admin: settings ----------------
  FB.route('/admin/settings', async (main) => {
    const s = await api.get('/admin/settings');
    main.innerHTML = `<div class="page"><div class="page-head"><h1>Settings</h1></div>
      <form class="card narrow" id="sf"><h3>Workspace</h3>
        <label>Company name<input name="company" value="${esc(s.company || '')}"></label>
        <label>Language of the company <small class="muted">(everyone starts with this; each person can choose their own)</small><select name="lang" data-notranslate><option value="nl" ${s.lang !== 'en' ? 'selected' : ''}>Nederlands</option><option value="en" ${s.lang === 'en' ? 'selected' : ''}>English</option></select></label>
        <label class="check"><input type="checkbox" name="doc_approval" ${s.doc_approval === '1' ? 'checked' : ''}><span>Documents need approval before they are published (draft → approved → published)</span></label>
        <label>Brand colour<span class="color-row"><input type="color" name="color" value="${esc(s.color || '#4f46e5')}"><button type="button" class="btn small ghost" id="resetColor">Default</button></span></label>
        <label>Notification webhook <small class="muted">(https – new and overdue tasks are posted here)</small><input name="notify_webhook" class="mono" value="${esc(s.notify_webhook || '')}" placeholder="https://…"></label>
        <label>Message format<select name="notify_format"><option value="json" ${s.notify_format !== 'teams' ? 'selected' : ''}>Plain JSON (Slack, Power Automate, Zapier, your own system)</option><option value="teams" ${s.notify_format === 'teams' ? 'selected' : ''}>Microsoft Teams card (Workflows “When a Teams webhook request is received”)</option></select></label>
        <div class="form-actions left"><button class="btn primary">Save</button></div></form>
      <div id="trustHost"></div></div>`;
    FB.trustCards($('#trustHost', main));
    const f = $('#sf', main);
    let color = s.color || '';
    f.color.oninput = () => { color = f.color.value; document.documentElement.style.setProperty('--primary', color); };
    $('#resetColor', main).onclick = () => { color = ''; document.documentElement.style.removeProperty('--primary'); };
    f.onsubmit = async (e) => {
      e.preventDefault();
      try {
        await api.put('/admin/settings', { company: f.company.value, lang: f.lang.value, doc_approval: f.doc_approval.checked, color, notify_webhook: f.notify_webhook.value.trim(), notify_format: f.notify_format.value });
        FB.state.settings.company = f.company.value; FB.state.settings.color = color; FB.applyBranding(); FB.shell('/admin/settings'); toast('Settings saved', 'ok');
      } catch (err) { toast(err.message, 'error'); }
    };
  }, { admin: true });

  // ---------------- boot ----------------
  async function boot() {
    try {
      const s = await api.get('/session');
      FB.state.setup = s.setup; FB.state.settings = s.settings; FB.state.user = s.user;
      if (FB.syncLang(s.user)) return;
      FB.applyBranding();
      if (s.user) await FB.loadMeta();
    } catch (e) {
      $('#main').innerHTML = `<div class="page"><h1>Could not start</h1><p class="error-text">${esc(e.message)}</p></div>`;
      return;
    }
    document.body.classList.remove('booting');
    FB.render();
  }
  $('#logout').onclick = async () => { await api.post('/logout').catch(() => {}); FB.state.user = null; FB.state.meta = null; location.hash = '#/'; FB.render(); };
  $('#menuBtn').onclick = () => document.body.classList.toggle('nav-open');
  $('#searchForm').onsubmit = (e) => { e.preventDefault(); const q = $('#searchBox').value.trim(); if (q.length >= 2) location.hash = '#/search?q=' + encodeURIComponent(q); };
  document.addEventListener('keydown', (e) => { if (e.key === '/' && !/^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || '') && FB.state.user) { e.preventDefault(); $('#searchBox').focus(); } });
  window.addEventListener('hashchange', FB.render);
  document.addEventListener('DOMContentLoaded', boot);
})();
