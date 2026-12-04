/* Own classes: a kind of thing the company keeps track of (machine, supplier, vehicle, room…). Every one of them gets its own page,
 * can be picked in forms and be what a process works on. Process and Person are the two built-in classes; this makes new ones in one dialog. */
(function () {
  'use strict';
  const FB = window.FB;
  const { esc, $, $$, toast, modal } = FB.ui;
  const api = FB.api;

  const T = (key, label, type = 'text', x = {}) => ({ key, label, type, required: false, ...x });
  const PRESETS = [
    { id: 'machine', name: 'Machine', about: 'Equipment that needs service or calibration.', fields: [T('name', 'Name', 'text', { required: true }), T('machine_number', 'Machine number'), T('location', 'Location'), T('status', 'Status', 'select', { options: ['In service', 'Out of service'], default: '"In service"' }), T('next_service', 'Next service due', 'date')] },
    { id: 'supplier', name: 'Supplier', about: 'Companies you buy from.', fields: [T('name', 'Company name', 'text', { required: true }), T('contact', 'Contact person'), T('email', 'E-mail', 'email'), T('phone', 'Phone'), T('approved', 'Approved supplier', 'checkbox', { checkLabel: 'Passed the supplier assessment' })] },
    { id: 'vehicle', name: 'Vehicle', about: 'Cars, vans and other vehicles.', fields: [T('name', 'Name or plate', 'text', { required: true }), T('make', 'Make and model'), T('next_inspection', 'Next inspection', 'date'), T('notes', 'Notes', 'textarea')] },
    { id: 'location', name: 'Location', about: 'Sites, rooms and storage places.', fields: [T('name', 'Name', 'text', { required: true }), T('address', 'Address'), T('capacity', 'Capacity', 'number')] },
    { id: 'blank', name: '', about: 'Something else: start with a name and add what you need.', fields: [T('name', 'Name', 'text', { required: true })] },
  ];

  /** The starting fields in the language of the person making the class (labels, choices and the default choice). */
  const localize = (f) => ({ ...f, label: FB.t(f.label), ...(f.options ? { options: f.options.map(o => FB.t(o)) } : {}), ...(f.checkLabel ? { checkLabel: FB.t(f.checkLabel) } : {}), ...(f.default ? { default: '"' + FB.t(f.default.replace(/"/g, '')) + '"' } : {}) });
  FB.newClass = () => {
    const areas = FB.state.meta.areas || [];
    let pick = PRESETS[0];
    const m = modal('New class', `<form id="ncForm"><p class="muted">A class is a kind of thing you keep track of. Every one gets its own page and history, you can pick it in forms, and a process can work on it.</p>
      <div class="first-grid small-cards">${PRESETS.map(p => `<label class="card first-card ${p === pick ? 'on' : ''}" data-preset="${p.id}"><input type="radio" name="preset" value="${p.id}" ${p === pick ? 'checked' : ''} hidden><b>${esc(p.name || 'Something else')}</b><span class="muted small">${esc(p.about)}</span></label>`).join('')}</div>
      <label>Name<input name="name" required maxlength="120" value="${esc(pick.name)}" placeholder="e.g. Forklift"></label>
      <label>Department <small class="muted">(who it belongs to; needed before it can be used)</small><select name="area_id"><option value="">– choose later –</option>${areas.map(a => `<option value="${a.id}">${esc(a.name)}</option>`).join('')}</select></label>
      <p class="small muted" id="ncFields"></p><div class="form-actions"><button class="btn primary">Create</button></div></form>`);
    const f = $('#ncForm', m.root);
    const show = () => { $('#ncFields', m.root).textContent = FB.t('Starts with:') + ' ' + pick.fields.map(x => FB.t(x.label)).join(', ') + '. ' + FB.t('You can change this afterwards.'); };
    show();
    $$('[data-preset]', m.root).forEach(card => card.onclick = () => {
      pick = PRESETS.find(p => p.id === card.dataset.preset);
      $$('[data-preset]', m.root).forEach(c => c.classList.toggle('on', c === card));
      if (!f.name.dataset.edited) f.name.value = pick.name; show();
    });
    f.name.oninput = () => { f.name.dataset.edited = '1'; };
    f.onsubmit = async (e) => {
      e.preventDefault(); const btn = $('button', f); btn.disabled = true;
      try {
        const area_id = f.area_id.value ? Number(f.area_id.value) : null;
        const made = await api.post('/admin/forms', { name: f.name.value.trim(), area_id });
        const full = (await api.get('/admin/forms/' + made.id)).form;
        await api.put('/admin/forms/' + made.id, { ...full, fields: pick.fields.map(localize), is_class: 1, status: area_id ? 'active' : 'draft', area_id });
        await FB.loadMeta(); m.close(); toast('Class created. Add the fields you need.', 'ok'); FB.go('#/admin/forms/' + made.id);
      } catch (err) { toast(err.message, 'error'); btn.disabled = false; }
    };
  };
})();
