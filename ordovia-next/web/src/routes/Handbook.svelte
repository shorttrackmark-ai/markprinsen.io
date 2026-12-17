<script lang="ts">
  import { api } from '../lib/api';
  import { go } from '../lib/state.svelte';
  import { t, fmtDate } from '../lib/i18n.svelte';
  import { sorted, toggle, mark, type Sort } from '../lib/sort';
  import { inFolder, folderOf } from '../lib/folders';
  import FolderPane from '../lib/ui/FolderPane.svelte';
  import KindBadge from '../lib/ui/KindBadge.svelte';
  let list = $state<any[] | null>(null), q = $state(''), folder = $state(''), tag = $state(''), sort = $state<Sort>({ key: 'name', dir: 1 });
  api.get('/handbook').then(r => (list = r));
  const rows = $derived(sorted((list || []).filter(p => inFolder(p, folder) && (!tag || p.tags.includes(tag)) && (!q || (p.name + ' ' + p.purpose + ' ' + p.description + ' ' + (p.owner || '') + ' ' + p.tags.join(' ')).toLowerCase().includes(q.toLowerCase()))), sort));
  const th = (k: string) => (sort = toggle(sort, k));
</script>

<div class="page wide">
  <div class="page-head"><div class="titles"><h1>{t('hb.title')}</h1><p class="muted">{t('hb.lead')}</p>
    <p class="small muted"><KindBadge kind="class" /> {t('f.explainProcess')}</p></div></div>
  {#if !list}<div class="skeleton" style="height:240px"></div>
  {:else}
    <div class="panes">
      <FolderPane title={t('f.folder')} items={list} bind:selected={folder} bind:tag bind:q allLabel={t('f.allProcesses')} />
      <div class="work">
        <div class="card table-wrap">
          <table class="table">
            <thead><tr>
              <th><button class="sorth" onclick={() => th('name')}>{t('b.name')}{mark(sort, 'name')}</button></th>
              <th class="hide-s"><button class="sorth" onclick={() => th('running')}>{t('f.instances')}{mark(sort, 'running')}</button></th>
              <th class="hide-s"><button class="sorth" onclick={() => th('owner')}>{t('hb.owner')}{mark(sort, 'owner')}</button></th>
              <th class="hide-s"><button class="sorth" onclick={() => th('review_at')}>{t('hb.review')}{mark(sort, 'review_at')}</button></th></tr></thead>
            <tbody>
              {#each rows as p}
                <tr class="click" onclick={() => go('/handbook/' + p.id)}>
                  <td><a href={'#/handbook/' + p.id}><b>{p.name}</b></a> <span class="muted tnum small">v{p.version}</span>
                    <div class="muted small clamp">{folderOf(p).split('/').join(' › ') || '–'} · {p.purpose || p.description}</div>
                    {#if p.tags.length}<div class="tg">{#each p.tags as tg}<span class="tag">{tg}</span>{/each}</div>{/if}</td>
                  <td class="hide-s tnum">{p.running ? t('f.running', { n: p.running }) : '–'}<div class="muted small">{p.instances} {t('f.instances').toLowerCase()}</div></td>
                  <td class="hide-s">{p.owner || '–'}</td><td class="hide-s tnum">{p.review_at ? fmtDate(p.review_at) : '–'}</td>
                </tr>
              {/each}
              {#if !rows.length}<tr><td colspan="4" class="muted center">{t('f.empty')}</td></tr>{/if}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  {/if}
</div>

<style>
  .panes { display: grid; grid-template-columns: 268px minmax(0, 1fr); gap: 20px; align-items: start; }
  .work { min-width: 0; }
  .clamp { max-width: 56ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .center { text-align: center; padding: 24px; }
  .tg { display: flex; gap: 5px; flex-wrap: wrap; margin-top: 4px; }
  .tag { font-size: 11.5px; font-weight: 600; color: var(--accent-strong); background: var(--accent-soft); border-radius: 999px; padding: 1px 8px; }
  @media (max-width: 880px) { .panes { grid-template-columns: 1fr; } }
  @media (max-width: 700px) { :global(.hide-s) { display: none; } }
</style>
