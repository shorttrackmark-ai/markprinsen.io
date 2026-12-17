<script lang="ts">
  import { tick } from 'svelte';
  import { Plus, ArrowUp, ArrowDown, Trash2, UserCheck, CheckCheck, Zap, Flag, X, Database } from 'lucide-svelte';
  import type { Step, StepType, Assignee } from '$shared/model';
  import { processProblems, formProblems } from '$shared/logic';
  import { allFolders } from '../lib/folders';
  import { api, ApiError } from '../lib/api';
  import { toast, rev } from '../lib/state.svelte';
  import { t } from '../lib/i18n.svelte';
  import DefShell from '../lib/ui/DefShell.svelte';
  import RuleEditor from '../lib/ui/RuleEditor.svelte';
  import FlowDiagram from '../lib/ui/FlowDiagram.svelte';
  import FieldsEditor from '../lib/ui/FieldsEditor.svelte';

  let { params }: { params: { id: string } } = $props();
  let def = $state<any>(null), dir = $state<any>({ people: [], departments: [], roles: [] }), forms = $state<any[]>([]);
  let sel = $state<string | null>(null), saving = $state(false), saved = $state('');
  const snapshot = () => JSON.stringify(def && { n: def.name, d: def.description, o: def.owner, dep: def.department, r: def.review_at, fo: def.folder, tg: def.tags, p: def.purpose, s: def.scope, f: def.startForm, st: def.starters, steps: def.steps, of: ownedUsed().map(f => [f.id, f.fields]) });
  let folders = $state<string[]>([]);
  const load = async () => {
    const [fs, ps, d] = await Promise.all([api.get('/admin/forms'), api.get('/admin/processes'), api.get(`/admin/processes/${params.id}`)]);
    forms = fs; folders = allFolders([...fs, ...ps]); def = d; def.steps ||= []; def.starters ||= []; sel ??= def.steps[0]?.id ?? null; await tick(); saved = snapshot();
  };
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
  const idx = $derived(def ? def.steps.findIndex((s: Step) => s.id === sel) : -1);
  const icons = { task: UserCheck, approval: CheckCheck, automation: Zap, register: Database, end: Flag } as const;
  const regField = (id: number | null | undefined) => (forms.find(x => x.id === id)?.fields || []).filter((x: any) => x.type !== 'section' && x.type !== 'calc');

  /** Every data name a rule can use: request form, step forms, calculations, the approval decision. */
  const dataFields = $derived.by(() => {
    if (!def) return [];
    const out: { key: string; label: string; type?: string; options?: string[]; labels?: Record<string, string> }[] = [];
    const push = (f: any) => { if (f.type !== 'section' && !out.some(o => o.key === f.key)) out.push({ key: f.key, label: f.label, type: f.type, options: f.options }); };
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
    const fieldsOf = (id: number | null | undefined) => (forms.find(f => f.id === id)?.fields || []).filter((f: any) => f.type !== 'section');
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

  const newId = () => 's' + Math.random().toString(36).slice(2, 7);
  function addStep(type: StepType) {
    const s: Step = { id: newId(), type, name: t('b.step.' + type), ...(type === 'register' ? { register: { form: registers[0]?.id ?? null, mode: 'find', match: '', value: '', as: 'item', map: [] } } : {}), ...(type === 'task' || type === 'approval' ? { assignee: { kind: 'starter' } as Assignee } : {}), ...(type === 'end' ? { outcome: t('b.step.end') } : {}) };
    const at = type === 'end' ? def.steps.length : Math.max(0, def.steps.findLastIndex((x: Step) => x.type !== 'end') + 1);
    def.steps.splice(idx >= 0 && type !== 'end' ? idx + 1 : at, 0, s); sel = s.id;
  }
  function move(d: number) { const j = idx + d; if (idx < 0 || j < 0 || j >= def.steps.length) return; [def.steps[idx], def.steps[j]] = [def.steps[j], def.steps[idx]]; }
  function remove() { const id = sel; def.steps.splice(idx, 1); for (const s of def.steps as Step[]) { s.routes = (s.routes || []).filter(r => r.goto !== id); if (s.next === id) s.next = null; } sel = def.steps[Math.max(0, idx - 1)]?.id ?? null; }
  function setKind(kind: Assignee['kind']) {
    step!.assignee = kind === 'role' ? { kind, role: dir.roles[0] || '' } : kind === 'person' ? { kind, personId: dir.people[0]?.id } : kind === 'field' ? { kind, field: personFields[0]?.key || '' } : ({ kind } as Assignee);
  }
  const toggleStarter = (r: string, on: boolean) => { def.starters = on ? [...def.starters, r] : def.starters.filter((x: string) => x !== r); };

  async function makeForm(setId: (id: number | null) => void, name: string, copyFrom?: number) {
    try {
      const r = await api.post('/admin/forms', { name, owner_process: Number(params.id), ...(copyFrom ? { copy_from: copyFrom } : {}) });
      const f = await api.get(`/admin/forms/${r.id}`); f.fields ||= []; forms = [...forms, f]; setId(r.id); editForm = r.id;
    } catch { toast(t('err.server'), 'danger'); }
  }
  const forget = (setId: (id: number | null) => void) => { setId(null); editForm = null; };

  async function save() {
    saving = true;
    try { for (const f of ownedUsed()) await api.put(`/admin/forms/${f.id}`, f); await api.put(`/admin/processes/${params.id}`, def); saved = snapshot(); toast(t('b.saved')); }
    catch (e) { toast(t('err.' + (e as ApiError).code), 'danger'); } finally { saving = false; }
  }
  async function publish(note: string) {
    await save();
    try { const r = await api.post(`/admin/processes/${params.id}/publish`, { note }); toast(t('b.published', { v: r.version })); rev.n++; await load(); }
    catch (e) { toast((e as ApiError).problems?.[0] || t('err.server'), 'danger'); }
  }
  async function archive() { await api.post(`/admin/processes/${params.id}/archive`); rev.n++; await load(); }
</script>

{#snippet formBox(id: number | null, setId: (id: number | null) => void, title: string, name: string)}
  {@const f = forms.find(x => x.id === id)}
  <div class="field"><span class="label">{title}</span>
    {#if f && f.owner_process}
      <div class="row small" style="--gap:8px"><b>{t('fm.fields', { n: (f.fields || []).filter((x: any) => x.type !== 'section').length })}</b><span class="spacer"></span>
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

{#if !def}<div class="page"><div class="skeleton" style="height:320px"></div></div>
{:else}
<DefShell {folders} roles={dir.roles || []} bind:def kind="process" people={dir.people} departments={dir.departments} {problems} {saving} {dirty} onsave={save} onpublish={publish} onarchive={archive}>
  <div class="card pad stack">
    <label class="field"><span class="label">{t('b.purpose')}</span><textarea class="input" rows="2" bind:value={def.purpose}></textarea></label>
    <div class="grid-2">
      <label class="field"><span class="label">{t('b.scope')}</span><input class="input" bind:value={def.scope} /></label>
      {@render formBox(def.startForm, (id) => (def.startForm = id), t('fm.ofStart'), t('b.startForm'))}
    </div>
    <div class="field"><span class="label">{t('b.starters')}</span>
      <div class="choices">{#each dir.roles as r}<label class="choice"><input type="checkbox" checked={def.starters.includes(r)} onchange={(e) => toggleStarter(r, e.currentTarget.checked)} />{r}</label>{/each}</div>
      <span class="help">{def.starters.length ? def.starters.join(', ') : t('b.everyone')}</span></div>
  </div>

  <div class="builder">
    <div class="card steps">
      <div class="shead"><h3>{t('b.steps')}</h3></div>
      <ol class="slist">
        {#each def.steps as s, i (s.id)}
          {@const Icon = icons[s.type as StepType]}
          <li><button class="sitem {s.type}" class:on={s.id === sel} onclick={() => (sel = s.id)}>
            <span class="n">{s.type === 'end' ? '' : i + 1}</span><Icon size={15} /><span class="main"><span class="title">{s.name}</span>
            <span class="sub">{t('b.step.' + s.type)}{s.routes?.length ? ' · ' + s.routes.length + ' ⑂' : ''}{s.dueDays ? ' · ' + s.dueDays + 'd' : ''}</span></span></button></li>
        {/each}
      </ol>
      <div class="add">
        {#each ['task', 'approval', 'automation', 'register', 'end'] as ty}
          {@const Icon = icons[ty as StepType]}
          <button class="btn sm" onclick={() => addStep(ty as StepType)}><Plus size={13} /><Icon size={14} />{t('b.step.' + ty)}</button>
        {/each}
      </div>
    </div>

    <div class="card pad props">
      {#if step}
        <div class="row"><h3 class="spacer">{t('b.step.' + step.type)}</h3>
          <button class="icon-btn" onclick={() => move(-1)} aria-label="Up"><ArrowUp size={16} /></button><button class="icon-btn" onclick={() => move(1)} aria-label="Down"><ArrowDown size={16} /></button>
          <button class="icon-btn" onclick={remove} aria-label={t('b.step.delete')}><Trash2 size={16} /></button></div>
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
          <div class="grid-2">
            {#if step.type === 'task'}
              {@render formBox(step.formId ?? null, (id) => (step!.formId = id), t('b.step.form'), step.name)}
            {/if}
            <label class="field"><span class="label">{t('b.step.due')}</span><input class="input" type="number" min="0" value={step.dueDays ?? ''} oninput={(e) => (step!.dueDays = e.currentTarget.value === '' ? null : Number(e.currentTarget.value))} /></label>
          </div>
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
            <div class="grid-2">
              <label class="field"><span class="label">{t('rs.matchField')}</span><select class="input" bind:value={r.match}><option value="">—</option><option value="@id">{t('rs.byItem')}</option>{#each regField(r.form) as x}<option value={x.key}>{x.label}</option>{/each}</select></label>
              <label class="field"><span class="label">{t('rs.equals')}</span><input class="input mono" list="dk" bind:value={r.value} placeholder="company" /></label>
            </div>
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
              <button class="btn sm" onclick={() => (r.map ??= []).push({ field: '', value: '' })}><Plus size={13} />{t('rs.addField')}</button>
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
            <button class="btn sm" onclick={() => (step!.set ??= []).push({ key: '', formula: '' })}><Plus size={13} />{t('b.step.set')}</button>
          </div>
        {/if}

        {#if step.type === 'end'}
          <label class="field"><span class="label">{t('b.step.outcome')}</span><input class="input" bind:value={step.outcome} /></label>
        {:else}
          <div class="field"><span class="label">{t('b.step.routes')}</span>
            {#each step.routes || [] as r, i}
              <div class="route">
                <div class="row small"><b>{t('b.step.when')}</b><span class="spacer"></span><button class="icon-btn" onclick={() => step!.routes!.splice(i, 1)} aria-label={t('delete')}><X size={15} /></button></div>
                <RuleEditor bind:cond={r.when as any} fields={dataFields} />
                <div class="row small"><span>{t('b.step.then')}</span><select class="input slim" bind:value={r.goto}>{#each def.steps.filter((x: Step) => x.id !== step!.id) as x}<option value={x.id}>{x.name}</option>{/each}</select></div>
              </div>
            {/each}
            <button class="btn sm" onclick={() => (step!.routes ??= []).push({ when: { clauses: [] }, goto: def.steps.find((x: Step) => x.type === 'end')?.id || def.steps[0].id })}><Plus size={13} />{t('b.step.addRoute')}</button>
          </div>
          <label class="field"><span class="label">{step.routes?.length ? t('b.step.otherwise') : t('hb.next')}</span>
            <select class="input" value={step.next ?? ''} onchange={(e) => (step!.next = e.currentTarget.value || null)}>
              <option value="">{t('b.step.following')}{def.steps[idx + 1] ? ` (${def.steps[idx + 1].name})` : ''}</option>
              {#each def.steps.filter((x: Step) => x.id !== step!.id) as x}<option value={x.id}>{x.name}</option>{/each}</select></label>
        {/if}

        {#if step.type !== 'end'}
          <label class="field"><span class="label">{t('b.step.instructions')}</span><textarea class="input" rows="4" bind:value={step.instructions}></textarea></label>
        {/if}
      {/if}
    </div>
  </div>

  {#if editing}
    <div class="card pad stack formcard">
      <div class="row"><h3 class="spacer">{editForm === def.startForm ? t('fm.ofStart') : t('fm.of', { n: def.steps.find((s: Step) => s.formId === editForm)?.name || '' })}</h3><button class="btn ghost sm" onclick={() => (editForm = null)}>{t('fm.close')}</button></div>
      <FieldsEditor bind:fields={editing.fields} {dir} {registers} versioned={!!editing.version} extra={dataFields.filter(d => !editing.fields.some((x: any) => x.key === d.key))} />
    </div>
  {/if}

  <div class="card pad stack" style="--gap:8px"><span class="eyebrow">{t('dp.title')}</span><p class="small muted" style="margin:0">{t('dp.lead')}</p>
    {#if dataRows.length}
      <table class="table dp"><tbody>
        {#each dataRows as r (r.key)}<tr><td><b>{r.label}</b></td><td class="muted"><code>{r.key}</code></td><td class="hide-s">{r.type ? t('ft.' + r.type) : ''}</td><td class="muted small">{r.from}</td></tr>{/each}
      </tbody></table>
    {:else}<span class="muted small">{t('dp.none')}</span>{/if}
  </div>

  <div class="card pad stack" style="--gap:10px"><span class="eyebrow">{t('b.diagram')}</span>
    <FlowDiagram steps={def.steps} selected={sel} onselect={(id) => (sel = id)} fieldLabel={label} /></div>
</DefShell>
{/if}

<style>
  .builder { display: grid; grid-template-columns: minmax(0, 0.85fr) minmax(0, 1.15fr); gap: 16px; align-items: start; }
  .shead { padding: 14px 16px 8px; }
  .slist { list-style: none; margin: 0; padding: 0 8px; display: flex; flex-direction: column; gap: 2px; }
  .sitem { display: flex; align-items: center; gap: 9px; width: 100%; padding: 8px 10px; border: 1px solid transparent; border-radius: 4px; background: none; color: var(--muted); font: inherit; text-align: left; cursor: pointer; }
  .sitem:hover { background: var(--surface-2); }
  .sitem.on { background: var(--accent-soft); border-color: var(--accent); color: var(--accent-strong); }
  .sitem .n { width: 18px; font-size: 12px; font-weight: 700; text-align: right; font-variant-numeric: tabular-nums; }
  .sitem .main { min-width: 0; display: flex; flex-direction: column; }
  .sitem .title { color: var(--ink); font-weight: 560; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sitem .sub { font-size: 12px; }
  .sitem.end { opacity: .85; }
  .add { display: flex; flex-wrap: wrap; gap: 6px; padding: 14px 16px 16px; border-top: 1px solid var(--line); margin-top: 10px; }
  .props { display: flex; flex-direction: column; gap: 16px; }
  .route { border: 1px solid var(--line); border-radius: 4px; padding: 10px 12px; display: flex; flex-direction: column; gap: 8px; background: var(--surface-2); }
  .slim { width: auto; min-height: 32px; padding: 4px 9px; }
  .setrow { display: grid; grid-template-columns: 1fr auto 1.4fr auto; gap: 6px; align-items: center; }
  @media (max-width: 760px) { .builder { grid-template-columns: 1fr; } }
</style>
