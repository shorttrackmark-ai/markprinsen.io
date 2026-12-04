/* Ordovia flows: flowchart designer and read-only flow rendering. The engine runs on the server. */
(function () {
  'use strict';
  const FB = window.FB;
  const { esc, $, $$, toast, multiSelect } = FB.ui;

  const NODE_TYPES = {
    start: { label: 'Start', w: 120, h: 46 },
    task: { label: 'Task (form)', w: 170, h: 64 },
    decision: { label: 'Decision', w: 150, h: 84 },
    action: { label: 'Calculate', w: 160, h: 56 },
    record: { label: 'Create / update record', w: 170, h: 60 },
    webhook: { label: 'Webhook', w: 150, h: 56 },
    wait: { label: 'Wait', w: 140, h: 56 },
    end: { label: 'End', w: 120, h: 46 },
  };
  const Flows = { NODE_TYPES };
  FB.flows = Flows;

  function clip(n, tx, ty) {
    const t = NODE_TYPES[n.type] || NODE_TYPES.task, dx = tx - n.x, dy = ty - n.y;
    if (!dx && !dy) return { x: n.x, y: n.y };
    const hw = t.w / 2, hh = t.h / 2;
    const s = n.type === 'decision' ? 1 / (Math.abs(dx) / hw + Math.abs(dy) / hh) : Math.min(hw / Math.abs(dx || 1e-9), hh / Math.abs(dy || 1e-9));
    return { x: n.x + dx * s, y: n.y + dy * s };
  }
  function shape(n) {
    const t = NODE_TYPES[n.type] || NODE_TYPES.task, w = t.w, h = t.h;
    if (n.type === 'start' || n.type === 'end') return `<rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="${h / 2}" class="shape"/>`;
    if (n.type === 'decision') return `<polygon points="0,${-h / 2} ${w / 2},0 0,${h / 2} ${-w / 2},0" class="shape"/>`;
    if (n.type === 'record') return `<path d="M${-w / 2},${-h / 2 + 8} a${w / 2},8 0 0,1 ${w},0 v${h - 16} a${w / 2},8 0 0,1 ${-w},0 z M${-w / 2},${-h / 2 + 8} a${w / 2},8 0 0,0 ${w},0" class="shape"/>`;
    if (n.type === 'wait') return `<rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="${h / 2}" class="shape" stroke-dasharray="6 3"/>`;
    if (n.type === 'webhook') return `<polygon points="${-w / 2 + 14},${-h / 2} ${w / 2},${-h / 2} ${w / 2 - 14},${h / 2} ${-w / 2},${h / 2}" class="shape"/>`;
    return `<rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="10" class="shape"/>`;
  }
  function wrap(text, max) {
    const words = String(text || '').split(/\s+/); const lines = []; let cur = '';
    for (const w of words) { if ((cur + ' ' + w).trim().length > max && cur) { lines.push(cur); cur = w; } else cur = (cur + ' ' + w).trim(); }
    if (cur) lines.push(cur);
    return lines.slice(0, 3);
  }
  function subtitle(n) {
    const form = n.formId ? FB.state.meta.forms.find(f => f.id === Number(n.formId)) : null;
    if (n.type === 'task') return form ? form.name + (Array.isArray(n.fields) && n.fields.length ? ' (' + n.fields.length + ' of ' + form.fields.filter(f => f.type !== 'heading').length + ' fields)' : '') : 'no form!';
    if (n.type === 'record') return form ? (n.mode === 'update' ? 'update ' : 'new ') + form.name : 'no form!';
    if (n.type === 'wait') return (n.waitAmount || '?') + ' ' + (n.waitUnit === 'hours' ? 'hours' : 'days');
    if (n.type === 'webhook') { try { return new URL(n.url).host; } catch (e) { return 'no url!'; } }
    return '';
  }

  /** Static SVG of a flow; done/open are sets of node ids to highlight. */
  Flows.static = function (graph, done, open) {
    const g = graph;
    if (!g.nodes.length) return '';
    const xs = g.nodes.map(n => n.x), ys = g.nodes.map(n => n.y);
    const minX = Math.min(...xs) - 100, minY = Math.min(...ys) - 60, w = Math.max(...xs) - minX + 100, h = Math.max(...ys) - minY + 60;
    const byId = Object.fromEntries(g.nodes.map(n => [n.id, n]));
    const edges = g.edges.map(e => {
      const a = byId[e.from], b = byId[e.to]; if (!a || !b) return '';
      const p1 = clip(a, b.x, b.y), p2 = clip(b, a.x, a.y);
      return `<path d="M${p1.x},${p1.y} L${p2.x},${p2.y}" class="edge ${e.condition ? 'cond' : ''}" marker-end="url(#arrowS)"/>${e.label ? `<text x="${(p1.x + p2.x) / 2}" y="${(p1.y + p2.y) / 2 - 5}" text-anchor="middle" class="edge-label">${esc(e.label)}</text>` : ''}`;
    }).join('');
    const nodes = g.nodes.map(n => {
      const cls = done && done.has(n.id) ? 'done' : open && open.has(n.id) ? 'open' : '';
      const lines = wrap(n.name, n.type === 'decision' ? 16 : 20), y0 = -(lines.length - 1) * 8;
      return `<g class="node node-${n.type} ${cls}" transform="translate(${n.x},${n.y})">${shape(n)}${lines.map((l, i) => `<text y="${y0 + i * 16}" text-anchor="middle" dominant-baseline="middle" class="node-text">${esc(l)}</text>`).join('')}</g>`;
    }).join('');
    return `<svg viewBox="${minX} ${minY} ${w} ${h}" class="flow-svg static" style="max-height:${Math.min(340, h)}px" role="img" aria-label="Process diagram">
      <defs><marker id="arrowS" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" class="arrowhead"/></marker></defs>${edges}${nodes}</svg>`;
  };

  // ---------------------------------------------------------------- designer
  Flows.designer = async function (main, flowId) {
    const flow = await FB.api.get('/admin/flows/' + flowId);
    const g = flow.graph;
    flow.doc = flow.doc || {};
    let sel = null, dirty = false;
    const view = { x: 0, y: 0, k: 1 };
    const meta = FB.state.meta;
    const forms = meta.forms;
    const formIds = forms.filter(f => f.status !== 'archived').map(f => f.id);

    main.innerHTML = `<div class="page page-full">
      <div class="page-head">
        <div><div class="crumb-row"><a href="#/processes" class="crumb">← Processes</a> ${FB.org.kind('process')} <span class="small muted">version <span id="flVer">${flow.version}</span> <span id="flStatus">${FB.org.status(flow.status)}</span></span></div><input class="title-input" id="flName" value="${esc(flow.name)}" aria-label="Flow name"></div>
        <div class="actions">
          ${Object.entries(NODE_TYPES).filter(([k]) => k !== 'start').map(([k, t]) => `<button class="btn small node-btn nb-${k}" data-add="${k}">+ ${t.label.replace(' / update', '/upd.')}</button>`).join('')}
          <button class="btn small" id="flFit">Fit</button><button class="btn small" id="flTest">Test</button><button class="btn small" id="flHist">History</button><a class="btn small" href="#/handbook/${flow.id}">Handbook</a>
          <input id="flNote" class="note-input" maxlength="300" placeholder="What changed? (optional)" aria-label="What changed?"><button class="btn primary" id="flSave">Save</button>
        </div>
      </div>
      <div class="designer">
        <div class="canvas-wrap card"><svg id="flSvg" class="flow-svg" tabindex="0" aria-label="Flow designer canvas">
          <defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" class="arrowhead"/></marker>
          <pattern id="dots" width="24" height="24" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" class="dot"/></pattern></defs>
          <rect id="flBg" x="-5000" y="-5000" width="10000" height="10000" fill="url(#dots)"/>
          <g id="flView"><g id="flEdges"></g><g id="flNodes"></g><path id="flGhost" class="edge ghost" d=""/></g></svg>
          <div class="canvas-hint">Drag steps to move · drag from the ● handle to another step to connect · scroll to zoom · drag background to pan · Del removes</div>
        </div>
        <aside class="card props-panel" id="flProps"></aside>
      </div></div>`;

    const svg = $('#flSvg'), vg = $('#flView');
    const touch = () => { dirty = true; $('#flSave').textContent = 'Save*'; };
    $('#flName').oninput = (e) => { flow.name = e.target.value; touch(); };
    $('#flSave').onclick = save;
    $('#flFit').onclick = fit;
    $('#flHist').onclick = history;
    $('#flTest').onclick = async () => { if (!flow.id) return; FB.testProcess(flow, g); };
    $$('[data-add]', main).forEach(b => b.onclick = () => {
      const t = b.dataset.add, r = svg.getBoundingClientRect(), id = uid('n');
      const names = { task: 'New task', decision: 'Condition?', action: 'Calculate', record: 'Save record', webhook: 'Notify system', wait: 'Wait', end: 'End' };
      const node = { id, type: t, name: names[t], x: Math.round((r.width / 2 - view.x) / view.k), y: Math.round((r.height / 2 - view.y) / view.k) };
      if (t === 'task') node.assignee = { type: 'initiator' };
      if (t === 'record') node.mode = 'create';
      if (t === 'wait') { node.waitAmount = 1; node.waitUnit = 'days'; }
      g.nodes.push(node); sel = { kind: 'node', id }; touch(); draw(); drawProps();
    });

    function uid(p) { let i = 1; const ids = new Set(g.nodes.map(n => n.id).concat(g.edges.map(e => e.id))); while (ids.has(p + i)) i++; return p + i; }
    function applyView() { const t = `translate(${view.x},${view.y}) scale(${view.k})`; vg.setAttribute('transform', t); $('#flBg').setAttribute('transform', t); }
    function fit() {
      if (!g.nodes.length) return;
      const r = svg.getBoundingClientRect(); if (!r.width) return;
      const xs = g.nodes.map(n => n.x), ys = g.nodes.map(n => n.y);
      const minX = Math.min(...xs) - 120, maxX = Math.max(...xs) + 120, minY = Math.min(...ys) - 80, maxY = Math.max(...ys) + 80;
      view.k = Math.min(1.3, Math.max(0.3, Math.min(r.width / (maxX - minX), r.height / (maxY - minY))));
      view.x = (r.width - (maxX - minX) * view.k) / 2 - minX * view.k;
      view.y = (r.height - (maxY - minY) * view.k) / 2 - minY * view.k;
      applyView();
    }

    function draw() {
      const byId = Object.fromEntries(g.nodes.map(n => [n.id, n]));
      $('#flEdges').innerHTML = g.edges.map(e => {
        const a = byId[e.from], b = byId[e.to]; if (!a || !b) return '';
        const p1 = clip(a, b.x, b.y), p2 = clip(b, a.x, a.y);
        const many = g.edges.filter(x => x.from === e.from).length > 1;
        const label = e.label || e.condition || (many ? 'otherwise' : '');
        const isSel = sel && sel.kind === 'edge' && sel.id === e.id;
        return `<g class="edge-g ${isSel ? 'sel' : ''}" data-edge="${esc(e.id)}"><path class="edge-hit" d="M${p1.x},${p1.y} L${p2.x},${p2.y}"/>
          <path class="edge ${e.condition ? 'cond' : ''}" d="M${p1.x},${p1.y} L${p2.x},${p2.y}" marker-end="url(#arrow)"/>
          ${label ? `<text x="${(p1.x + p2.x) / 2}" y="${(p1.y + p2.y) / 2 - 6}" class="edge-label" text-anchor="middle">${esc(label.length > 28 ? label.slice(0, 27) + '…' : label)}</text>` : ''}</g>`;
      }).join('');
      $('#flNodes').innerHTML = g.nodes.map(n => {
        const t = NODE_TYPES[n.type] || NODE_TYPES.task, lines = wrap(n.name, n.type === 'decision' ? 16 : 20), sub = subtitle(n);
        const isSel = sel && sel.kind === 'node' && sel.id === n.id, y0 = -(lines.length - 1) * 8 - (sub ? 7 : 0);
        return `<g class="node node-${n.type} ${isSel ? 'sel' : ''}" data-node="${esc(n.id)}" transform="translate(${n.x},${n.y})">${shape(n)}
          ${lines.map((l, i) => `<text y="${y0 + i * 16}" text-anchor="middle" dominant-baseline="middle" class="node-text">${esc(l)}</text>`).join('')}
          ${sub ? `<text y="${y0 + lines.length * 16}" text-anchor="middle" dominant-baseline="middle" class="node-sub">${esc(sub)}</text>` : ''}
          ${n.type === 'decision' ? routeLines(n).map((l, i) => `<text x="0" y="${t.h / 2 + 16 + i * 14}" text-anchor="middle" class="node-route" ${l.id ? `data-edge="${esc(l.id)}"` : ''}>${esc(l.text)}</text>`).join('') : ''}
          ${n.instructions ? `<text x="${-t.w / 2 + 8}" y="${-t.h / 2 + 12}" class="node-sub" title="Has instructions">✎</text>` : ''}
          ${n.type !== 'end' ? `<circle class="port" data-port="${esc(n.id)}" cx="${t.w / 2}" cy="0" r="7"/>` : ''}</g>`;
      }).join('');
    }

    // ---- interactions ----
    let drag = null;
    const pt = (e) => { const r = svg.getBoundingClientRect(); return { x: (e.clientX - r.left - view.x) / view.k, y: (e.clientY - r.top - view.y) / view.k }; };
    svg.addEventListener('pointerdown', (e) => {
      svg.focus();
      const port = e.target.closest('[data-port]'), nodeEl = e.target.closest('[data-node]'), edgeEl = e.target.closest('[data-edge]');
      if (port) drag = { mode: 'connect', from: port.dataset.port };
      else if (nodeEl) {
        const n = g.nodes.find(x => x.id === nodeEl.dataset.node), p = pt(e);
        drag = { mode: 'node', node: n, dx: p.x - n.x, dy: p.y - n.y, moved: false };
        sel = { kind: 'node', id: n.id }; draw(); drawProps();
      } else if (edgeEl) { sel = { kind: 'edge', id: edgeEl.dataset.edge }; draw(); drawProps(); return; }
      else drag = { mode: 'pan', sx: e.clientX - view.x, sy: e.clientY - view.y, moved: false };
      svg.setPointerCapture(e.pointerId);
    });
    svg.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const p = pt(e);
      if (drag.mode === 'node') { drag.node.x = Math.round((p.x - drag.dx) / 10) * 10; drag.node.y = Math.round((p.y - drag.dy) / 10) * 10; drag.moved = true; draw(); }
      else if (drag.mode === 'pan') { view.x = e.clientX - drag.sx; view.y = e.clientY - drag.sy; drag.moved = true; applyView(); }
      else { const a = g.nodes.find(x => x.id === drag.from); $('#flGhost').setAttribute('d', `M${a.x + NODE_TYPES[a.type].w / 2},${a.y} L${p.x},${p.y}`); }
    });
    svg.addEventListener('pointerup', (e) => {
      if (!drag) return;
      if (drag.mode === 'node' && drag.moved) touch();
      if (drag.mode === 'pan' && !drag.moved) { sel = null; draw(); drawProps(); }
      if (drag.mode === 'connect') {
        $('#flGhost').setAttribute('d', '');
        const p = pt(e);
        const target = g.nodes.find(n => n.id !== drag.from && Math.abs(n.x - p.x) < NODE_TYPES[n.type].w / 2 + 6 && Math.abs(n.y - p.y) < NODE_TYPES[n.type].h / 2 + 6);
        if (target && target.type !== 'start' && !g.edges.some(x => x.from === drag.from && x.to === target.id)) {
          const id = uid('e'); g.edges.push({ id, from: drag.from, to: target.id, label: '', condition: '' });
          sel = { kind: 'edge', id }; touch(); draw(); drawProps();
        }
      }
      drag = null;
    });
    svg.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = svg.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
      const k = Math.min(2.5, Math.max(0.25, view.k * (e.deltaY < 0 ? 1.1 : 0.9)));
      view.x = mx - (mx - view.x) * (k / view.k); view.y = my - (my - view.y) * (k / view.k); view.k = k; applyView();
    }, { passive: false });
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); save(); return; }
      if ((e.key === 'Delete' || e.key === 'Backspace') && sel && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); removeSel(); }
    };
    const beforeUnload = (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } };
    document.addEventListener('keydown', onKey); window.addEventListener('beforeunload', beforeUnload);
    FB.cleanup.push(() => { document.removeEventListener('keydown', onKey); window.removeEventListener('beforeunload', beforeUnload); });

    function removeSel() {
      if (!sel) return;
      if (sel.kind === 'node') {
        const n = g.nodes.find(x => x.id === sel.id);
        if (n && n.type === 'start') { toast('The Start step cannot be removed', 'error'); return; }
        g.nodes = g.nodes.filter(x => x.id !== sel.id);
        g.edges = g.edges.filter(x => x.from !== sel.id && x.to !== sel.id);
      } else g.edges = g.edges.filter(x => x.id !== sel.id);
      sel = null; touch(); draw(); drawProps();
    }

    async function save() {
      try {
        const r = await FB.api.put('/admin/flows/' + flow.id, { note: $('#flNote').value, name: flow.name, description: flow.description, graph: g, doc: flow.doc, area_id: flow.area_id, owner_id: flow.owner_id, status: flow.status, review_months: flow.review_months });
        dirty = false; $('#flSave').textContent = 'Save'; $('#flNote').value = ''; $('#flVer').textContent = r.version;
        if (r.status !== flow.status) { flow.status = r.status; }
        const rs = (r.graph.nodes || []).find(n => n.type === 'start'), ls = g.nodes.find(n => n.type === 'start'); if (rs && ls && rs.publicToken !== ls.publicToken) { if (rs.publicToken) ls.publicToken = rs.publicToken; else delete ls.publicToken; }
        $('#flStatus').innerHTML = FB.org.status(flow.status);
        if (r.note) toast(r.note, 'warn'); else if (r.issues.length) toast('Saved, but: ' + r.issues[0], 'warn'); else toast('Flow saved – running processes keep their own version', 'ok');
        drawProps();
      } catch (e) { toast(e.message, 'error'); }
    }

    // ---- history: earlier versions, to look at or restore ----
    async function history() {
      const list = await FB.api.get('/admin/flows/' + flow.id + '/versions');
      const m = FB.ui.modal('Version history', `<p class="muted small">Every saved change of the flow. Restoring makes that version the new current one (running processes keep theirs).</p><div class="table-wrap"><table class="grid"><thead><tr><th>Version</th><th>Saved</th><th>By</th><th>What changed</th><th>Steps</th><th></th></tr></thead><tbody>${list.map((v, i) => `<tr><td>v${v.version}${i === 0 ? ' <span class="muted">(current)</span>' : ''}</td><td>${esc(FB.ui.fmtDate(v.saved_at))}</td><td>${esc(v.who || '–')}</td><td>${v.note ? `<b>${esc(v.note)}</b><br>` : ''}<span class="small">${(v.changes || []).length ? v.changes.map(esc).join('<br>') : '<span class="muted">–</span>'}</span></td><td>${v.steps}</td><td>${i === 0 ? '' : `<button class="btn small" data-restore="${v.id}">Restore</button>`}</td></tr>`).join('')}</tbody></table></div>`, { wide: true });
      $$('[data-restore]', m.root).forEach(b => b.onclick = async () => {
        if (dirty && !confirm('You have unsaved changes; they will be lost. Restore anyway?')) return;
        try { await FB.api.post('/admin/flows/' + flow.id + '/restore', { versionId: Number(b.dataset.restore) }); dirty = false; m.close(); toast('Version restored', 'ok'); FB.render(); } catch (e) { toast(e.message, 'error'); }
      });
    }

    // ---- properties panel ----
    /** The fields a rule on an arrow can look at: everything the forms of this process collect, the object it works on, calculations, and who started it. */
    /** The routes of a decision in a few short lines under it on the canvas: "bedrag > 500 → Ter goedkeuring". */
    function routeLines(n) {
      const cut = (x, m) => (x.length > m ? x.slice(0, m - 1) + '…' : x), name = (id) => (g.nodes.find(x => x.id === id) || { name: '?' }).name;
      const out = g.edges.filter(e => e.from === n.id), rules = out.filter(e => e.condition), other = out.find(e => !e.condition);
      const lines = rules.slice(0, 3).map(e => ({ id: e.id, text: cut(e.label ? e.label : e.condition, 22) + ' → ' + cut(name(e.to), 16) }));
      if (rules.length > 3) lines.push({ text: '… +' + (rules.length - 3) });
      if (other) lines.push({ id: other.id, text: (rules.length ? 'otherwise' : 'always') + ' → ' + cut(name(other.to), 16) });
      return lines;
    }
    /** The routes of a decision as a list: "If … go to …", in the order they are checked, then "Otherwise". No need to select arrows. */
    function mountRoutes(n, host) {
      const outs = () => g.edges.filter(e => e.from === n.id), mine = new Set(), isRule = (e) => e.condition || mine.has(e.id);
      const targets = () => g.nodes.filter(x => x.type !== 'start' && x.id !== n.id);
      const pick = (e) => `<select data-to="${esc(e.id)}" aria-label="Go to"><option value="">– go to… –</option>${targets().map(x => `<option value="${esc(x.id)}" ${x.id === e.to ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>`;
      const draw2 = () => {
        const all = outs(), cond = all.filter(isRule), other = all.filter(e => !isRule(e));
        host.innerHTML = `<ol class="routes">${cond.map((e, i) => `<li class="route" data-r="${esc(e.id)}"><div class="route-head"><b>If</b><span class="route-move"><button type="button" class="icon-btn" data-up="${esc(e.id)}" ${i ? '' : 'disabled'} title="Check this one earlier" aria-label="Move up">↑</button><button type="button" class="icon-btn" data-down="${esc(e.id)}" ${i < cond.length - 1 ? '' : 'disabled'} title="Check this one later" aria-label="Move down">↓</button><button type="button" class="icon-btn danger" data-rm="${esc(e.id)}" title="Remove this route" aria-label="Remove route">×</button></span></div>
          <div data-cond="${esc(e.id)}"></div><div class="route-to"><b>then go to</b> ${pick(e)}</div></li>`).join('')}</ol>
          <div class="route otherwise"><div class="route-head"><b>${cond.length ? 'Otherwise' : 'Always'}</b> ${cond.length ? '<span class="small muted">(when none of the above fits)</span>' : ''}</div>
          ${other.map(e => `<div class="route-to"><b>go to</b> ${pick(e)} ${other.length > 1 ? `<button type="button" class="icon-btn danger" data-rm="${esc(e.id)}" aria-label="Remove route">×</button>` : ''}</div>`).join('') || '<div class="route-to"><button type="button" class="btn small" data-addother>+ Choose where it goes next</button></div>'}
          ${other.length > 1 ? '<p class="err">Only one “Otherwise” is possible. Give the others a rule or remove them.</p>' : ''}</div>
          <button type="button" class="btn small" data-addroute>+ Add a route</button>${all.length ? '' : '<p class="small muted">No routes yet. You can also draw arrows from this step on the canvas.</p>'}`;
        cond.forEach(e => FB.cond.render($(`[data-cond="${e.id}"]`, host), { expr: e.condition || '', fields: ruleFields(), empty: 'Choose a rule: when should this route be taken?', onChange: (x) => { e.condition = x || ''; if (!x) delete e.condition; touch(); draw(); } }));
        $$('[data-to]', host).forEach(sel => sel.onchange = () => { const e = g.edges.find(x => x.id === sel.dataset.to); if (!sel.value) return; e.to = sel.value; touch(); draw(); draw2(); });
        $$('[data-rm]', host).forEach(b => b.onclick = () => { g.edges = g.edges.filter(x => x.id !== b.dataset.rm); touch(); draw(); draw2(); });
        const swap = (id, d) => { const c = outs().filter(isRule), i = c.findIndex(e => e.id === id), j = i + d; if (i < 0 || j < 0 || j >= c.length) return; const a = g.edges.indexOf(c[i]), b = g.edges.indexOf(c[j]); [g.edges[a], g.edges[b]] = [g.edges[b], g.edges[a]]; touch(); draw2(); };
        $$('[data-up]', host).forEach(b => b.onclick = () => swap(b.dataset.up, -1)); $$('[data-down]', host).forEach(b => b.onclick = () => swap(b.dataset.down, 1));
        const add = (conditional) => { const t = targets().find(x => !outs().some(o => o.to === x.id)) || targets()[0]; if (!t) { toast('Add another step first', 'warn'); return; } const id = uid('e'); g.edges.push({ id, from: n.id, to: t.id, label: '' }); if (conditional) mine.add(id); touch(); draw(); draw2(); };
        $('[data-addroute]', host).onclick = () => add(true); const ao = $('[data-addother]', host); if (ao) ao.onclick = () => add(false);
      };
      draw2();
    }
    function ruleFields() {
      const out = new Map(), formsUsed = [];
      const add = (key, label, type, options) => { if (!out.has(key)) out.set(key, { key, label, type, options }); };
      for (const n of g.nodes) {
        if (n.formId && ['start', 'task'].includes(n.type)) { const f = forms.find(x => x.id === Number(n.formId)); if (f && !formsUsed.includes(f)) formsUsed.push(f); }
        if (n.type === 'action') FB.logic.assignments(n.assignments).forEach(a => add(a.name, a.name + ' (calculated)', 'calc'));
      }
      const labelCount = {}; formsUsed.forEach(f => f.fields.forEach(x => { if (x.type !== 'heading') labelCount[x.label] = (labelCount[x.label] || 0) + 1; }));
      for (const f of formsUsed) for (const x of f.fields) if (x.type !== 'heading') add(x.key, labelCount[x.label] > 1 ? x.label + ' (' + f.name + ')' : x.label, x.type, x.options);
      const st = g.nodes.find(n => n.type === 'start'), sf = st && st.subjectForm ? forms.find(x => x.id === Number(st.subjectForm)) : null;
      if (sf) sf.fields.filter(x => x.type !== 'heading').forEach(x => add('subject.' + x.key, sf.name + ': ' + x.label, x.type, x.options));
      (meta.categories || []).forEach(c => add('initiator.' + c.toLowerCase().replace(/[^a-z0-9]+/g, '_'), 'Person who started: ' + c, 'text'));
      return [...out.values()];
    }

    function varsHint() {
      const names = new Set(['initiator.name', 'initiator.department', 'initiator.function']);
      for (const n of g.nodes) {
        if (n.type === 'task' && n.formId) { const f = forms.find(x => x.id === Number(n.formId)); if (f) f.fields.forEach(x => { if (x.type !== 'heading') names.add(x.key); if (x.type === 'record' || x.type === 'person') names.add(x.key + '_label'); }); }
        if (n.type === 'action') FB.logic.assignments(n.assignments).forEach(a => names.add(a.name));
      }
      return `<div class="hint vars">Variables: ${[...names].map(v => `<code>${esc(v)}</code>`).join(' ')}</div>`;
    }

    function drawProps() {
      const box = $('#flProps');
      if (!sel) {
        const errs = FB.logic.lintFlow(g, formIds, forms);
        const startFieldsHtml = () => {
          const st0 = g.nodes.find(n => n.type === 'start'), f0 = st0 && st0.formId ? forms.find(f => f.id === Number(st0.formId)) : null;
          if (!f0) return '';
          const some = Array.isArray(st0.fields) && st0.fields.length, list = f0.fields.filter(f => f.type !== 'heading');
          return `<fieldset class="step-input"><legend>Input in the request</legend>
            <label class="check"><input type="radio" name="stIn" value="all" ${some ? '' : 'checked'}><span>All fields of the form</span></label>
            <label class="check"><input type="radio" name="stIn" value="some" ${some ? 'checked' : ''}><span>Only these fields</span></label>
            ${some ? `<div class="field-pick">${list.map(f => `<label class="check"><input type="checkbox" data-pick="${esc(f.key)}" ${st0.fields.includes(f.key) ? 'checked' : ''}><span>${esc(f.label || f.key)}${f.required ? ' *' : ''} <small class="muted">${esc(f.type)}</small></span></label>`).join('')}</div>
            <p class="hint">The other fields of this form are filled in at later steps.</p>` : ''}</fieldset>`;
        };
        box.innerHTML = `<h4>Organise</h4><div id="flOrg"></div><h4>Process handbook</h4>
          <label>Description<textarea data-d="description" rows="2">${esc(flow.description || '')}</textarea></label>
          <label>Purpose<textarea data-doc="purpose" rows="2">${esc(flow.doc.purpose || '')}</textarea></label>
          <div class="row2"><label>Process owner<input data-doc="owner" value="${esc(flow.doc.owner || '')}"></label><label>Scope<input data-doc="scope" value="${esc(flow.doc.scope || '')}"></label></div>
          <label>Records &amp; retention<input data-doc="records" value="${esc(flow.doc.records || '')}"></label>
          <label>Who can start <small class="muted">(tags, empty = everyone)</small>${multiSelect('id="stTags"', FB.tagItems(), (g.nodes.find(n => n.type === 'start') || {}).startTags)}</label>
          <h4>Input</h4>
          <label>Works on <small class="muted">(an object, such as a machine: whoever starts the process chooses which one; formulas read it as <code>subject</code>)</small><select id="stSubject"><option value="">– nothing –</option>${forms.filter(f => f.is_class && f.status !== 'archived').map(f => `<option value="${f.id}" ${Number((g.nodes.find(n => n.type === 'start') || {}).subjectForm) === f.id ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}</select></label>
          <label>Request form <small class="muted">(what whoever starts this process fills in – in the app, through the API, or on a public web form)</small><select id="stForm"><option value="">– none –</option>${forms.filter(f => f.status !== 'archived').map(f => `<option value="${f.id}" ${Number((g.nodes.find(n => n.type === 'start') || {}).formId) === f.id ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}</select></label>
          ${startFieldsHtml()}
          <label class="check"><input type="checkbox" id="stPublic" ${(g.nodes.find(n => n.type === 'start') || {}).publicEnabled ? 'checked' : ''}><span>Public web form: anyone with the link can send this request, without signing in</span></label>
          ${(g.nodes.find(n => n.type === 'start') || {}).publicToken ? `<div class="link-row"><input readonly class="mono" id="stLink" value="${esc(location.origin + '/app/#/request/' + g.nodes.find(n => n.type === 'start').publicToken)}"><button type="button" class="btn small" id="stCopy">Copy</button></div><p class="hint">The link works once this process is <b>active</b>. Remove the tick to close the form.</p>` : ''}
          <label>Process title <small class="muted">(formula)</small><input id="stTitle" class="mono" value="${esc((g.nodes.find(n => n.type === 'start') || {}).title || '')}" placeholder='"Leave " & initiator.name'></label>
          <h4>Check</h4>${errs.length ? `<ul class="issues">${errs.map(e => `<li>${esc(e)}</li>`).join('')}</ul>` : '<p class="ok-text">✓ This flow is ready to run.</p>'}
          <p class="hint"><b>Task</b>: a person fills a form. <b>Any step can branch</b>: in its panel, add routes with a rule; the first rule that is true wins, otherwise the “Otherwise” route. <b>Calculate</b>: set variables. <b>Record</b>: create or update a record in any form. <b>Webhook</b>: send data to another system (Teams, Slack, ERP…).</p>`;
        FB.org.bar($('#flOrg', box), flow, { review: true }, touch);
        $$('[data-d]', box).forEach(i => i.oninput = () => { flow.description = i.value; touch(); });
        $$('[data-doc]', box).forEach(i => i.oninput = () => { flow.doc[i.dataset.doc] = i.value; touch(); });
        const s = g.nodes.find(n => n.type === 'start');
        $('#stTags', box).onchange = (e) => { s.startTags = [...e.target.selectedOptions].map(o => Number(o.value)); touch(); };
        $('#stTitle', box).oninput = (e) => { s.title = e.target.value; touch(); };
        $('#stSubject', box).onchange = (e) => { if (e.target.value) s.subjectForm = Number(e.target.value); else delete s.subjectForm; touch(); drawProps(); };
        $('#stForm', box).onchange = (e) => { s.formId = e.target.value ? Number(e.target.value) : null; delete s.fields; touch(); drawProps(); };
        $$('[name="stIn"]', box).forEach(r => r.onchange = () => {
          const f0 = s.formId ? forms.find(f => f.id === Number(s.formId)) : null;
          if (r.value === 'all' || !f0) delete s.fields; else s.fields = f0.fields.filter(f => f.type !== 'heading').map(f => f.key);
          touch(); drawProps();
        });
        $$('[data-pick]', box).forEach(cb => cb.onchange = () => { s.fields = $$('[data-pick]', box).filter(x => x.checked).map(x => x.dataset.pick); if (!s.fields.length) delete s.fields; touch(); if (!s.fields) drawProps(); });

        $('#stPublic', box).onchange = (e) => { s.publicEnabled = e.target.checked; touch(); if (!s.publicEnabled) delete s.publicToken; drawProps(); if (s.publicEnabled) toast('Save to create the public link', 'ok'); };
        const cp = $('#stCopy', box); if (cp) cp.onclick = () => { navigator.clipboard.writeText($('#stLink', box).value).then(() => toast('Link copied', 'ok')); };
        return;
      }
      if (sel.kind === 'edge') {
        const e = g.edges.find(x => x.id === sel.id); if (!e) { sel = null; drawProps(); return; }
        box.innerHTML = `<h4>Arrow</h4>
          <label>Label<input data-e="label" value="${esc(e.label || '')}" placeholder="e.g. Yes"></label>
          <div class="lbl-row"><b>When is this arrow taken?</b></div><div id="edgeCond"></div>
          <div class="err" id="eErr"></div><button class="btn danger small" id="delSel">Delete arrow</button>`;
        $$('[data-e]', box).forEach(inp => inp.oninput = () => { e[inp.dataset.e] = inp.value; touch(); draw(); });
        FB.cond.render($('#edgeCond', box), { expr: e.condition || '', fields: ruleFields(), empty: 'No rule: this arrow is taken when no other arrow from this step matches (“otherwise”).',
          onChange: (x) => { if (x) e.condition = x; else delete e.condition; touch(); draw(); $('#eErr').textContent = x ? (FB.expr.check(x) || '') : ''; } });
        $('#delSel').onclick = removeSel;
        return;
      }
      const n = g.nodes.find(x => x.id === sel.id); if (!n) { sel = null; drawProps(); return; }
      const a = n.assignee || { type: 'initiator' };
      const formSel = (label) => `<label>${label}<select data-n="formId"><option value="">— choose form —</option>${forms.filter(f => f.status !== 'archived').map(f => `<option value="${f.id}" ${Number(n.formId) === f.id ? 'selected' : ''}>${esc(f.name)}${f.status === 'draft' ? ' (draft)' : ''}</option>`).join('')}</select></label>
        <div class="form-links">${n.formId ? '<button type="button" class="btn small" id="editForm">Edit this form</button>' : ''}<button type="button" class="btn small ghost" id="newForm" ${FB.isAdmin() ? '' : 'hidden'}>+ New form for this step</button></div>`;
      const target = n.formId ? forms.find(f => f.id === Number(n.formId)) : null;
      /** Which fields of the form this step asks, and who may see what it collects. */
      const stepInputHtml = () => {
        if (!target) return '';
        const some = Array.isArray(n.fields) && n.fields.length, list = target.fields.filter(f => f.type !== 'heading');
        return `<fieldset class="step-input"><legend>Input at this step</legend>
          <label class="check"><input type="radio" name="stIn" value="all" ${some ? '' : 'checked'}><span>All fields of the form</span></label>
          <label class="check"><input type="radio" name="stIn" value="some" ${some ? 'checked' : ''}><span>Only these fields</span></label>
          ${some ? `<div class="field-pick">${list.map(f => `<label class="check"><input type="checkbox" data-pick="${esc(f.key)}" ${n.fields.includes(f.key) ? 'checked' : ''}><span>${esc(f.label || f.key)}${f.required ? ' *' : ''} <small class="muted">${esc(f.type)}</small></span></label>`).join('')}</div>
          <p class="hint">Fields that are not asked here are filled in at another step. Together the steps fill in one form for each case.</p>` : ''}</fieldset>`;
      };
      const visHtml = () => {
        const v = n.visibleTo || { type: 'everyone' };
        return `<label>Who can see what this step collects<select id="vType"><option value="everyone" ${v.type === 'everyone' ? 'selected' : ''}>Everyone who can see the case</option>
          <option value="doer" ${v.type === 'doer' ? 'selected' : ''}>Only the person who does this step</option><option value="tags" ${v.type === 'tags' ? 'selected' : ''}>Only people with tags…</option></select></label>
          ${v.type === 'tags' ? `<label>Must have all of these tags${multiSelect('id="vTags"', FB.tagItems(), v.tagIds)}</label>` : ''}
          <p class="hint">Administrators and the process owner always see everything.</p>`;
      };
      box.innerHTML = `<h4>${esc(NODE_TYPES[n.type].label)}</h4>
        <label>Name<input data-n="name" value="${esc(n.name)}"></label>
        ${n.type === 'task' ? `${formSel('Form')}${stepInputHtml()}
          <label>Assigned to<select id="aType">
            <option value="initiator" ${a.type === 'initiator' ? 'selected' : ''}>Person who started the process</option>
            <option value="tags" ${a.type === 'tags' ? 'selected' : ''}>Everyone with tags…</option>
            <option value="person" ${a.type === 'person' ? 'selected' : ''}>A specific person…</option>
            <option value="attr" ${a.type === 'attr' ? 'selected' : ''}>Everyone whose attribute is…</option>
            <option value="field" ${a.type === 'field' ? 'selected' : ''}>Person chosen in an earlier form field…</option></select></label>
          ${a.type === 'tags' ? `<label>Must have all of these tags${multiSelect('id="aTags"', FB.tagItems(), a.tagIds)}</label>
            <label>…and share these with the initiator${multiSelect('id="aSame"', meta.categories.map(c => ({ value: c, label: c })), a.sameAs)}</label>
            <p class="hint">Function: Manager + same Department → the initiator's own manager.</p>` : ''}
          ${a.type === 'attr' ? (() => { const pfs = meta.personFields || [], pf = pfs.find(x => x.key === a.key); return pfs.length ? `<div class="row2"><label>Attribute<select id="aAttr"><option value="">– choose –</option>${pfs.map(x => `<option value="${esc(x.key)}" ${a.key === x.key ? 'selected' : ''}>${esc(x.label)}</option>`).join('')}</select></label>
            <label>is${pf && (pf.type === 'select' || pf.type === 'radio') ? `<select id="aAttrVal"><option value="">– choose –</option>${(pf.options || []).map(o => `<option ${String(a.value) === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>` : `<input id="aAttrVal" value="${esc(a.value ?? '')}">`}</label></div><p class="hint">Everyone with this attribute value can pick the task up, for example job title = Metrologist.</p>` : '<p class="hint">No person attributes yet. Define them under People &amp; tags › Attributes.</p>'; })() : ''}
          ${a.type === 'person' ? `<label>Person<select id="aPerson">${meta.people.map(p => `<option value="${p.id}" ${Number(a.personId) === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>` : ''}
          ${a.type === 'field' ? `<label>Field key of a Person field<input id="aField" class="mono" value="${esc(a.field || '')}" placeholder="e.g. budget_holder"></label>` : ''}
          <label>Due after (hours) <small class="muted">overdue tasks are flagged and a reminder is sent</small><input type="number" min="0" data-n="dueHours" value="${esc(n.dueHours || '')}"></label>${visHtml()}` : ''}
        ${n.type === 'action' ? `<label>Formulas <small class="muted">(one per line: name = formula)</small><textarea data-n="assignments" rows="5" class="mono" placeholder='status = "Auto-approved"&#10;cost = days * 8 * 45'>${esc(n.assignments || '')}</textarea></label>` : ''}
        ${n.type === 'record' ? `${formSel('Form')}
          <label>Mode<select data-n="mode"><option value="create" ${n.mode !== 'update' ? 'selected' : ''}>Create a new record</option><option value="update" ${n.mode === 'update' ? 'selected' : ''}>Update an existing record</option></select></label>
          ${n.mode === 'update' ? `<label>Id of the record to update <small class="muted">(formula, e.g. a Link-to-record field)</small><input data-n="recordId" class="mono" value="${esc(n.recordId || '')}" placeholder="supplier"></label>` : ''}
          <label>Field values <small class="muted">(field = formula)</small><textarea data-n="mapping" rows="6" class="mono" placeholder="item = item&#10;amount = total_incl">${esc(n.mapping || '')}</textarea></label>
          ${target ? `<p class="hint">Fields of ${esc(target.name)}: ${target.fields.filter(f => f.type !== 'heading').map(f => `<code>${esc(f.key)}</code>`).join(' ')}</p>` : ''}` : ''}
        ${n.type === 'webhook' ? `<label>URL <small class="muted">(https://…)</small><input data-n="url" class="mono" value="${esc(n.url || '')}" placeholder="https://hooks.example.com/…"></label>
          <label>Data to send <small class="muted">(name = formula, empty = all variables)</small><textarea data-n="mapping" rows="4" class="mono" placeholder='text = "New order: " & item'>${esc(n.mapping || '')}</textarea></label>` : ''}
        ${n.type === 'wait' ? `<label>Wait for<span class="row2"><input type="number" min="1" data-n="waitAmount" value="${esc(n.waitAmount || 1)}"><select data-n="waitUnit"><option value="days" ${n.waitUnit !== 'hours' ? 'selected' : ''}>days</option><option value="hours" ${n.waitUnit === 'hours' ? 'selected' : ''}>hours</option></select></span></label><p class="hint">The case continues by itself when the time is over. Waiting times are checked every hour.</p>` : ''}
        ${n.type !== 'end' ? '<h4>Where does it go next?</h4><p class="hint">Any step can branch: add a route with a rule. Ordovia checks the routes from top to bottom; the first one that fits is taken, and if none fits the case takes “Otherwise”.</p><div id="routes"></div>' : ''}
        ${n.type === 'end' ? `<p class="hint">The name of this End becomes the <code>outcome</code> of the process.</p>
          <label class="check"><input type="checkbox" id="enNotify" ${n.notifyUrl !== undefined ? 'checked' : ''}><span>Send a notification when a case ends here</span></label>
          ${n.notifyUrl !== undefined ? `<label>Address <small class="muted">(https; a Teams workflow, Power Automate “When an HTTP request is received”, or any system)</small><input data-n="notifyUrl" class="mono" value="${esc(n.notifyUrl || '')}" placeholder="https://…"></label>
          <label>Message format<select data-n="notifyFormat"><option value="json" ${n.notifyFormat !== 'teams' ? 'selected' : ''}>Plain JSON (Power Automate, Zapier, your own system)</option><option value="teams" ${n.notifyFormat === 'teams' ? 'selected' : ''}>Microsoft Teams card</option></select></label>
          <p class="hint">The message says which case ended with which outcome and links back to the case.</p>` : ''}` : ''}
        ${['task', 'decision', 'action', 'record', 'webhook'].includes(n.type) ? `<label>Instructions / work instruction <small class="muted">(shown in the task and the handbook)</small><textarea data-n="instructions" rows="4">${esc(n.instructions || '')}</textarea></label>` : ''}
        ${['task', 'decision', 'action', 'record', 'webhook'].includes(n.type) ? '<h4>Links at this step</h4><p class="hint">Norms (with the chapter), documents, photos, objects or other processes this step needs. Save a new step before linking it.</p><div id="stepLinks"></div>' : ''}
        ${n.type !== 'start' ? '<button class="btn danger small" id="delSel">Delete step</button>' : '<p class="hint">Click the background to edit who can start this process and its title.</p>'}
        <div class="err" id="nErr"></div>${varsHint()}`;
      if (n.type !== 'end') mountRoutes(n, $('#routes', box));
      $$('[data-n]', box).forEach(inp => inp.addEventListener(inp.tagName === 'SELECT' ? 'change' : 'input', () => {
        const p = inp.dataset.n;
        if (p === 'formId') delete n.fields;
        n[p] = p === 'formId' ? (inp.value ? Number(inp.value) : null) : p === 'dueHours' ? (inp.value ? Number(inp.value) : null) : p === 'waitAmount' ? Number(inp.value) : inp.value;
        if (['assignments', 'mapping'].includes(p)) $('#nErr').textContent = FB.logic.assignments(inp.value).map(x => FB.expr.check(x.expr) && `${x.name}: ${FB.expr.check(x.expr)}`).filter(Boolean).join(' · ');
        touch(); draw();
        if (p === 'mode' || (p === 'formId' && n.type === 'record')) drawProps();
      }));
      if ($('#stepLinks', box) && flow.id) FB.org.links($('#stepLinks', box), { type: 'flow', id: flow.id, sub: n.id }, { bare: true, outLabel: 'This step needs', hideIn: true });
      // which chapter / page of each linked document matters at this step
      const drawSecs = () => {
        const host = $('#docSecs', box); if (!host) return;
        host.innerHTML = (n.docIds || []).map(id => { const d = (meta.documents || []).find(x => x.id === Number(id)); return d ? `<label class="doc-sec">${esc(d.name)} › <input data-sec="${d.id}" maxlength="80" value="${esc((n.docSections || {})[d.id] || '')}" placeholder="chapter or page, e.g. 4.2 Cleaning"></label>` : ''; }).join('');
        $$('[data-sec]', host).forEach(i => i.oninput = () => { n.docSections = n.docSections || {}; if (i.value.trim()) n.docSections[i.dataset.sec] = i.value; else delete n.docSections[i.dataset.sec]; if (!Object.keys(n.docSections).length) delete n.docSections; touch(); });
      };
      drawSecs();
      const dd = $('[data-docs]', box); if (dd) dd.onchange = () => { n.docIds = [...dd.selectedOptions].map(o => Number(o.value)); if (!n.docIds.length) delete n.docIds; if (n.docSections) { for (const k of Object.keys(n.docSections)) if (!(n.docIds || []).includes(Number(k))) delete n.docSections[k]; if (!Object.keys(n.docSections).length) delete n.docSections; } touch(); drawSecs(); };
      const en = $('#enNotify', box); if (en) en.onchange = () => { if (en.checked) n.notifyUrl = ''; else { delete n.notifyUrl; delete n.notifyFormat; } touch(); drawProps(); };
      const nf = $('#newForm', box), ef = $('#editForm', box);
      if (nf) nf.onclick = async () => {   // a form for this step, named after it, in the process's area; add its fields next
        try {
          const r = await FB.api.post('/admin/forms', { name: n.name || 'New form', area_id: flow.area_id || null });
          await FB.loadMeta(); forms.splice(0, forms.length, ...FB.state.meta.forms);
          n.formId = r.id; touch(); draw(); drawProps(); toast('Form created. Choose “Edit this form” to add its fields.', 'ok');
        } catch (e) { toast(e.message, 'error'); }
      };
      if (ef) ef.onclick = async () => { if (dirty) await save(); FB.go('#/admin/forms/' + n.formId); };
      const at = $('#aType', box);
      if (at) at.onchange = () => { n.assignee = { type: at.value }; if (at.value === 'person' && meta.people[0]) n.assignee.personId = meta.people[0].id; touch(); draw(); drawProps(); };
      const upd = () => {
        n.assignee = { type: a.type };
        if ($('#aTags', box)) n.assignee.tagIds = [...$('#aTags', box).selectedOptions].map(o => Number(o.value));
        if ($('#aSame', box)) n.assignee.sameAs = [...$('#aSame', box).selectedOptions].map(o => o.value);
        if ($('#aPerson', box)) n.assignee.personId = Number($('#aPerson', box).value);
        if ($('#aField', box)) n.assignee.field = $('#aField', box).value.trim();
        if ($('#aAttr', box)) { n.assignee.key = $('#aAttr', box).value; const pf = (meta.personFields || []).find(x => x.key === n.assignee.key); n.assignee.label = pf ? pf.label : n.assignee.key; n.assignee.value = $('#aAttrVal', box) ? $('#aAttrVal', box).value : ''; }
        touch();
      };
      ['#aTags', '#aSame', '#aPerson', '#aField', '#aAttr', '#aAttrVal'].forEach(s => { const x = $(s, box); if (x) x.addEventListener(x.tagName === 'INPUT' ? 'input' : 'change', upd); });
      // input at this step: all fields, or only chosen ones
      $$('[name="stIn"]', box).forEach(r => r.onchange = () => {
        if (r.value === 'all') delete n.fields; else n.fields = target.fields.filter(f => f.type !== 'heading').map(f => f.key);
        touch(); draw(); drawProps();
      });
      $$('[data-pick]', box).forEach(cb => cb.onchange = () => {
        n.fields = $$('[data-pick]', box).filter(x => x.checked).map(x => x.dataset.pick);
        if (!n.fields.length) delete n.fields;
        touch(); draw(); if (!n.fields) drawProps();
      });
      // who may see what this step collects
      const vt = $('#vType', box);
      if (vt) vt.onchange = () => { if (vt.value === 'everyone') delete n.visibleTo; else n.visibleTo = vt.value === 'tags' ? { type: 'tags', tagIds: [] } : { type: vt.value }; touch(); drawProps(); };
      const vtags = $('#vTags', box);
      if (vtags) vtags.onchange = () => { n.visibleTo = { type: 'tags', tagIds: [...vtags.selectedOptions].map(o => Number(o.value)) }; touch(); };
      const d = $('#delSel', box); if (d) d.onclick = removeSel;
    }

    applyView(); draw(); drawProps();
    FB.whenShown(fit);
  };
})();
