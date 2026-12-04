/* Test mode for a process: walk through it as different people and see what each of them sees.
 * Nothing is saved and nothing is sent: the server replays the steps in memory with the real engine and the real rules.
 * It tests what is on screen in the designer, including changes that are not saved yet. */
(function () {
  'use strict';
  const FB = window.FB;
  const { esc, $, $$, toast, modal } = FB.ui;
  const api = FB.api;

  FB.testProcess = (flow, graph) => {
    const box = document.createElement('div');
    const m = modal('Test: ' + flow.name, box, { wide: true });
    const state = { initiatorId: null, viewAs: null, startData: null, steps: [] };
    const formById = (id) => FB.state.meta.forms.find(f => f.id === Number(id));
    let last = null, seq = 0;

    const ask = async () => {
      const my = ++seq;
      const r = await api.post('/admin/flows/' + flow.id + '/test', { graph, initiatorId: state.initiatorId, viewAs: state.viewAs, startData: state.startData, steps: state.steps });
      if (my !== seq) return;
      last = r; if (!state.initiatorId) state.initiatorId = r.initiator ? r.initiator.id : FB.state.user.id;
      if (!state.viewAs) state.viewAs = r.viewer ? r.viewer.id : state.initiatorId;
      draw();
    };
    const people = () => (last && last.people) || FB.state.meta.people;
    const select = (id, value, label) => `<label class="inline-label">${label}<select id="${id}">${people().map(p => `<option value="${p.id}" ${Number(value) === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>`;

    const caseFile = (r) => (r.entries.length ? r.entries.map(e => { const f = formById(e.form_id); return f ? `<div class="card prev"><div class="muted small">${esc(e.name)}${e.who ? ' · ' + esc(e.who) : ''}</div>${FB.forms.summary(f, e.data)}</div>` : ''; }).join('') : '<p class="muted">Nothing has been filled in yet.</p>')
      + (r.hiddenSteps ? `<p class="small muted">${r.hiddenSteps} step${r.hiddenSteps === 1 ? '' : 's'} not visible to ${esc(r.viewer.name)}.</p>` : '');

    function draw() {
      const r = last;
      const doneIds = new Set((r.entries || []).map(e => e.node_id)), openIds = new Set(r.open ? [r.open.nodeId] : []);
      const blocking = (r.issues || []);
      box.innerHTML = `<div class="test-banner"><b>Test mode</b> – nothing is saved and nothing is sent. This tests what is on screen in the designer, also changes you have not saved.
          <button class="btn small" id="tmReset">Start over</button>${state.steps.length ? '<button class="btn small" id="tmUndo">Undo last step</button>' : ''}</div>
        ${blocking.length ? `<ul class="issues">${blocking.map(i => `<li>${esc(i)}</li>`).join('')}</ul>` : ''}
        <div class="test-who">${select('tmInit', state.initiatorId, 'Started by')}${select('tmView', state.viewAs, 'You are looking as')}</div>
        <div class="test-grid"><div class="card mini-flow">${FB.flows.static(graph, doneIds, openIds)}</div><div id="tmStep"></div></div>
        <div class="two-col"><div><h3>Case file <span class="muted small">as ${esc(r.viewer ? r.viewer.name : '')} sees it</span></h3>${caseFile(r)}</div>
          <div><h3>What happened</h3><ol class="timeline">${(r.log || []).map(x => `<li>${esc(x)}</li>`).join('')}</ol>${r.vars && Object.keys(r.vars).length ? `<details><summary>Case data (administrators)</summary><pre class="code small">${esc(JSON.stringify(r.vars, null, 2))}</pre></details>` : ''}</div></div>`;
      $('#tmReset', box).onclick = () => { state.startData = null; state.steps = []; ask(); };
      const un = $('#tmUndo', box); if (un) un.onclick = () => { state.steps.pop(); ask(); };
      $('#tmInit', box).onchange = (e) => { state.initiatorId = Number(e.target.value); state.startData = null; state.steps = []; ask(); };
      $('#tmView', box).onchange = (e) => { state.viewAs = Number(e.target.value); ask(); };
      step(r, $('#tmStep', box));
    }

    async function step(r, host) {
      if (r.ok === false) { host.innerHTML = '<div class="card"><p>This process cannot be tested yet.</p></div>'; return; }
      if (r.stage === 'start') {
        host.innerHTML = `<div class="card"><h3>The request</h3><p class="muted small">What ${esc(r.initiator ? r.initiator.name : 'the person who starts it')} fills in to start the process.</p><div id="tmForm"></div></div>`;
        await FB.forms.open($('#tmForm', host), r.form, { context: { initiator: FB.profileOf(state.initiatorId || FB.state.user.id) }, submitLabel: 'Start the test', onSubmit: async (data) => { state.startData = data; await ask(); } });
        return;
      }
      if (r.stage === 'step' || (r.errors && Object.keys(r.errors).length) || (r.formErrors && r.formErrors.length)) {
        toast((r.formErrors && r.formErrors[0]) || Object.values(r.errors || {})[0] || 'Please check the form', 'error');
        if (r.stage === 'step') state.steps.pop(); else state.startData = null;
        return ask();
      }
      if (r.stage === 'done' || r.stage === 'stuck') {
        host.innerHTML = `<div class="card"><h3>${r.stage === 'done' ? 'The process finished' : 'The process got stuck'}</h3>${r.outcome ? `<p>Outcome: <b>${esc(r.outcome)}</b></p>` : ''}
          <p class="muted small">${state.steps.length} step${state.steps.length === 1 ? '' : 's'} done. Use “Undo last step” or “Start over” to try another route.</p></div>`;
        return;
      }
      const o = r.open;
      host.innerHTML = `<div class="card"><h3>${esc(o.name)}</h3><p class="small muted">Goes to: <b>${esc(o.assignee)}</b>${o.people.length ? ' · ' + o.people.map(p => esc(p.name)).join(', ') : ' · <span class="warn-text">nobody matches this rule</span>'}</p>
        ${o.instructions ? `<div class="card instructions"><p>${FB.ui.richText(o.instructions)}</p></div>` : ''}
        ${o.canDo ? '<div id="tmForm"></div>' : `<p>${esc(r.viewer.name)} does not have this task.</p>${o.people.length ? `<p><button class="btn" id="tmSwitch">Look as ${esc(o.people[0].name)}</button></p>` : ''}`}</div>`;
      const sw = $('#tmSwitch', host); if (sw) sw.onclick = () => { state.viewAs = o.people[0].id; ask(); };
      if (!o.canDo) return;
      const done = async (data) => { state.steps.push({ actorId: r.viewer.id, data }); await ask(); };
      if (!o.form) { $('#tmForm', host).innerHTML = '<button class="btn primary" id="tmDone">Mark as done</button>'; $('#tmDone', host).onclick = () => done({}); return; }
      await FB.forms.open($('#tmForm', host), o.form, { context: r.vars && Object.keys(r.vars).length ? r.vars : { initiator: FB.profileOf(state.initiatorId) }, submitLabel: 'Complete this step', onSubmit: done });
    }

    ask().catch(e => { toast(e.message, 'error'); m.close(); });
  };
})();
