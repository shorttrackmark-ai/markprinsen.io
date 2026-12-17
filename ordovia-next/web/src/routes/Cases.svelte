<script lang="ts">
  import { api } from '../lib/api';
  import { session, go } from '../lib/state.svelte';
  import { t, fmtDate } from '../lib/i18n.svelte';
  import { sorted, toggle, mark, type Sort } from '../lib/sort';
  import Status from '../lib/ui/Status.svelte';
  import Panes from '../lib/ui/Panes.svelte';
  import KindBadge from '../lib/ui/KindBadge.svelte';

  let scope = $state<'mine' | 'all'>('mine'), status = $state(''), q = $state(''), proc = $state(''), sort = $state<Sort>({ key: 'id', dir: -1 });
  let rows = $state<any[] | null>(null);
  $effect(() => { rows = null; proc = ''; api.get(`/cases?scope=${scope}${status ? '&status=' + status : ''}`).then(r => (rows = r)); });
  const groups = $derived.by(() => { const m = new Map<string, number>(); for (const r of rows || []) m.set(r.process, (m.get(r.process) || 0) + 1); return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], 'nl')).map(([key, count]) => ({ key, label: key, count })); });
  const shown = $derived(sorted((rows || []).filter(r => (!proc || r.process === proc) && (!q || (r.title + ' ' + r.process + ' ' + (r.outcome || '') + ' ' + r.starter_name).toLowerCase().includes(q.toLowerCase()))), sort));
  const th = (k: string) => (sort = toggle(sort, k));
</script>

<div class="page wide">
  <div class="page-head"><div class="titles"><h1>{t('nav.cases')}</h1><p class="small muted"><KindBadge kind="instance" /> {t('f.explainCases')}</p></div>
    <div class="row">
      {#if session.user?.admin}<div class="seg"><button class:on={scope === 'mine'} onclick={() => (scope = 'mine')}>{t('case.mine')}</button><button class:on={scope === 'all'} onclick={() => (scope = 'all')}>{t('case.all')}</button></div>{/if}
      <div class="seg">{#each ['', 'open', 'done', 'stuck'] as s}<button class:on={status === s} onclick={() => (status = s)}>{s ? t('case.status.' + s) : t('f.every')}</button>{/each}</div>
    </div></div>
  <Panes title={t('f.classPane')} {groups} bind:selected={proc} bind:q allLabel={t('f.allProcesses')}>
    <div class="card table-wrap">
      <table class="table">
        <thead><tr>
          <th><button class="sorth" onclick={() => th('id')}>#{mark(sort, 'id')}</button></th>
          <th><button class="sorth" onclick={() => th('process')}>{t('f.class')}{mark(sort, 'process')}</button></th>
          <th class="hide-s"><button class="sorth" onclick={() => th('starter_name')}>{t('f.starter')}{mark(sort, 'starter_name')}</button></th>
          <th class="hide-s"><button class="sorth" onclick={() => th('created_at')}>{t('as.when')}{mark(sort, 'created_at')}</button></th>
          <th><button class="sorth" onclick={() => th('status')}>{t('f.status')}{mark(sort, 'status')}</button></th></tr></thead>
        <tbody>
          {#if !rows}<tr><td colspan="5"><div class="skeleton" style="height:20px"></div></td></tr>{/if}
          {#each shown as r}
            <tr class="click" onclick={() => go('/cases/' + r.id)}><td class="tnum muted">{r.id}</td><td><a href={'#/cases/' + r.id}><b>{r.title}</b></a><div class="muted small"><KindBadge kind="class" hint={false} /> {r.process} v{r.version}</div></td><td class="hide-s">{r.starter_name}</td><td class="hide-s muted tnum">{fmtDate(r.created_at, true)}</td><td><Status status={r.status} outcome={r.outcome} /></td></tr>
          {/each}
          {#if rows && !shown.length}<tr><td colspan="5" class="muted" style="text-align:center;padding:24px">{t('f.empty')}</td></tr>{/if}
        </tbody>
      </table>
    </div>
  </Panes>
</div>

<style>
  @media (max-width: 700px) { :global(.hide-s) { display: none; } }
</style>
