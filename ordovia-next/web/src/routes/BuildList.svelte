<script lang="ts">
  import { Plus, Workflow, FileText, Database } from 'lucide-svelte';
  import { api, ApiError } from '../lib/api';
  import { route, go, toast } from '../lib/state.svelte';
  import { t, fmtDate } from '../lib/i18n.svelte';
  import { sorted, toggle, mark, type Sort } from '../lib/sort';
  import Status from '../lib/ui/Status.svelte';
  import Dialog from '../lib/ui/Dialog.svelte';
  import { inFolder, folderOf } from '../lib/folders';
  import FolderPane from '../lib/ui/FolderPane.svelte';
  import KindBadge from '../lib/ui/KindBadge.svelte';

  const isForms = route.path.startsWith('/build/forms');
  const base = isForms ? 'forms' : 'processes';
  let list = $state<any[] | null>(null), open = $state(false), name = $state(''), kind = $state<'step' | 'register'>('step'), err = $state('');
  let q = $state(''), folder = $state(''), tag = $state(''), kindSel = $state(''), sort = $state<Sort>({ key: 'name', dir: 1 });
  api.get(`/admin/${base}`).then(r => (list = r));
  const today = new Date().toISOString().slice(0, 10);
  const rows = $derived(sorted((list || []).filter(d => inFolder(d, folder) && (!tag || (d.tags || []).includes(tag)) && (!kindSel || d.kind === kindSel) && (!q || (d.name + ' ' + (d.owner_name || '') + ' ' + (d.tags || []).join(' ')).toLowerCase().includes(q.toLowerCase()))), sort));
  const th = (k: string) => (sort = toggle(sort, k));

  async function create(e: SubmitEvent) {
    e.preventDefault();
    try { const r = await api.post(`/admin/${base}`, { name, kind }); go(`/build/${base}/${r.id}`); }
    catch (x) { err = x instanceof ApiError ? t('err.required') : t('err.server'); toast(err, 'danger'); }
  }
</script>

<div class="page wide">
  <div class="page-head"><div class="titles"><h1>{isForms ? t('b.forms') : t('b.processes')}</h1></div>
    <button class="btn primary" onclick={() => { name = ''; open = true; }}><Plus size={16} />{isForms ? t('b.newForm') : t('b.newProcess')}</button></div>
  <p class="small muted lead"><KindBadge kind="class" /> {isForms ? t('f.explainForm') : t('f.explainProcess')}</p>
  {#if isForms}<div class="seg" style="align-self:flex-start"><button class:on={kindSel === ''} onclick={() => (kindSel = '')}>{t('f.every')}</button><button class:on={kindSel === 'register'} onclick={() => (kindSel = 'register')}>{t('f.registers')}</button><button class:on={kindSel === 'step'} onclick={() => (kindSel = 'step')}>{t('f.stepForms')}</button></div>{/if}
  <div class="panes">
    <FolderPane title={t('f.folder')} items={list || []} bind:selected={folder} bind:tag bind:q allLabel={isForms ? t('f.allForms') : t('f.allProcesses')} />
    <div class="work">
    <div class="card table-wrap">
      <table class="table">
        <thead><tr><th><button class="sorth" onclick={() => th('name')}>{t('b.name')}{mark(sort, 'name')}</button></th>
          <th class="hide-s"><button class="sorth" onclick={() => th('folder')}>{t('f.folder')}{mark(sort, 'folder')}</button></th>
          <th class="hide-s"><button class="sorth" onclick={() => th('instances')}>{t('f.instances')}{mark(sort, 'instances')}</button></th>
          <th class="hide-s"><button class="sorth" onclick={() => th('owner_name')}>{t('b.owner')}{mark(sort, 'owner_name')}</button></th>
          <th class="hide-s"><button class="sorth" onclick={() => th('review_at')}>{t('b.review')}{mark(sort, 'review_at')}</button></th>
          <th class="hide-s"><button class="sorth" onclick={() => th('version')}>{t('b.versions')}{mark(sort, 'version')}</button></th>
          <th><button class="sorth" onclick={() => th('status')}>{t('f.status')}{mark(sort, 'status')}</button></th></tr></thead>
        <tbody>
          {#if !list}<tr><td colspan="7"><div class="skeleton" style="height:20px"></div></td></tr>{/if}
          {#each rows as d}
            <tr class="click" onclick={() => go(`/build/${base}/${d.id}`)}>
              <td><div class="row" style="--gap:10px">
                <span class="ic">{#if !isForms}<Workflow size={16} />{:else if d.kind === 'register'}<Database size={16} />{:else}<FileText size={16} />{/if}</span>
                <a href={`#/build/${base}/${d.id}`}><b>{d.name}</b></a>{#each d.tags || [] as tg}<span class="tag">{tg}</span>{/each}{#if d.dirty && d.version}<span class="badge warn">{t('b.changed')}</span>{/if}</div></td>
              <td class="hide-s muted small">{folderOf(d).replace(/\//g, ' › ') || '–'}</td>
              <td class="hide-s tnum">{#if isForms && d.kind !== 'register'}–{:else}{d.instances}{/if}</td>
              <td class="hide-s">{d.owner_name || '–'}</td>
              <td class="hide-s tnum" class:late={d.review_at && d.review_at < today}>{d.review_at ? fmtDate(d.review_at) : '–'}</td>
              <td class="hide-s tnum muted">v{d.version}</td>
              <td><Status kind="def" status={d.status} /></td>
            </tr>
          {/each}
          {#if list && !rows.length}<tr><td colspan="7" class="muted" style="text-align:center;padding:24px">{t('f.empty')}</td></tr>{/if}
        </tbody>
      </table>
    </div>
    </div>
  </div>
</div>

<Dialog bind:open title={isForms ? t('b.newForm') : t('b.newProcess')}>
  <form class="stack" onsubmit={create}>
    <label class="field"><span class="label">{t('b.name')}</span><input class="input" bind:value={name} required /></label>
    {#if isForms}
      <div class="field"><span class="label">{t('b.kind')}</span>
        <div class="choices"><label class="choice"><input type="radio" bind:group={kind} value="step" />{t('b.kind.step')}</label><label class="choice"><input type="radio" bind:group={kind} value="register" />{t('b.kind.register')}</label></div></div>
    {/if}
    <div class="row"><button class="btn primary">{t('b.new')}</button></div>
  </form>
</Dialog>

<style>
  .panes { display: grid; grid-template-columns: 268px minmax(0, 1fr); gap: 20px; align-items: start; } .work { min-width: 0; } .lead { display: flex; align-items: center; gap: 8px; }
  .tag { margin-left: 8px; font-size: 11.5px; font-weight: 600; color: var(--accent-strong); background: var(--accent-soft); border-radius: 999px; padding: 1px 8px; }
  @media (max-width: 880px) { .panes { grid-template-columns: 1fr; } }
  .ic { color: var(--muted); display: inline-flex; }
  .late { color: var(--danger); font-weight: 600; }
  @media (max-width: 700px) { :global(.hide-s) { display: none; } }
</style>
