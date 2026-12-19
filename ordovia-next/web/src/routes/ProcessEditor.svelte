<script lang="ts">
  import { tick } from 'svelte';
  import { Plus, Trash2, UserCheck, CheckCheck, Zap, Flag, X, Database, Save, Rocket, CircleAlert, CircleCheck, ArrowLeft, Settings, Archive } from 'lucide-svelte';
  import { isLayout, type Step, type StepType, type Assignee } from '$shared/model';
  import { processProblems, formProblems } from '$shared/logic';
  import { api, ApiError } from '../lib/api';
  import { toast, rev, go, route, session } from '../lib/state.svelte';
  import { useHistory, typing } from '../lib/history.svelte';
  import { ordered, pad, type UnitRow } from '../lib/units';
  import { t } from '../lib/i18n.svelte';
  import { describeCond } from '../lib/describe';
  import DefMeta from '../lib/ui/DefMeta.svelte';
  import Dialog from '../lib/ui/Dialog.svelte';
  import Status from '../lib/ui/Status.svelte';
  import KindBadge from '../lib/ui/KindBadge.svelte';
  import RuleEditor from '../lib/ui/RuleEditor.svelte';
  import FieldsEditor from '../lib/ui/FieldsEditor.svelte';
  import ProcessCanvas, { type EdgeRef } from '../lib/ui/ProcessCanvas.svelte';

  let { params }: { params: { id: string } } = $props();
  let def = $state<any>(null), dir = $state<any>({ people: [], departments: [], roles: [] }), forms = $state<any[]>([]);
  let sel = $state<string | null>(null), edge = $state<EdgeRef | null>(null), settings = $state(false), saving = $state(false), saved = $state('');
  let publishOpen = $state(false), note = $state(''), probOpen = $state(false);
  const snapshot = () => JSON.stringify(def && { n: def.name, d: def.description, o: def.owner, dep: def.department, u: def.unit, r: def.review_at, fo: def.folder, tg: def.tags, p: def.purpose, s: def.scope, f: def.startForm, st: def.starters, steps: def.steps, of: ownedUsed().map(f => [f.id, f.fields]) });

  const W = 210, ROW = 120;
  /** Every block gets an explicit arrow ("next") and a place on the canvas; old processes get them from their order. */
  function normalize(d: any) {
    const steps: Step[] = d.steps;
    steps.forEach((s, i) => { if (s.type !== 'end' && (s.next == null)) s.next = steps[i + 1]?.id ?? ''; });
    if (steps.every(s => s.x != null && s.y != null) || !steps.length) return;
    const byId = new Map(steps.map(s => [s.id, s])), depth = new Map<string, number>([[steps[0].id, 0]]), q = [steps[0].id];
    while (q.length) { const id = q.shift()!, s = byId.get(id)!; for (const g of [...(s.routes || []).map(r => r.goto), s.next]) if (g && byId.has(g) && !depth.has(g)) { depth.set(g, depth.get(id)! + 1); q.push(g); } }
    let extra = Math.max(...depth.values()) + 1;
    for (const s of steps) if (!depth.has(s.id)) depth.set(s.id, extra++);
    const rows = new Map<number, Step[]>(); for (const s of steps) { const k = depth.get(s.id)!; rows.set(k, [...(rows.get(k) || []), s]); }
    const widest = Math.max(...[...rows.values()].map(r => r.length));
    for (const [k, row] of rows) row.forEach((s, i) => { if (s.x == null || s.y == null) { s.x = 40 + Math.round(((widest - row.length) / 2 + i) * (W + 50)); s.y = 110 + k * ROW; } });
  }
  /** A new process is only a local draft: nothing is stored until the first save, which asks for name and place. */
  const isNew = $derived(!params.id || params.id === 'new');
  const blank = () => ({ name: '', status: 'draft', version: 0, tags: [], purpose: '', scope: '', startForm: null, starters: [], unit: Number(route.query.get('unit')) || null,
    steps: [{ id: 's1', type: 'task', name: t('b.step.first'), assignee: { kind: 'starter' }, next: '', x: 40, y: 110 }] });
  const load = async () => {
    const [fs, d] = await Promise.all([api.get('/admin/forms'), isNew ? Promise.resolve(blank()) : api.get(`/admin/processes/${params.id}`)]);
    forms = fs; def = d; def.steps ||= []; def.starters ||= []; normalize(def); sel = null; edge = null; await tick(); saved = snapshot(); hist.reset();
  };
  const hist = useHistory(() => JSON.stringify(def?.steps ?? []), s => { def.steps = JSON.parse(s); if (!def.steps.some((x: Step) => x.id === sel)) sel = null; edge = null; });
  load();
  api.get('/directory').then(d => (dir = d));
  /** the forms made inside this process, in use by its start or steps */
  const ownedUsed = () => { if (!def) return [] as any[]; const ids = new Set([def.startForm, ...def.steps.map((s: Step) => s.formId)].filter(Boolean)); return forms.filter(f => ids.has(f.id) && f.owner_process === Number(params.id)); };
  let editForm = $state<number | null>(null);
  const editing = $derived(forms.find(f => f.id === editForm));
  const registers = $derived(forms.filter(f => f.kind === 'register' && f.status === 'active'));

  const dirty = $derived(!!def && snapshot() !== saved);
  const stepForms = $derived(forms.filter(f => f.kind === 'step' && !f.owner_process && f.status !== 'archived'));
  const problems = $derived(def ? [...processProblems(def, forms.map(f => ({ id: f.id, status: f.owner_process ? 'active' : f.status, fields: f.fields || [] }))), ...ownedUsed().flatMap(f => formProblems({ kind: 'step', fields: f.fields || [] }).map(p => `${f.name}: ${p}`))] : []);
  const step = $derived(def?.steps.find((s: Step) => s.id === sel) as Step | undefined);
  const edgeFrom = $derived(edge ? (def?.steps.find((s: Step) => s.id === edge!.from) as Step | undefined) : undefined);
  const edgeRoute = $derived(edgeFrom && edge && edge.route >= 0 ? edgeFrom.routes?.[edge.route] : undefined);
  const showPanel = $derived(!!(step || edgeFrom || settings));
  const icons = { task: UserCheck, approval: CheckCheck, automation: Zap, register: Database, end: Flag } as const;
  const regField = (id: number | null | undefined) => (forms.find(x => x.id === id)?.fields || []).filter((x: any) => !isLayout(x) && x.type !== 'calc');

  /** Every data name a rule can use: request form, step forms, calculations, the approval decision. */
  const dataFields = $derived.by(() => {
    if (!def) return [];
    const out: { key: string; label: string; type?: string; options?: string[]; labels?: Record<string, string> }[] = [];
    const push = (f: any) => { if (!isLayout(f) && !out.some(o => o.key === f.key)) out.push({ key: f.key, label: f.label, type: f.type, options: f.options }); };
    const formFields = (id: number | null) => forms.find(f => f.id === id)?.fields || [];
    formFields(def.startForm).forEach(push);
    for (const s of def.steps as Step[]) { formFields(s.formId ?? null).forEach(push); (s.set || []).forEach(a => push({ key: a.key, label: a.key, type: 'calc' }));
      if (s.type === 'register' && s.register?.as) { push({ key: s.register.as, label: s.register.as, type: 'record' }); regField(s.register.form).forEach((x: any) => push({ key: s.register!.as + '.' + x.key, label: `${s.register!.as} › ${x.label}`, type: x.type, options: x.options })); } }
    if (def.steps.some((s: Step) => s.type === 'approval')) out.push({ key: 'decision', label: t('b.step.approval'), options: ['approve', 'reject'], labels: { approve: t('decision.approve'), reject: t('decision.reject') } });
    return out;
  });
  /** the same data names, each with where it comes from: the variable overview of the process */
  const dataRows = $derived.by(() => {
    if (!def) return [];
    const out: { key: string; label: string; type?: string; from: string }[] = [];
    const put = (key: string, label: string, type: string | undefined, from: string) => { if (!out.some(o => o.key === key)) out.push({ key, label, type, from }); };
    const fieldsOf = (id: number | null | undefined) => (forms.find(f => f.id === id)?.fields || []).filter((f: any) => !isLayout(f));
    fieldsOf(def.startForm).forEach((f: any) => put(f.key, f.label, f.type, t('dp.from.start')));
    for (const s of def.steps as Step[]) {
      fieldsOf(s.formId).forEach((f: any) => put(f.key, f.label, f.type, t('dp.from.step', { n: s.name })));
      (s.set || []).forEach(a => put(a.key, a.key, 'calc', t('dp.from.calc', { n: s.name })));
      if (s.type === 'register' && s.register?.as) {
        put(s.register.as, s.register.as, 'record', t('dp.from.register', { n: s.name }));
        regField(s.register.form).forEach((x: any) => put(s.register!.as + '.' + x.key, `${s.register!.as} › ${x.label}`, x.type, t('dp.from.register', { n: s.name })));
      }
      if (s.type === 'approval') put('decision', t('b.step.approval'), undefined, t('dp.from.step', { n: s.name }));
    }
    return out;
  });
  const personFields = $derived(dataFields.filter(f => f.type === 'person'));
  const label = (k: string) => dataFields.find(f => f.key === k)?.label || k;
  const nameOf = (id: string | null | undefined) => def.steps.find((x: Step) => x.id === id)?.name || '—';

  const newId = () => 's' + Math.random().toString(36).slice(2, 7);
  function addStep(type: StepType, at?: { x: number; y: number }) {
    const s: Step = { id: newId(), type, name: t('b.step.' + type), ...(type === 'end' ? { outcome: t('b.step.end') } : { next: '' }),
      ...(type === 'register' ? { register: { form: registers[0]?.id ?? null, mode: 'find', match: '', value: '', as: 'item', map: [] } } : {}), ...(type === 'task' || type === 'approval' ? { assignee: { kind: 'starter' } as Assignee } : {}) };
    const from = at ? undefined : step, steps = def.steps as Step[];
    let x = from?.x ?? 40, y = from ? (from.y ?? 0) + ROW : steps.length ? Math.max(...steps.map(z => z.y ?? 0)) + ROW : 110;
    if (at) { x = at.x; y = at.y; } else while (steps.some(z => Math.abs((z.x ?? 0) - x) < W && Math.abs((z.y ?? 0) - y) < 80)) x += W + 40;
    s.x = x; s.y = y;
    if (from && from.type !== 'end' && !from.next && !(from.routes || []).length) from.next = s.id;
    steps.push(s); sel = s.id; edge = null; settings = false;
  }
  let canvas = $state<{ at: (x: number, y: number) => { x: number; y: number } | null }>();
  let ghost = $state<{ type: StepType; x: number; y: number; over: boolean } | null>(null);
  /** A block is dragged from the left column onto the canvas; a plain click still adds it below the selected block. */
  function palDown(e: PointerEvent, type: StepType) {
    if (e.button > 0) return;
    const sx = e.clientX, sy = e.clientY; let moved = false;
    const mv = (m: PointerEvent) => { if (!moved && Math.hypot(m.clientX - sx, m.clientY - sy) < 6) return; moved = true; ghost = { type, x: m.clientX, y: m.clientY, over: !!canvas?.at(m.clientX, m.clientY) }; };
    const up = (u: PointerEvent) => {
      window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', cancel);
      const spot = moved ? canvas?.at(u.clientX, u.clientY) : null; ghost = null;
      if (!moved) addStep(type); else if (spot) addStep(type, spot);
    };
    const cancel = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', cancel); ghost = null; };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', cancel);
  }
  function remove() {
    const id = sel; if (!id) return;
    def.steps = def.steps.filter((s: Step) => s.id !== id);
    for (const s of def.steps as Step[]) { s.routes = (s.routes || []).filter(r => r.goto !== id); if (s.next === id) s.next = ''; }
    sel = null;
  }
  const makeStart = () => { const i = def.steps.findIndex((s: Step) => s.id === sel); if (i > 0) { const [s] = def.steps.splice(i, 1); def.steps.unshift(s); } };
  function removeEdge() {
    if (!edgeFrom || !edge) return;
    if (edge.route >= 0) edgeFrom.routes!.splice(edge.route, 1); else edgeFrom.next = '';
    edge = null;
  }
  function addCondArrow() {
    if (!step) return; const to = def.steps.find((x: Step) => x.id !== step!.id); if (!to) return;
    step.routes ??= []; step.routes.push({ when: { clauses: [] }, goto: to.id }); edge = { from: step.id, route: step.routes.length - 1 }; sel = null;
  }
  function setKind(kind: Assignee['kind']) {
    step!.assignee = kind === 'role' ? { kind, role: dir.roles[0] || '' } : kind === 'person' ? { kind, personId: dir.people[0]?.id } : kind === 'field' ? { kind, field: personFields[0]?.key || '' } : ({ kind } as Assignee);
  }
  const toggleStarter = (r: string, on: boolean) => { def.starters = on ? [...def.starters, r] : def.starters.filter((x: string) => x !== r); };
  /** Clicking a block: a task with its own form opens straight into that form, with the diagram kept above it. */
  function pick(id: string | null) {
    sel = id; if (id) settings = false;
    const s = def.steps.find((x: Step) => x.id === id), f = s?.formId ? forms.find(x => x.id === s.formId && x.owner_process) : null;
    // switch after the click has finished, so it does not land on whatever appears under the pointer
    const next = f ? f.id : null;
    if (next !== editForm) setTimeout(() => { editForm = next; }, 30);
  }
  const closePanel = () => { sel = null; edge = null; settings = false; };

  async function makeForm(setId: (id: number | null) => void, name: string, copyFrom?: number) {
    if (isNew) { toast(t('cv.saveFirst')); void save(); return; }
    try {
      const r = await api.post('/admin/forms', { name, owner_process: Number(params.id), ...(copyFrom ? { copy_from: copyFrom } : {}) });
      const f = await api.get(`/admin/forms/${r.id}`); f.fields ||= []; forms = [...forms, f]; setId(r.id); editForm = r.id;
    } catch { toast(t('err.server'), 'danger'); }
  }
  const forget = (setId: (id: number | null) => void) => { setId(null); editForm = null; };

  let askOpen = $state(false), askName = $state(''), askUnit = $state<number | null>(null), unitList = $state<UnitRow[]>([]);
  const unitOptions = $derived(ordered(unitList.filter(u => u.kind === 'department')));
  const needsPlace = $derived(!session.user?.admin);
  async function save() {
    if (isNew) { askName = def.name; askUnit = def.unit ?? null; askOpen = true; api.get<UnitRow[]>('/units').then(u => (unitList = u)); return; }
    saving = true;
    try { for (const f of ownedUsed()) await api.put(`/admin/forms/${f.id}`, f); await api.put(`/admin/processes/${params.id}`, def); saved = snapshot(); toast(t('b.saved')); }
    catch (e) { toast(t('err.' + (e as ApiError).code), 'danger'); } finally { saving = false; }
  }
  /** The first save of a new process: name and place are asked now, then it is stored and the editor moves to the stored one. */
  async function firstSave(e: SubmitEvent) {
    e.preventDefault(); saving = true;
    try {
      const r = await api.post('/admin/processes', { name: askName, unit: askUnit });
      def.name = askName.trim(); def.unit = askUnit; await api.put(`/admin/processes/${r.id}`, def);
      askOpen = false; rev.n++; toast(t('b.saved')); go('/build/processes/' + r.id);
    } catch (x) { toast(x instanceof ApiError && x.code === 'invalid' ? t('err.required') : t('err.server'), 'danger'); } finally { saving = false; }
  }
  async function publish() {
    await save();
    try { const r = await api.post(`/admin/processes/${params.id}/publish`, { note }); toast(t('b.published', { v: r.version })); rev.n++; await load(); }
    catch (e) { toast((e as ApiError).problems?.[0] || t('err.server'), 'danger'); }
  }
  function duplicate() {
    const src = step; if (!src) return;
    const c: Step = { ...JSON.parse(JSON.stringify(src)), id: newId(), name: src.name + ' ' + t('fb.copy'), x: (src.x ?? 0) + 40, y: (src.y ?? 0) + 40 };
    if (c.type !== 'end') { c.next = ''; c.routes = []; }
    def.steps.push(c); sel = c.id; edge = null;
  }
  function keys(e: KeyboardEvent) {
    if (!def || editForm != null || askOpen || publishOpen || e.defaultPrevented || typing(e)) return;
    const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    if (mod && k === 's') { e.preventDefault(); save(); return; }
    if (mod && k === 'z') { e.preventDefault(); e.shiftKey ? hist.redo() : hist.undo(); return; }
    if (mod && k === 'y') { e.preventDefault(); hist.redo(); return; }
    if (mod && k === 'd' && step) { e.preventDefault(); duplicate(); return; }
    if (mod) return;
    if ((k === 'delete' || k === 'backspace') && (step || edgeFrom)) { e.preventDefault(); step ? remove() : removeEdge(); return; }
    if (k === 'escape') { closePanel(); return; }
    if (step && k.startsWith('arrow')) { e.preventDefault(); const d = e.shiftKey ? 40 : 10; step.x = Math.max(0, (step.x ?? 0) + (k === 'arrowright' ? d : k === 'arrowleft' ? -d : 0)); step.y = Math.max(0, (step.y ?? 0) + (k === 'arrowdown' ? d : k === 'arrowup' ? -d : 0)); }
  }
  async function archive() { await api.post(`/admin/processes/${params.id}/archive`); rev.n++; await load(); }
</script>

{#snippet panelBody()}
      {#if step}
        <div class="pbody">
          <div class="row"><h3 class="spacer">{t('b.step.' + step.type)}</h3>
            {#if def.steps[0]?.id !== step.id}<button class="btn ghost sm" onclick={makeStart}>{t('cv.makeStart')}</button>{/if}
            <button class="icon-btn" onclick={remove} aria-label={t('b.step.delete')} title={t('b.step.delete')}><Trash2 size={16} /></button></div>
          <label class="field"><span class="label">{t('b.step.name')}</span><input class="input" bind:value={step.name} /></label>

          {#if step.type === 'task' || step.type === 'approval'}
            <div class="field"><span class="label">{t('b.step.who')}</span>
              <select class="input" value={step.assignee?.kind || 'starter'} onchange={(e) => setKind(e.currentTarget.value as Assignee['kind'])}>
                {#each ['starter', 'manager', 'role', 'person', 'field'] as k}<option value={k}>{t('b.who.' + k)}</option>{/each}</select>
              {#if step.assignee?.kind === 'role'}
                <input class="input" list="roles" bind:value={step.assignee.role} /><datalist id="roles">{#each dir.roles as r}<option value={r}></option>{/each}</datalist>
              {:else if step.assignee?.kind === 'person'}
                <select class="input" bind:value={step.assignee.personId}>{#each dir.people as p}<option value={p.id}>{p.name}</option>{/each}</select>
              {:else if step.assignee?.kind === 'field'}
                <select class="input" bind:value={step.assignee.field}>{#each personFields as f}<option value={f.key}>{f.label}</option>{/each}</select>
              {/if}
            </div>
            {#if step.type === 'task'}{@render formBox(step.formId ?? null, (id) => (step!.formId = id), t('b.step.form'), step.name)}{/if}
            <label class="field"><span class="label">{t('b.step.due')}</span><input class="input" type="number" min="0" value={step.dueDays ?? ''} oninput={(e) => (step!.dueDays = e.currentTarget.value === '' ? null : Number(e.currentTarget.value))} /></label>
          {/if}

          {#if step.type === 'register' && step.register}
            {@const r = step.register}
            <div class="field"><span class="label">{t('rs.class')}</span>
              <select class="input" bind:value={r.form} onchange={() => { r.match = ''; r.map = []; }}><option value={null}>—</option>{#each registers as x}<option value={x.id}>{x.name}</option>{/each}</select></div>
            <div class="field"><span class="label">{t('rs.what')}</span>
              <div class="choices">{#each ['find', 'create', 'update'] as m}<label class="choice"><input type="radio" bind:group={r.mode} value={m} />{t('rs.' + m)}</label>{/each}</div>
              <span class="help">{t('rs.' + r.mode + 'Help')}</span></div>
            <datalist id="dk">{#each dataFields as d}<option value={d.key}>{d.label}</option>{/each}</datalist>
            {#if r.mode === 'find'}
              <label class="field"><span class="label">{t('rs.matchField')}</span><select class="input" bind:value={r.match}><option value="">—</option><option value="@id">{t('rs.byItem')}</option>{#each regField(r.form) as x}<option value={x.key}>{x.label}</option>{/each}</select></label>
              <label class="field"><span class="label">{t('rs.equals')}</span><input class="input mono" list="dk" bind:value={r.value} placeholder="company" /></label>
            {/if}
            {#if r.mode === 'update'}
              <label class="field"><span class="label">{t('rs.target')}</span><input class="input mono" list="dk" bind:value={r.target} placeholder="supplier" /><span class="help">{t('rs.targetHelp')}</span></label>
            {/if}
            {#if r.mode !== 'find'}
              <div class="field"><span class="label">{t('rs.fill')}</span>
                {#each r.map || [] as m, i}
                  <div class="setrow"><select class="input" bind:value={m.field}><option value="">—</option>{#each regField(r.form) as x}<option value={x.key}>{x.label}</option>{/each}</select><span class="muted">=</span><input class="input mono" list="dk" bind:value={m.value} placeholder="total" />
                    <button class="icon-btn" onclick={() => r.map!.splice(i, 1)} aria-label={t('delete')}><X size={15} /></button></div>
                {/each}
                <button class="btn sm" onclick={() => { r.map ??= []; r.map.push({ field: '', value: '' }); }}><Plus size={13} />{t('rs.addField')}</button>
                <span class="help">{t('rs.valueHelp')}</span></div>
            {/if}
            <label class="field"><span class="label">{t('rs.as')}</span><input class="input mono" bind:value={r.as} /><span class="help">{t('rs.asHelp', { n: r.as || 'item' })}</span></label>
          {/if}

          {#if step.type === 'automation'}
            <div class="field"><span class="label">{t('b.step.set')}</span>
              {#each step.set || [] as a, i}
                <div class="setrow"><input class="input mono" bind:value={a.key} placeholder="name" /><span class="muted">=</span><input class="input mono" bind:value={a.formula} placeholder="days * 8" />
                  <button class="icon-btn" onclick={() => step!.set!.splice(i, 1)} aria-label={t('delete')}><X size={15} /></button></div>
              {/each}
              <button class="btn sm" onclick={() => { step!.set ??= []; step!.set.push({ key: '', formula: '' }); }}><Plus size={13} />{t('b.step.set')}</button>
            </div>
          {/if}

          {#if step.type === 'end'}
            <label class="field"><span class="label">{t('b.step.outcome')}</span><input class="input" bind:value={step.outcome} /></label>
          {:else}
            <div class="field"><span class="label">{t('cv.arrows')}</span>
              {#each step.routes || [] as r, i}
                <button class="arrow-row" onclick={() => { edge = { from: step!.id, route: i }; sel = null; }}><b>{t('b.step.when')}</b> {describeCond(r.when, label) || t('cv.condition')} <span class="muted">→ {nameOf(r.goto)}</span></button>
              {/each}
              <label class="small muted">{step.routes?.length ? t('b.step.otherwise') : t('hb.next')}
                <select class="input" value={step.next ?? ''} onchange={(e) => (step!.next = e.currentTarget.value)}>
                  <option value="">{t('cv.nothing')}</option>
                  {#each def.steps.filter((x: Step) => x.id !== step!.id) as x}<option value={x.id}>{x.name}</option>{/each}</select></label>
              <button class="btn sm" onclick={addCondArrow} disabled={def.steps.length < 2}><Plus size={13} />{t('cv.addCond')}</button>
              <span class="help">{t('cv.hint')}</span>
            </div>
            <label class="field"><span class="label">{t('b.step.instructions')}</span><textarea class="input" rows="4" bind:value={step.instructions}></textarea></label>
          {/if}
        </div>
      {:else if edgeFrom}
        <div class="pbody">
          <div class="row"><h3 class="spacer">{t('cv.arrow')}</h3><button class="icon-btn" onclick={removeEdge} aria-label={t('cv.delArrow')} title={t('cv.delArrow')}><Trash2 size={16} /></button></div>
          <div class="small muted">{t('cv.from')} <b>{edgeFrom.name}</b></div>
          {#if edgeRoute}
            <div class="field"><span class="label">{t('b.step.when')}</span><RuleEditor bind:cond={edgeRoute.when as any} fields={dataFields} /></div>
            <label class="field"><span class="label">{t('cv.arrowTo')}</span><select class="input" bind:value={edgeRoute.goto}>{#each def.steps.filter((x: Step) => x.id !== edgeFrom.id) as x}<option value={x.id}>{x.name}</option>{/each}</select></label>
          {:else}
            <p class="small muted" style="margin:0">{edgeFrom.routes?.length ? t('cv.otherwiseArrow') : t('hb.next')}</p>
            <label class="field"><span class="label">{t('cv.arrowTo')}</span><select class="input" bind:value={edgeFrom.next}>{#each def.steps.filter((x: Step) => x.id !== edgeFrom.id) as x}<option value={x.id}>{x.name}</option>{/each}</select></label>
          {/if}
        </div>
      {:else}
        <div class="pbody">
          <h3>{t('cv.settings')}</h3>
          {#if problems.length}<ul class="problems">{#each problems as p}<li>{p}</li>{/each}</ul>{/if}
          <label class="field"><span class="label">{t('b.purpose')}</span><textarea class="input" rows="2" bind:value={def.purpose}></textarea></label>
          <label class="field"><span class="label">{t('b.scope')}</span><input class="input" bind:value={def.scope} /></label>
          {@render formBox(def.startForm, (id) => (def.startForm = id), t('fm.ofStart'), t('b.startForm'))}
          <div class="field"><span class="label">{t('b.starters')}</span>
            <div class="choices">{#each dir.roles as r}<label class="choice"><input type="checkbox" checked={def.starters.includes(r)} onchange={(e) => toggleStarter(r, e.currentTarget.checked)} />{r}</label>{/each}</div>
            <span class="help">{def.starters.length ? def.starters.join(', ') : t('b.everyone')}</span></div>
          <DefMeta bind:def kind="process" people={dir.people} roles={dir.roles || []} />
          <div class="field"><span class="label">{t('dp.title')}</span><p class="small muted" style="margin:0">{t('dp.lead')}</p>
            {#if dataRows.length}
              <table class="table dp"><tbody>{#each dataRows as r (r.key)}<tr><td><b>{r.label}</b></td><td class="muted"><code>{r.key}</code></td><td class="muted small">{r.from}</td></tr>{/each}</tbody></table>
            {:else}<span class="muted small">{t('dp.none')}</span>{/if}</div>
          {#if def.status === 'active'}<button class="btn ghost sm" onclick={archive}><Archive size={15} />{t('b.archive')}</button>{/if}
        </div>
      {/if}
{/snippet}

{#snippet formBox(id: number | null, setId: (id: number | null) => void, title: string, name: string)}
  {@const f = forms.find(x => x.id === id)}
  <div class="field"><span class="label">{title}</span>
    {#if f && f.owner_process}
      <div class="row small" style="--gap:8px"><b>{t('fm.fields', { n: (f.fields || []).filter((x: any) => !isLayout(x)).length })}</b><span class="spacer"></span>
        <button class="btn sm" onclick={() => (editForm = editForm === f.id ? null : f.id)}>{editForm === f.id ? t('fm.close') : t('fm.edit')}</button>
        <button class="btn ghost sm" onclick={() => forget(setId)}>{t('fm.remove')}</button></div>
    {:else if f}
      <div class="row small" style="--gap:8px"><span>{f.name}</span><span class="muted">· {t('fm.shared')}</span><span class="spacer"></span>
        <button class="btn sm" onclick={() => makeForm(setId, name, f.id)}>{t('fm.copy')}</button><button class="btn ghost sm" onclick={() => forget(setId)}>{t('fm.remove')}</button></div>
    {:else}
      <div class="row small" style="--gap:8px"><button class="btn sm" onclick={() => makeForm(setId, name)}><Plus size={13} />{t('fm.make')}</button>
        {#if stepForms.length}<select class="input slim" onchange={(e) => { const v = Number(e.currentTarget.value); if (v) setId(v); }}><option value="">{t('fm.existing')}</option>{#each stepForms as x}<option value={x.id}>{x.name}</option>{/each}</select>{/if}</div>
    {/if}
  </div>
{/snippet}

<svelte:window onkeydown={keys} />

{#if !def}<div class="full"><div class="skeleton" style="height:320px;margin:24px"></div></div>
{:else}
<div class="full">
  <header class="bar">
    <a class="icon-btn" href="#/handbook" aria-label={t('cv.back')} title={t('br.title')}><ArrowLeft size={18} /></a>
    <input class="title-input" bind:value={def.name} placeholder={t('cv.newName')} aria-label={t('b.name')} />
    <span class="hide-s"><span class="meta"><KindBadge kind="class" /><Status kind="def" status={def.status} /><span class="muted tnum">v{def.version}</span>{#if dirty || (def.dirty && def.version)}<span class="badge warn">{t('b.changed')}</span>{/if}</span></span>
    <span class="spacer"></span>
    <div class="probwrap">
      <button class="btn ghost sm" class:warnb={problems.length} onclick={() => (probOpen = !probOpen)}>{#if problems.length}<CircleAlert size={15} />{problems.length}<span class="hide-s"> {t('cv.problems')}</span>{:else}<CircleCheck size={15} /><span class="hide-s"> {t('b.ready')}</span>{/if}</button>
      {#if probOpen && problems.length}<div class="pop"><ul>{#each problems as p}<li>{p}</li>{/each}</ul></div>{/if}
    </div>
    <button class="icon-btn" onclick={() => { sel = null; edge = null; settings = !settings; }} aria-label={t('cv.settings')} title={t('cv.settings')}><Settings size={18} /></button>
    <button class="btn sm" onclick={save} disabled={saving}><Save size={15} /><span class="hide-s">{t('b.save')}</span></button>
    <button class="btn primary sm" onclick={() => { note = ''; publishOpen = true; }} disabled={saving || isNew || problems.length > 0} title={isNew ? t('cv.saveFirst') : ''}><Rocket size={15} /><span class="hide-s">{t('b.publish')}</span></button>
  </header>

  {#if editing}
  <div class="work fm">
    <FieldsEditor fill bind:fields={editing.fields} {dir} {registers} versioned={!!editing.version} extra={dataFields.filter(d => !editing.fields.some((x: any) => x.key === d.key))} idleLabel={step ? t('b.step.' + step.type) : t('cv.settings')}>
      {#snippet head()}
        <div class="mini">
          <div class="minibar"><span class="eyebrow">{t('fm.inFlow')}</span><b class="spacer">{editForm === def.startForm ? t('fm.ofStart') : t('fm.of', { n: step?.name || '' })}</b>
            <button class="btn sm" onclick={() => (editForm = null)}><ArrowLeft size={14} />{t('fm.toFlow')}</button></div>
          <div class="minican"><ProcessCanvas bind:steps={def.steps} {sel} edge={null} onselect={(id) => { if (id) pick(id); }} onedge={(e) => { if (e) { editForm = null; edge = e; sel = null; } }} fieldLabel={label} /></div>
        </div>
      {/snippet}
      {#snippet idle()}<div class="idle">{@render panelBody()}</div>{/snippet}
    </FieldsEditor>
  </div>
  {:else}
  <div class="work">
    <div class="rail" role="toolbar" aria-label={t('cv.add')}>
      <span class="eyebrow hide-s">{t('cv.blocks')}</span>
      {#each ['task', 'approval', 'automation', 'register', 'end'] as ty}
        {@const Icon = icons[ty as StepType]}
        <button class="tile {ty}" onpointerdown={(e) => palDown(e, ty as StepType)} onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); addStep(ty as StepType); } }} title={t('cv.dragHint')}>
          <span class="ti"><Icon size={18} /></span><span class="tt"><b>{t('b.step.' + ty)}</b><small class="hide-s">{t('cv.desc.' + ty)}</small></span></button>
      {/each}
      <p class="small muted hide-s" style="margin:6px 2px 0">{t('cv.dragHint')}</p>
    </div>
    <div class="stage">
      {#if def.steps.length < 2}<p class="hint small muted">{t('cv.hint')}</p>{/if}
      {#if ghost}{@const G = icons[ghost.type]}<div class="dragghost {ghost.type}" class:ok={ghost.over} style="left:{ghost.x}px;top:{ghost.y}px"><G size={16} /> {t('b.step.' + ghost.type)}</div>{/if}
      <ProcessCanvas bind:this={canvas} bind:steps={def.steps} {sel} {edge} onselect={pick} onedge={(e) => { edge = e; if (e) settings = false; }} fieldLabel={label} />
    </div>

    <aside class="panel" class:open={showPanel}>
      <div class="phead"><button class="icon-btn" onclick={closePanel} aria-label={t('close')}><X size={18} /></button></div>
      {@render panelBody()}
    </aside>
  </div>
  {/if}
</div>


<Dialog bind:open={askOpen} title={t('cv.firstSave')}>
  <form class="stack" onsubmit={firstSave}>
    <label class="field"><span class="label">{t('b.name')}</span><input class="input" bind:value={askName} required autofocus /></label>
    <label class="field"><span class="label">{t('cv.place')}</span><select class="input" bind:value={askUnit} required={needsPlace}><option value={null}>{t('unit.nopick')}</option>{#each unitOptions as u}<option value={u.id}>{pad(u.depth)}{u.name}</option>{/each}</select></label>
    <div class="row"><button class="btn primary" disabled={saving}>{t('b.save')}</button></div>
  </form>
</Dialog>

<Dialog bind:open={publishOpen} title={t('b.publish')}>
  <form class="stack" onsubmit={async (e) => { e.preventDefault(); await publish(); publishOpen = false; }}>
    <label class="field"><span class="label">{t('b.note')}</span><textarea class="input" bind:value={note} rows="3"></textarea></label>
    <div class="row"><button class="btn primary"><Rocket size={15} />{t('b.publish')}</button><button type="button" class="btn ghost" onclick={() => (publishOpen = false)}>{t('cancel')}</button></div>
  </form>
</Dialog>
{/if}

<style>
  .work.fm { display: block; overflow: hidden; }
  .mini { border: 1px solid var(--line); border-radius: var(--r); background: var(--surface); display: flex; flex-direction: column; overflow: hidden; flex: none; }
  .minibar { display: flex; align-items: center; gap: 10px; padding: 8px 12px; border-bottom: 1px solid var(--line); }
  .minican { height: 230px; display: flex; flex-direction: column; }
  .idle :global(.pbody) { padding: 4px 0 0; }
  .full { position: fixed; inset: 0; z-index: 60; background: var(--bg); display: flex; flex-direction: column; }
  .bar { display: flex; align-items: center; gap: 10px; padding: max(8px, env(safe-area-inset-top)) 14px 8px; background: var(--surface); border-bottom: 1px solid var(--line); flex: none; }
  .title-input { font: 650 1.1rem/1.2 var(--font); color: var(--ink); background: none; border: 1px solid transparent; border-radius: 4px; padding: 4px 8px; min-width: 0; width: min(380px, 40vw); }
  .title-input:hover { border-color: var(--line); } .title-input:focus { outline: none; border-color: var(--accent); background: var(--bg); }
  .meta { display: inline-flex; align-items: center; gap: 8px; font-size: 13px; }
  .probwrap { position: relative; } .warnb { color: var(--warn); }
  .pop { position: absolute; right: 0; top: 110%; width: min(380px, 86vw); background: var(--surface); border: 1px solid var(--line); border-radius: 6px; box-shadow: var(--shadow-lg); padding: 10px 14px; z-index: 5; }
  .pop ul, .problems { margin: 0; padding-left: 18px; color: var(--warn); font-size: 13px; display: flex; flex-direction: column; gap: 4px; }
  .work { flex: 1; min-height: 0; display: flex; }
  .stage { position: relative; flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .rail { width: 200px; flex: none; background: var(--surface); border-right: 1px solid var(--line); padding: 12px 10px; display: flex; flex-direction: column; gap: 8px; overflow-y: auto; }
  .tile { display: flex; align-items: center; gap: 10px; text-align: left; padding: 9px 10px; background: var(--bg); border: 1px solid var(--line); border-left: 4px solid var(--muted); border-radius: 6px; cursor: grab; touch-action: none; user-select: none; font: inherit; color: var(--ink); }
  .tile:hover { border-color: var(--accent); } .tile.task { border-left-color: var(--accent); } .tile.approval { border-left-color: var(--warn); } .tile.automation { border-left-color: var(--info); } .tile.register { border-left-color: var(--ok); } .tile.end { border-left-color: var(--ink); }
  .ti { color: var(--ink-2); display: grid; flex: none; } .tt { display: flex; flex-direction: column; min-width: 0; } .tt b { font-weight: 620; font-size: 13.5px; } .tt small { color: var(--muted); font-size: 11.5px; line-height: 1.3; }
  .dragghost { position: fixed; z-index: 90; transform: translate(-50%, -50%); pointer-events: none; padding: 8px 14px; background: var(--surface); border: 2px dashed var(--muted); border-radius: 6px; font-weight: 600; font-size: 13px; display: flex; gap: 8px; align-items: center; opacity: .92; }
  .dragghost.ok { border-color: var(--accent); }
  .palette { position: absolute; z-index: 4; top: 12px; left: 12px; display: flex; flex-wrap: wrap; gap: 6px; padding: 6px; background: var(--surface); border: 1px solid var(--line); border-radius: 8px; box-shadow: var(--shadow-lg); max-width: calc(100% - 24px); }
  .hint { position: absolute; z-index: 3; top: 64px; left: 14px; max-width: 360px; margin: 0; }
  .panel { width: 380px; flex: none; background: var(--surface); border-left: 1px solid var(--line); overflow-y: auto; display: flex; flex-direction: column; }
  .phead { display: none; justify-content: flex-end; padding: 6px 8px 0; }
  .pbody { padding: 16px 18px 28px; display: flex; flex-direction: column; gap: 14px; }
  .arrow-row { text-align: left; border: 1px solid var(--line); border-radius: 4px; background: var(--surface-2); padding: 8px 10px; font: inherit; font-size: 13px; cursor: pointer; color: var(--ink); }
  .arrow-row:hover { border-color: var(--accent); }
  .slim { width: auto; min-height: 32px; padding: 4px 9px; }
  .setrow { display: grid; grid-template-columns: 1fr auto 1.4fr auto; gap: 6px; align-items: center; }
  .dp td { padding: 4px 6px; font-size: 12.5px; }
  @media (max-width: 760px) {
    .work.fm { overflow-y: auto; }
    .work { flex-direction: column; }
    .rail { width: auto; flex-direction: row; overflow-x: auto; overflow-y: hidden; border-right: 0; border-bottom: 1px solid var(--line); padding: 8px; }
    .tile { flex: none; padding: 7px 10px; }
    .title-input { width: auto; flex: 1; }
    .panel { position: absolute; left: 0; right: 0; bottom: 0; width: auto; max-height: 62%; border-left: 0; border-top: 1px solid var(--line); border-radius: 14px 14px 0 0; box-shadow: 0 -8px 24px rgb(0 0 0 / .18); z-index: 20; transform: translateY(105%); transition: transform .18s ease; }
    .panel.open { transform: none; }
    .phead { display: flex; }
  }
</style>
