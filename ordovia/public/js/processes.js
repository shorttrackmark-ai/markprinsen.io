/* Processes: one place for everything about processes, ordered by department.
 *   /processes  the processes of the company, per department (open, start, and for administrators: build)
 *   /cases      the cases that run through them (every time someone starts a process, a case is created)
 * Old addresses (/handbook, /admin/flows) lead here. */
(function () {
  'use strict';
  const FB = window.FB;
  const { esc, $, $$, fmtDate, toast } = FB.ui;
  const api = FB.api;
  const Org = new Proxy({}, { get: (_, k) => FB.org[k] });   // (org.js loads after this file)

  const tabs = (on) => `<div class="tabs"><a class="${on === 'processes' ? 'on' : ''}" href="#/processes">Processes</a><a class="${on === 'cases' ? 'on' : ''}" href="#/cases">Running cases</a></div>`;

  FB.route('/handbook', () => { location.replace('#/processes'); });
  FB.route('/admin/flows', () => { location.replace('#/processes'); }, { admin: true });

  FB.route('/processes', async (main) => {
    const admin = FB.isAdmin();
    const [hb, home, adm] = await Promise.all([api.get('/handbook'), api.get('/home'), admin ? api.get('/admin/flows') : Promise.resolve([])]);
    const startable = new Map(home.flows.map(f => [f.id, f]));
    const extra = new Map(adm.map(f => [f.id, f]));
    const seen = new Set(hb.map(f => f.id));
    // administrators also see archived processes (on request); the handbook list leaves them out
    const list = hb.map(f => ({ ...f, ...(extra.get(f.id) || {}), doc: f.doc, owner: f.owner, steps: f.steps }))
      .concat(adm.filter(f => !seen.has(f.id)).map(f => ({ ...f, doc: {}, owner: f.owner_id ? Org.personName(f.owner_id) : '' })));
    const st = { q: '', area: '', status: 'live' };

    main.innerHTML = `<div class="page page-wide"><div class="page-head"><div><h1>Processes</h1>
      <p class="muted">How the company works, by department. Open a process to see how it runs, or start it.</p></div>
      ${admin ? '<div class="actions"><a class="btn" href="#/admin/templates">From a template</a><a class="btn" href="#/admin/ai">Describe with AI</a><button class="btn primary" id="npProc">+ New process</button></div>' : ''}</div>
      ${tabs('processes')}<div id="prFilters"></div><div id="prList"></div>
      ${admin ? '<p class="small muted">Departments decide where a process is shown. <a href="#/admin/areas">Manage departments</a></p>' : ''}</div>`;

    const row = (f) => {
      const go = startable.has(f.id) && f.status === 'active';
      return `<tr class="clickable" data-href="#/handbook/${f.id}"><td><a href="#/handbook/${f.id}"><b>${esc(f.name)}</b></a> ${Org.status(f.status)}
          <div class="small muted clip">${esc((f.doc && f.doc.purpose) || f.description || '')}</div></td>
        <td>${Org.cell.person(f)}</td>
        ${admin ? `<td class="num">${f.steps}</td><td class="num">${f.running ? `<a href="#/cases?flow=${f.id}">${f.running}</a>` : '<span class="muted">0</span>'}</td>
          <td>${f.issues ? `<span class="warn-text">${f.issues} issue${f.issues === 1 ? '' : 's'}</span>` : '<span class="ok-text">ready</span>'}${f.overdue ? ' · <span class="warn-text">review due</span>' : ''}</td>` : ''}
        <td class="actions-cell">${go ? `<button class="btn small primary" data-start="${f.id}">Start</button> ` : ''}${admin ? `<a class="btn small" href="#/admin/flows/${f.id}">Edit</a>` : ''}</td></tr>`;
    };
    const draw = () => {
      const shown = list.filter(f => Org.match(f, st, [f.name, f.description, f.doc && f.doc.purpose, f.owner].join(' ')));
      const host = $('#prList', main);
      if (!shown.length) {
        host.innerHTML = list.length ? '<p class="muted register-empty">No processes match.</p>'
          : `<div class="empty-state card"><p>No processes yet.</p>${admin ? '<p><a class="btn primary" href="#/admin/templates">Start from a template</a> <button class="btn" id="npProc2">+ New process</button></p>' : '<p class="muted">Ask an administrator to set them up.</p>'}</div>`;
        const b2 = $('#npProc2', main); if (b2) b2.onclick = newProcess;
        return;
      }
      const head = `<thead><tr><th>Process</th><th>Owner</th>${admin ? '<th class="num">Steps</th><th class="num">Running</th><th>Check</th>' : ''}<th></th></tr></thead>`;
      host.innerHTML = Org.group(shown, f => f.area_id).map(g => `<section class="area-block"><h2>${g.area ? `<a class="area-link" href="#/area/${g.area.id}">${Org.chip(g.area.id)}</a>` : '<span class="muted">No department</span>'} <span class="count">${g.items.length}</span></h2>
        <div class="table-wrap"><table class="grid register">${head}<tbody>${g.items.map(row).join('')}</tbody></table></div></section>`).join('');
      $$('[data-start]', host).forEach(b => b.onclick = (e) => { e.stopPropagation(); Org.start(startable.get(Number(b.dataset.start)), b); });
      $$('tr[data-href]', host).forEach(tr => tr.onclick = (e) => { if (!e.target.closest('a, button')) location.hash = tr.dataset.href; });
    };
    Org.filters($('#prFilters', main), st, { status: admin, placeholder: 'Search processes…' }, draw);
    draw();
    const newProcess = () => Org.newItem('New process', { placeholder: 'e.g. Expense claim', area_id: st.area && st.area !== 'none' ? Number(st.area) : null },
      async ({ name, area_id }) => { const r = await api.post('/admin/flows', { name, area_id }); FB.go('#/admin/flows/' + r.id); });
    const np = $('#npProc', main); if (np) np.onclick = newProcess;
  });

  FB.route('/cases', async (main) => {
    const q = FB.query(), status = q.get('status') || '', flowId = Number(q.get('flow')) || 0;
    const rows0 = await api.get('/instances' + (status ? '?status=' + encodeURIComponent(status) : ''));
    const rows = flowId ? rows0.filter(r => r.flow_id === flowId) : rows0;
    const flowName = flowId && rows0.find(r => r.flow_id === flowId) ? rows0.find(r => r.flow_id === flowId).flow : '';
    const base = '#/cases' + (flowId ? '?flow=' + flowId + '&' : '?');
    main.innerHTML = `<div class="page page-wide"><div class="page-head"><div><h1>Cases</h1><p class="muted">Every time someone starts a process, a case is created. Here you can follow each one.${flowName ? ` <b>${esc(flowName)}</b> <a href="#/cases">show all</a>` : ''}</p></div>
      <div class="seg">${['', 'running', 'done', 'stuck'].map(s => `<button class="${s === status ? 'on' : ''}" data-s="${s}">${s || 'all'}</button>`).join('')}</div></div>
      ${tabs('cases')}<div class="filters"><input type="search" id="csQ" placeholder="Search cases…"></div><div id="csList"></div></div>`;
    const dur = (h) => (h == null ? '–' : h < 1 ? '< 1 h' : h < 48 ? Math.round(h) + ' h' : Math.round(h / 24) + ' days');
    const draw = (qq) => Org.register($('#csList', main), rows.filter(r => !qq || [r.title, r.flow, r.outcome, r.started_by, r.status].join(' ').toLowerCase().includes(qq.toLowerCase())), [
      { label: 'Case', cell: r => `<a href="#/processes/${r.id}"><b>${esc(r.title)}</b></a>`, sort: r => r.title.toLowerCase() },
      { label: 'Process', cell: r => esc(r.flow), sort: r => r.flow },
      { label: 'Status', cell: r => `<span class="status s-${esc(r.status)}">${esc(r.status)}</span>`, sort: r => r.status },
      { label: 'Outcome', cell: r => esc(r.outcome || '–'), sort: r => r.outcome || '' },
      { label: 'Started by', cell: r => esc(r.started_by || '–'), sort: r => r.started_by || '' },
      { label: 'Started', cell: r => esc(fmtDate(r.created_at)), sort: r => r.created_at },
      { label: 'Duration', cell: r => dur(r.hours), sort: r => (r.hours == null ? -1 : r.hours), cls: 'num' },
    ], { href: r => '#/processes/' + r.id, empty: 'No cases yet. Start a process from My tasks.', one: 'case', many: 'cases', total: rows.length, csv: 'cases' });
    draw('');
    $('#csQ', main).oninput = (e) => draw(e.target.value);
    $$('[data-s]', main).forEach(b => b.onclick = () => { location.hash = base + (b.dataset.s ? 'status=' + b.dataset.s : '').replace(/[?&]$/, ''); });
    void toast;
  });
})();
