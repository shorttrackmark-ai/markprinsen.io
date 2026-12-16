<script lang="ts">
  import { api } from '../lib/api';
  import { go } from '../lib/state.svelte';
  import { t, fmtDate } from '../lib/i18n.svelte';
  import { sorted, toggle, mark, type Sort } from '../lib/sort';
  import Panes from '../lib/ui/Panes.svelte';
  let list = $state<any[] | null>(null), q = $state(''), dept = $state(''), sort = $state<Sort>({ key: 'name', dir: 1 });
  api.get('/handbook').then(r => (list = r));
  const NONE = '\u0000';
  const dOf = (p: any) => p.department || NONE;
  const groups = $derived.by(() => {
    const m = new Map<string, number>();
    for (const p of list || []) m.set(dOf(p), (m.get(dOf(p)) || 0) + 1);
    return [...m.entries()].sort((a, b) => (a[0] === NONE ? 1 : b[0] === NONE ? -1 : a[0].localeCompare(b[0], 'nl'))).map(([key, count]) => ({ key, count, label: key === NONE ? t('f.noDept') : key }));
  });
  const rows = $derived(sorted((list || []).filter(p => (!dept || dOf(p) === dept) && (!q || (p.name + ' ' + p.purpose + ' ' + p.description + ' ' + (p.owner || '')).toLowerCase().includes(q.toLowerCase()))), sort));
  const th = (k: string) => (sort = toggle(sort, k));
</script>

<div class="page wide">
  <div class="page-head"><div class="titles"><h1>{t('hb.title')}</h1><p class="muted">{t('hb.lead')}</p></div></div>
  {#if !list}<div class="skeleton" style="height:240px"></div>
  {:else}
    <Panes title={t('b.department')} {groups} bind:selected={dept} bind:q allLabel={t('f.allDepts')}>
      <div class="card table-wrap">
        <table class="table">
          <thead><tr>
            <th><button class="sorth" onclick={() => th('name')}>{t('b.name')}{mark(sort, 'name')}</button></th>
            <th class="hide-s"><button class="sorth" onclick={() => th('owner')}>{t('hb.owner')}{mark(sort, 'owner')}</button></th>
            <th class="hide-s"><button class="sorth" onclick={() => th('version')}>{t('f.version')}{mark(sort, 'version')}</button></th>
            <th class="hide-s"><button class="sorth" onclick={() => th('review_at')}>{t('hb.review')}{mark(sort, 'review_at')}</button></th></tr></thead>
          <tbody>
            {#each rows as p}
              <tr class="click" onclick={() => go('/handbook/' + p.id)}>
                <td><a href={'#/handbook/' + p.id}><b>{p.name}</b></a><div class="muted small clamp">{p.purpose || p.description}</div></td>
                <td class="hide-s">{p.owner || '–'}</td><td class="hide-s tnum">v{p.version}</td><td class="hide-s tnum">{p.review_at ? fmtDate(p.review_at) : '–'}</td>
              </tr>
            {/each}
            {#if !rows.length}<tr><td colspan="4" class="muted center">{t('f.empty')}</td></tr>{/if}
          </tbody>
        </table>
      </div>
    </Panes>
  {/if}
</div>

<style>
  .clamp { max-width: 62ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .center { text-align: center; padding: 24px; }
  @media (max-width: 700px) { :global(.hide-s) { display: none; } }
</style>
