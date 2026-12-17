<script lang="ts">
  import { Plus, ScanLine, Tag } from 'lucide-svelte';
  import { api, ApiError } from '../lib/api';
  import { toast, route, session } from '../lib/state.svelte';
  import { t, fmtValue, fmtDate } from '../lib/i18n.svelte';
  import FormView from '../lib/ui/FormView.svelte';
  import Dialog from '../lib/ui/Dialog.svelte';
  import { fillFromCode } from '$shared/codes';
  import FolderPane from '../lib/ui/FolderPane.svelte';
  import KindBadge from '../lib/ui/KindBadge.svelte';
  import { inFolder } from '../lib/folders';
  import ScanDialog from '../lib/ui/ScanDialog.svelte';
  import Labels, { type Label } from '../lib/ui/Labels.svelte';

  let { params }: { params: { id: string } } = $props();
  let reg = $state<any>(null), options = $state<Record<string, any[]>>({}), q = $state('');
  let open = $state(false), editing = $state<any>(null), values = $state<Record<string, unknown>>({}), errors = $state<Record<string, string>>({}), history = $state<any[]>([]);
  // the left pane lists every register, so a company with many registers can jump between them
  let regs = $state<any[]>([]), rq = $state(''), rtag = $state(''), rfolder = $state('');
  api.get('/registers').then(r => (regs = r));
  const shownRegs = $derived(regs.filter(r => inFolder(r, rfolder) && (!rtag || r.tags.includes(rtag)) && (!rq || (r.name + ' ' + r.tags.join(' ')).toLowerCase().includes(rq.toLowerCase()))));
  const pick = (r: any) => (location.hash = '#/registers/' + r.id);
  const load = () => api.get(`/registers/${params.id}`).then(r => (reg = r));
  load(); api.get(`/forms/${params.id}/options`).then(o => (options = o));

  const cols = $derived((reg?.fields || []).filter((f: any) => !['section', 'textarea'].includes(f.type)).slice(0, 5));
  const shown = $derived((reg?.records || []).filter((r: any) => !q || JSON.stringify(r.data).toLowerCase().includes(q.toLowerCase())));
  const cell = (f: any, d: any) => fmtValue(f.type === 'person' || f.type === 'record' ? d[f.key + '_label'] : d[f.key]);

  let scanOpen = $state(false), labels = $state<Label[] | null>(null);
  const scanKey = $derived((reg?.fields || []).find((f: any) => f.type === 'scan')?.key as string | undefined);
  const titleOf = (r: any) => { const f = (reg?.fields || []).find((x: any) => x.type === 'text' || x.type === 'choice'); return f && r.data[f.key] ? String(r.data[f.key]) : '#' + r.id; };
  const labelOf = (r: any): Label => ({ title: titleOf(r), code: scanKey ? String(r.data[scanKey] ?? '') : '', link: location.origin + '/#/registers/' + params.id + '?r=' + r.id });
  // a scan: our own QR link opens that item; any other code is looked up in the scan field (or any field)
  function scanned(raw: string) {
    const m = /#\/registers\/(\d+)\?r=(\d+)/.exec(raw);
    if (m && raw.startsWith(location.origin)) { if (m[1] === params.id) { const r = reg.records.find((x: any) => x.id === Number(m[2])); if (r) return edit(r); } else { location.hash = '/registers/' + m[1] + '?r=' + m[2]; return; } }
    const hit = reg.records.find((r: any) => (scanKey ? r.data[scanKey] === raw : Object.values(r.data).some(v => v === raw)));
    if (hit) { toast(t('scan.found')); return edit(hit); }
    toast(t('scan.unknown', { c: raw }), 'info');
    if (scanKey) { add(); values = fillFromCode(raw, reg.fields, scanKey).values; }
  }
  $effect(() => { const id = route.query.get('r'); if (reg && id) { const r = reg.records.find((x: any) => x.id === Number(id)); if (r && editing?.id !== r.id) edit(r); } });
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
  <div class="panes">
  <FolderPane title={t('f.classes')} items={shownRegs} leaves activeId={params.id} onpick={pick} bind:q={rq} bind:tag={rtag} />
  <div class="work">
  {#if !reg}<div class="skeleton" style="height:240px"></div>
  {:else}
    <div class="page-head"><div class="titles"><div class="row small" style="--gap:8px"><KindBadge kind="instance" /><span class="muted">{t('f.instancesOf', { n: reg.name })}</span>{#if session.user?.admin}<a href={'#/build/forms/' + params.id}>{t('f.classOf', { n: reg.name })} v{reg.version}</a>{/if}</div><h1>{reg.name}</h1>{#if reg.description}<p class="muted">{reg.description}</p>{/if}</div>
      <input class="input search" type="search" placeholder={t('search')} bind:value={q} aria-label={t('search')} />
      <button class="btn" onclick={() => (scanOpen = true)}><ScanLine size={16} />{t('scan.title')}</button>
      {#if shown.length}<button class="btn" onclick={() => (labels = shown.map(labelOf))} title={t('lbl.all')}><Tag size={16} /><span class="lbl">{t('lbl.make')}</span></button>{/if}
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
  </div>
</div>

<Dialog bind:open title={(editing ? t('reg.edit') : t('reg.add')) + ' · ' + (reg?.name || '')}>
  <FormView fields={reg.fields} {options} bind:values bind:errors onsubmit={save}>
    {#snippet actions({ busy })}<button class="btn primary" disabled={busy}>{t('b.save')}</button><button type="button" class="btn ghost" onclick={() => (open = false)}>{t('cancel')}</button>{/snippet}
  </FormView>
  {#if editing}<button type="button" class="btn" style="margin-top:12px" onclick={() => (labels = [labelOf(editing)])}><Tag size={16} />{t('lbl.make')}</button>{/if}
  {#if history.length}
    <div class="hist"><h3>{t('reg.history')}</h3>
      <ul>{#each history.slice().reverse() as e}<li><span class="muted small">{fmtDate(e.at, true)} · {e.actor_name || t('as.system')}</span><div>{e.kind === 'record.created' || !e.data?.changes ? '+' : changeText(e)}</div></li>{/each}</ul></div>
  {/if}
</Dialog>

<ScanDialog bind:open={scanOpen} onresult={scanned} />
{#if labels}<Labels {labels} onclose={() => (labels = null)} />{/if}

<style>
  .panes { display: grid; grid-template-columns: 268px minmax(0, 1fr); gap: 20px; align-items: start; } .work { min-width: 0; display: flex; flex-direction: column; gap: 16px; }
  @media (max-width: 880px) { .panes { grid-template-columns: 1fr; } }
  .search { max-width: 240px; }
  .hist { margin-top: 24px; border-top: 1px solid var(--line); padding-top: 16px; display: flex; flex-direction: column; gap: 8px; }
  .hist ul { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 8px; }
</style>
