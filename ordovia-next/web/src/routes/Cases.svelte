<script lang="ts">
  import { api } from '../lib/api';
  import { session, go } from '../lib/state.svelte';
  import { t, fmtDate } from '../lib/i18n.svelte';
  import { sorted, toggle, mark, type Sort } from '../lib/sort';
  import Status from '../lib/ui/Status.svelte';
    import KindBadge from '../lib/ui/KindBadge.svelte';

  /** set when shown as the Cases tab of one process */
  let { processId = '' }: { processId?: string } = $props();
  let scope = $state<'mine' | 'all'>('mine'), status = $state(''), q = $state(''), proc = $state(''), sort = $state<Sort>({ key: 'id', dir: -1 });
  let rows = $state<any[] | null>(null);
  /** one search box per column */
  let cf = $state<Record<string, string>>({ ref: '', title: '', starter: '', when: '', step: '', status: '' });
  const cell: Record<string, (r: any) => string> = { ref: r => r.ref, title: r => r.title + ' ' + r.process, starter: r => r.starter_name, when: r => fmtDate(r.created_at, true) + ' ' + r.created_at.slice(0, 10), step: r => r.current_name || '', status: r => t('case.status.' + r.status) + ' ' + (r.outcome || '') };
  $effect(() => { rows = null; api.get(`/cases?scope=${scope}${status ? '&status=' + status : ''}`).then(r => (rows = r)); });
  const procs = $derived([...new Set((rows || []).map(r => r.process as string))].sort((a, b) => a.localeCompare(b, 'nl')));
  const shown = $derived(sorted((rows || []).filter(r => (processId ? String(r.process_id) === processId : !proc || r.process === proc) && Object.keys(cell).every(k => !cf[k] || cell[k](r).toLowerCase().includes(cf[k].toLowerCase())) && (!q || (r.title + ' ' + r.process + ' ' + (r.outcome || '') + ' ' + r.starter_name).toLowerCase().includes(q.toLowerCase()))), sort));
  const th = (k: string) => (sort = toggle(sort, k));
</script>

<div class="page wide">
  <div class="page-head"><div class="titles"><h1>{t('nav.cases')}</h1><p class="small muted"><KindBadge kind="instance" /> {t('f.explainCases')}</p></div>
    {#if !processId}<select class="input" style="width:auto;max-width:260px" bind:value={proc} aria-label={t('f.class')}><option value="">{t('f.allProcesses')}</option>{#each procs as p}<option value={p}>{p}</option>{/each}</select>{/if}
    <input class="input" style="width:200px" type="search" placeholder={t('search')} bind:value={q} aria-label={t('search')} />
    <div class="row">
      {#if session.user?.admin}<div class="seg"><button class:on={scope === 'mine'} onclick={() => (scope = 'mine')}>{t('case.mine')}</button><button class:on={scope === 'all'} onclick={() => (scope = 'all')}>{t('case.all')}</button></div>{/if}
      <div class="seg">{#each ['', 'open', 'done', 'stuck'] as s}<button class:on={status === s} onclick={() => (status = s)}>{s ? t('case.status.' + s) : t('f.every')}</button>{/each}</div>
    </div></div>
    <div class="card table-wrap">
      <table class="table">
        <thead><tr>
          <th><button class="sorth" onclick={() => th('id')}>{t('run.ref')}{mark(sort, 'id')}</button></th>
          <th><button class="sorth" onclick={() => th('process')}>{t('f.classPane')}{mark(sort, 'process')}</button></th>
          <th class="hide-s"><button class="sorth" onclick={() => th('starter_name')}>{t('f.starter')}{mark(sort, 'starter_name')}</button></th>
          <th class="hide-s"><button class="sorth" onclick={() => th('created_at')}>{t('as.when')}{mark(sort, 'created_at')}</button></th>
          <th class="hide-s"><button class="sorth" onclick={() => th('current_name')}>{t('run.step')}{mark(sort, 'current_name')}</button></th>
          <th><button class="sorth" onclick={() => th('status')}>{t('f.status')}{mark(sort, 'status')}</button></th></tr>
          <tr class="filters">{#each ['ref', 'title', 'starter', 'when', 'step', 'status'] as k}<th class={k === 'starter' || k === 'when' || k === 'step' ? 'hide-s' : ''}><input class="input slim" type="search" bind:value={cf[k]} placeholder={t('run.filter')} aria-label={t('run.filter')} /></th>{/each}</tr></thead>
        <tbody>
          {#if !rows}<tr><td colspan="6"><div class="skeleton" style="height:20px"></div></td></tr>{/if}
          {#each shown as r}
            <tr class="click" onclick={() => go('/cases/' + r.id)}><td class="tnum"><b>{r.ref}</b></td><td><a href={'#/cases/' + r.id}><b>{r.title}</b></a><div class="muted small"><KindBadge kind="class" hint={false} /> {r.process} v{r.version}</div></td><td class="hide-s">{r.starter_name}</td><td class="hide-s muted tnum">{fmtDate(r.created_at, true)}</td><td class="hide-s">{r.current_name || '–'}</td><td><Status status={r.status} outcome={r.outcome} /></td></tr>
          {/each}
          {#if rows && !shown.length}<tr><td colspan="6" class="muted" style="text-align:center;padding:24px">{t('f.empty')}</td></tr>{/if}
        </tbody>
      </table>
    </div>
</div>

<style>
  .filters th { padding: 4px 8px 8px; font-weight: 400; } .filters :global(input) { width: 100%; min-width: 70px; }
  @media (max-width: 700px) { :global(.hide-s) { display: none; } }
</style>
