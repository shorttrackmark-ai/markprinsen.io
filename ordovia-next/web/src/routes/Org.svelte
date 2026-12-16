<script lang="ts">
  import { Plus, Trash2 } from 'lucide-svelte';
  import { api, ApiError } from '../lib/api';
  import { toast } from '../lib/state.svelte';
  import { t, errText } from '../lib/i18n.svelte';
  import Dialog from '../lib/ui/Dialog.svelte';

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
  async function saveDepts() { await api.put('/admin/departments', { departments: data.departments }); toast(t('org.saved')); }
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

    <section class="section"><header><h2>{t('org.departments')}</h2></header>
      <div class="card pad stack">
        {#each data.departments as d, i}
          <div class="dept"><input class="input" bind:value={d.name} aria-label={t('b.department')} />
            <select class="input" bind:value={d.manager} aria-label={t('org.manager')}><option value={null}>{t('org.manager')}: –</option>{#each data.people as x}<option value={x.id}>{t('org.manager')}: {x.name}</option>{/each}</select>
            <button class="icon-btn" onclick={() => data.departments.splice(i, 1)} aria-label={t('delete')}><Trash2 size={16} /></button></div>
        {/each}
        <div class="row"><button class="btn sm" onclick={() => data.departments.push({ name: '', manager: null })}><Plus size={14} />{t('org.addDept')}</button><span class="spacer"></span><button class="btn primary sm" onclick={saveDepts}>{t('b.save')}</button></div>
      </div>
    </section>
  {/if}
</div>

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
  .dept { display: grid; grid-template-columns: 1fr 1fr auto; gap: 8px; align-items: center; }
  @media (max-width: 560px) { .dept { grid-template-columns: 1fr auto; } .dept select { grid-column: 1; } }
</style>
