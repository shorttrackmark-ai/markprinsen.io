<script lang="ts">
  import { Plus, Trash2 } from 'lucide-svelte';
  import { api, ApiError } from '../lib/api';
  import { toast } from '../lib/state.svelte';
  import { t, errText } from '../lib/i18n.svelte';
  import Dialog from '../lib/ui/Dialog.svelte';
  import { ordered, pad, type UnitRow } from '../lib/units';

  let data = $state<any>(null), open = $state(false), p = $state<any>({}), errors = $state<Record<string, string>>({}), rolesText = $state('');
  const load = () => api.get('/admin/people').then(d => (data = d));
  load();
  const name = (id: number | null) => data?.people.find((x: any) => x.id === id)?.name || '–';

  function edit(person?: any) {
    p = person ? { ...person, password: '' } : { name: '', email: '', department: null, roles: [], admin: false, active: true, password: '' };
    rolesText = (p.roles || []).join(', '); errors = {}; open = true;
  }
  async function save(e: SubmitEvent) {
    e.preventDefault();
    const body = { ...p, roles: rolesText.split(',').map((s: string) => s.trim()).filter(Boolean) };
    try { if (p.id) await api.put(`/admin/people/${p.id}`, body); else await api.post('/admin/people', body); toast(t('org.saved')); open = false; load(); }
    catch (x) { if (x instanceof ApiError && x.status === 422) errors = x.errors; else toast(t('err.server'), 'danger'); }
  }
  // the organisation tree: departments, jobs and groups
  let unitList = $state<UnitRow[]>([]), uopen = $state(false), u = $state<any>({}), uerr = $state('');
  const loadUnits = () => api.get<UnitRow[]>('/units').then(x => (unitList = x));
  loadUnits();
  const tree = $derived(ordered(unitList));
  const parentOptions = $derived(tree.filter(x => x.id !== u.id));
  function editUnit(unit: any | null, parent: number | null = null) {
    u = unit ? { ...unit, parent: unit.parents[0] ?? null, people: [...unit.people], builders: [...unit.builders] } : { id: null, name: '', kind: 'department', parent, manager: null, people: [], builders: [] };
    uerr = ''; uopen = true;
  }
  const toggleIn = (key: 'people' | 'builders', id: number, on: boolean) => { u[key] = on ? [...u[key], id] : u[key].filter((x: number) => x !== id); };
  async function saveUnit(e: SubmitEvent) {
    e.preventDefault();
    try {
      const body = { name: u.name, kind: u.kind, parent: u.parent, manager: u.kind === 'department' ? u.manager : null };
      const id = u.id ? (await api.put('/units/' + u.id, body), u.id) : (await api.post('/units', body)).id;
      await api.put('/units/' + id + '/people', { people: u.people }); await api.put('/units/' + id + '/builders', { people: u.builders });
      toast(t('org.saved')); uopen = false; loadUnits(); load();
    } catch (x) { uerr = x instanceof ApiError ? (x.data.reason ? t('unit.err.' + x.data.reason) : t('err.' + x.code)) : t('err.server'); }
  }
  async function removeUnit() {
    if (!confirm(t('unit.deleteSure'))) return;
    try { await api.del('/units/' + u.id); uopen = false; loadUnits(); load(); } catch (x) { uerr = x instanceof ApiError && x.data.reason ? t('unit.err.' + x.data.reason) : t('err.server'); }
  }
</script>

<div class="page">
  <div class="page-head"><div class="titles"><h1>{t('org.title')}</h1></div><button class="btn primary" onclick={() => edit()}><Plus size={16} />{t('org.addPerson')}</button></div>
  {#if !data}<div class="skeleton" style="height:240px"></div>
  {:else}
    <section class="section"><header><h2>{t('org.people')}</h2></header>
      <div class="card table-wrap"><table class="table">
        <thead><tr><th>{t('auth.name')}</th><th>{t('b.department')}</th><th>{t('org.roles')}</th><th></th></tr></thead>
        <tbody>{#each data.people as x}
          <tr class="click" class:off={!x.active} onclick={() => edit(x)}><td><b>{x.name}</b><div class="small muted">{x.email}</div></td><td>{x.department || '–'}</td>
            <td><div class="row" style="--gap:4px">{#each x.roles as r}<span class="badge">{r}</span>{/each}</div></td>
            <td><div class="row" style="--gap:4px">{#if x.admin}<span class="badge accent">Admin</span>{/if}{#if x.microsoft}<span class="badge info">Microsoft</span>{/if}</div></td></tr>
        {/each}</tbody>
      </table></div>
    </section>

    <section class="section"><header><h2>{t('unit.title')}</h2><button class="btn sm" onclick={() => editUnit(null)}><Plus size={14} />{t('unit.add')}</button></header>
      <p class="muted small" style="margin:0 0 8px">{t('unit.lead')}</p>
      <div class="card pad stack" style="--gap:6px">
        {#each tree as x (x.id)}
          <div class="urow" style={'padding-left:' + x.depth * 22 + 'px'}>
            <span class="kind k-{x.kind}">{t('unit.' + x.kind)}</span>
            <button class="ulink" onclick={() => editUnit(x)}><b>{x.name}</b></button>
            <span class="muted small">{x.people.length}</span>
            {#if x.builders.length}<span class="badge">{t('unit.buildersN', { n: x.builders.map(id => name(id)).join(', ') })}</span>{/if}
            <span class="spacer"></span>
            <button class="icon-btn" onclick={() => editUnit(null, x.id)} aria-label={t('unit.addChild')} title={t('unit.addChild')}><Plus size={15} /></button>
          </div>
        {:else}<span class="muted">{t('unit.none')}</span>{/each}
      </div>
    </section>
  {/if}
</div>

<Dialog bind:open={uopen} title={u.id ? u.name : t('unit.add')}>
  <form class="stack" onsubmit={saveUnit}>
    <label class="field"><span class="label">{t('unit.name')}</span><input class="input" bind:value={u.name} required /></label>
    <div class="grid-2">
      <label class="field"><span class="label">{t('unit.kind')}</span><select class="input" bind:value={u.kind}>{#each ['department', 'job', 'group'] as k}<option value={k}>{t('unit.' + k)}</option>{/each}</select></label>
      <label class="field"><span class="label">{t('unit.parent')}</span><select class="input" bind:value={u.parent}><option value={null}>{t('unit.top')}</option>{#each parentOptions as o}<option value={o.id}>{pad(o.depth)}{o.name}</option>{/each}</select></label>
    </div>
    {#if u.kind === 'department'}<label class="field"><span class="label">{t('unit.manager')}</span><select class="input" bind:value={u.manager}><option value={null}>—</option>{#each data.people as x}<option value={x.id}>{x.name}</option>{/each}</select></label>{/if}
    <div class="field"><span class="label">{t('unit.members')}</span><div class="choices">{#each data.people.filter((x: any) => x.active) as x}<label class="choice"><input type="checkbox" checked={u.people.includes(x.id)} onchange={(e) => toggleIn('people', x.id, e.currentTarget.checked)} />{x.name}</label>{/each}</div></div>
    <div class="field"><span class="label">{t('unit.builders')}</span><div class="choices">{#each data.people.filter((x: any) => x.active) as x}<label class="choice"><input type="checkbox" checked={u.builders.includes(x.id)} onchange={(e) => toggleIn('builders', x.id, e.currentTarget.checked)} />{x.name}</label>{/each}</div><span class="help">{t('unit.buildersHelp')}</span></div>
    {#if uerr}<div class="notice danger">{uerr}</div>{/if}
    <div class="row"><button class="btn primary">{t('b.save')}</button><button type="button" class="btn ghost" onclick={() => (uopen = false)}>{t('cancel')}</button><span class="spacer"></span>{#if u.id}<button type="button" class="btn ghost" onclick={removeUnit}><Trash2 size={14} />{t('unit.delete')}</button>{/if}</div>
  </form>
</Dialog>

<Dialog bind:open title={p.id ? p.name : t('org.addPerson')}>
  <form class="stack" onsubmit={save}>
    <label class="field" class:invalid={errors.name}><span class="label">{t('auth.name')}</span><input class="input" bind:value={p.name} />{#if errors.name}<span class="error">{errText(errors.name)}</span>{/if}</label>
    <label class="field" class:invalid={errors.email}><span class="label">{t('auth.email')}</span><input class="input" type="email" bind:value={p.email} />{#if errors.email}<span class="error">{errText(errors.email)}</span>{/if}</label>
    <label class="field"><span class="label">{t('b.department')}</span><select class="input" bind:value={p.department}><option value={null}>—</option>{#each data.departments as d}<option value={d.name}>{d.name}</option>{/each}</select></label>
    <label class="field"><span class="label">{t('org.roles')}</span><input class="input" bind:value={rolesText} /><span class="help">{t('org.rolesHint')}</span></label>
    <label class="field" class:invalid={errors.password}><span class="label">{t('org.password')}</span><input class="input" type="password" autocomplete="new-password" bind:value={p.password} />
      <span class={errors.password ? 'error' : 'help'}>{errors.password ? errText(errors.password) : p.id ? t('org.passwordKeep') : t('err.minlen', { x: 10 })}</span></label>
    <label class="check"><input type="checkbox" bind:checked={p.admin} />{t('org.admin')}</label>
    <label class="check"><input type="checkbox" bind:checked={p.active} />{t('org.active')}</label>
    {#if errors.admin}<div class="notice danger">{errText(errors.admin)}</div>{/if}
    <div class="row"><button class="btn primary">{t('b.save')}</button><button type="button" class="btn ghost" onclick={() => (open = false)}>{t('cancel')}</button></div>
  </form>
</Dialog>

<style>
  .off { opacity: .5; }
  .urow { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding-top: 3px; padding-bottom: 3px; border-bottom: 1px solid var(--line); }
  .kind { font-size: 11px; font-weight: 640; letter-spacing: .05em; text-transform: uppercase; color: var(--muted); min-width: 74px; }
  .k-department { color: var(--accent-strong); }
  .ulink { background: none; border: 0; padding: 4px 0; font: inherit; color: var(--ink); cursor: pointer; text-align: left; min-height: 32px; }
  .ulink:hover { color: var(--accent-strong); }
</style>
