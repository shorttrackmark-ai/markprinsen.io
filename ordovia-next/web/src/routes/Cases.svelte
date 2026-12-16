<script lang="ts">
  import { api } from '../lib/api';
  import { session, go } from '../lib/state.svelte';
  import { t, fmtDate } from '../lib/i18n.svelte';
  import Status from '../lib/ui/Status.svelte';

  let scope = $state<'mine' | 'all'>('mine'), status = $state(''), q = $state('');
  let rows = $state<any[] | null>(null);
  $effect(() => { rows = null; api.get(`/cases?scope=${scope}${status ? '&status=' + status : ''}`).then(r => (rows = r)); });
  const shown = $derived((rows || []).filter(r => !q || (r.title + ' ' + r.process + ' ' + (r.outcome || '')).toLowerCase().includes(q.toLowerCase())));
</script>

<div class="page">
  <div class="page-head"><div class="titles"><h1>{t('nav.cases')}</h1></div>
    <input class="input search" type="search" placeholder={t('search')} bind:value={q} aria-label={t('search')} /></div>
  <div class="row">
    {#if session.user?.admin}
      <div class="seg"><button class:on={scope === 'mine'} onclick={() => (scope = 'mine')}>{t('case.mine')}</button><button class:on={scope === 'all'} onclick={() => (scope = 'all')}>{t('case.all')}</button></div>
    {/if}
    <div class="seg">{#each ['', 'open', 'done', 'stuck'] as s}<button class:on={status === s} onclick={() => (status = s)}>{s ? t('case.status.' + s) : '•••'}</button>{/each}</div>
  </div>
  <div class="card table-wrap">
    <table class="table">
      <thead><tr><th>#</th><th>{t('nav.processes')}</th><th>{t('case.started', { n: '' }).trim()}</th><th>{t('as.when')}</th><th></th></tr></thead>
      <tbody>
        {#if !rows}<tr><td colspan="5"><div class="skeleton" style="height:20px"></div></td></tr>{/if}
        {#each shown as r}
          <tr class="click" onclick={() => go('/cases/' + r.id)}><td class="tnum muted">{r.id}</td><td><a href={'#/cases/' + r.id}><b>{r.process}</b></a></td><td>{r.starter_name}</td><td class="muted tnum">{fmtDate(r.created_at, true)}</td><td><Status status={r.status} outcome={r.outcome} /></td></tr>
        {/each}
      </tbody>
    </table>
  </div>
</div>

<style>
  .search { max-width: 260px; }
</style>
