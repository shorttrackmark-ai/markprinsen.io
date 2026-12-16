<script lang="ts">
  import { Plus } from 'lucide-svelte';
  import { api, ApiError } from '../lib/api';
  import { toast } from '../lib/state.svelte';
  import { t, fmtValue, fmtDate } from '../lib/i18n.svelte';
  import FormView from '../lib/ui/FormView.svelte';
  import Dialog from '../lib/ui/Dialog.svelte';
  import Timeline from '../lib/ui/Timeline.svelte';

  let { params }: { params: { id: string } } = $props();
  let reg = $state<any>(null), options = $state<Record<string, any[]>>({}), q = $state('');
  let open = $state(false), editing = $state<any>(null), values = $state<Record<string, unknown>>({}), errors = $state<Record<string, string>>({}), history = $state<any[]>([]);
  const load = () => api.get(`/registers/${params.id}`).then(r => (reg = r));
  load(); api.get(`/forms/${params.id}/options`).then(o => (options = o));

  const cols = $derived((reg?.fields || []).filter((f: any) => !['section', 'textarea'].includes(f.type)).slice(0, 5));
  const shown = $derived((reg?.records || []).filter((r: any) => !q || JSON.stringify(r.data).toLowerCase().includes(q.toLowerCase())));
  const cell = (f: any, d: any) => fmtValue(f.type === 'person' || f.type === 'record' ? d[f.key + '_label'] : d[f.key]);

  function add() { editing = null; values = {}; errors = {}; history = []; open = true; }
  async function edit(r: any) { editing = r; values = { ...r.data }; errors = {}; open = true; history = await api.get(`/records/${r.id}/history`); }
  async function save(input: Record<string, unknown>) {
    try {
      if (editing) await api.put(`/records/${editing.id}`, { data: input }); else await api.post(`/registers/${params.id}/records`, { data: input });
      toast(t('reg.saved')); open = false; load();
    } catch (e) { if (e instanceof ApiError && e.status === 422) errors = e.errors; else toast(t('err.' + (e as ApiError).code), 'danger'); }
  }
  const changeText = (e: any) => Object.entries(e.data?.changes || {}).map(([k, v]: any) => `${reg.fields.find((f: any) => f.key === k)?.label || k}: ${fmtValue(v.from)} → ${fmtValue(v.to)}`).join(' · ');
</script>

<div class="page wide">
  {#if !reg}<div class="skeleton" style="height:240px"></div>
  {:else}
    <div class="page-head"><div class="titles"><a class="crumb" href="#/registers">← {t('reg.title')}</a><h1>{reg.name}</h1>{#if reg.description}<p class="muted">{reg.description}</p>{/if}</div>
      <input class="input search" type="search" placeholder={t('search')} bind:value={q} aria-label={t('search')} />
      <button class="btn primary" onclick={add}><Plus size={16} />{t('reg.add')}</button></div>
    <div class="card table-wrap">
      <table class="table">
        <thead><tr>{#each cols as f}<th>{f.label}</th>{/each}<th>{t('as.when')}</th></tr></thead>
        <tbody>
          {#each shown as r}<tr class="click" onclick={() => edit(r)}>{#each cols as f, i}<td class:tnum={f.type === 'number'}>{#if i === 0}<b>{cell(f, r.data)}</b>{:else}{cell(f, r.data)}{/if}</td>{/each}<td class="muted small">{fmtDate(r.updated_at || r.created_at)}</td></tr>{/each}
        </tbody>
      </table>
    </div>
  {/if}
</div>

<Dialog bind:open title={editing ? t('reg.edit') : t('reg.add')}>
  <FormView fields={reg.fields} {options} bind:values bind:errors onsubmit={save}>
    {#snippet actions({ busy })}<button class="btn primary" disabled={busy}>{t('b.save')}</button><button type="button" class="btn ghost" onclick={() => (open = false)}>{t('cancel')}</button>{/snippet}
  </FormView>
  {#if history.length}
    <div class="hist"><h3>{t('reg.history')}</h3>
      <ul>{#each history.slice().reverse() as e}<li><span class="muted small">{fmtDate(e.at, true)} · {e.actor_name || t('as.system')}</span><div>{e.kind === 'record.created' || !e.data?.changes ? '+' : changeText(e)}</div></li>{/each}</ul></div>
  {/if}
</Dialog>

<style>
  .search { max-width: 240px; }
  .hist { margin-top: 24px; border-top: 1px solid var(--line); padding-top: 16px; display: flex; flex-direction: column; gap: 8px; }
  .hist ul { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 8px; }
</style>
