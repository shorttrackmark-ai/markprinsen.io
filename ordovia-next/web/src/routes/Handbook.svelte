<script lang="ts">
  // The overview of a folder (or of everything): processes and classes in one sortable table. The menu on the left is the tree.
  import { Workflow, Database } from 'lucide-svelte';
  import { api } from '../lib/api';
  import { route, go, session } from '../lib/state.svelte';
  import { t } from '../lib/i18n.svelte';
  import { sorted, toggle, mark, type Sort } from '../lib/sort';
  import { inFolder, folderOf, allTags } from '../lib/folders';
  import KindBadge from '../lib/ui/KindBadge.svelte';
  let list = $state<any[] | null>(null), q = $state(''), tag = $state(''), sort = $state<Sort>({ key: 'name', dir: 1 });
  api.get('/nav').then(r => (list = r));
  const folder = $derived(route.query.get('folder') || '');
  const href = (i: any) => '/' + (i.type === 'process' ? (i.status === 'active' ? 'handbook/' : 'build/processes/') : i.status === 'active' ? 'registers/' : 'build/forms/') + i.id;
  const scoped = $derived((list || []).filter(i => inFolder(i, folder)));
  const rows = $derived(sorted(scoped.filter(i => (!tag || i.tags.includes(tag)) && (!q || (i.name + ' ' + i.tags.join(' ')).toLowerCase().includes(q.toLowerCase()))), sort));
  const th = (k: string) => (sort = toggle(sort, k));
</script>

<div class="page wide">
  <div class="page-head"><div class="titles">
    <h1>{folder ? folder.split('/').join(' › ') : t('br.title')}</h1>
    <p class="muted">{t('br.lead')}</p></div>
    <input class="input" style="width:220px" type="search" placeholder={t('search')} bind:value={q} aria-label={t('search')} /></div>
  {#if !list}<div class="skeleton" style="height:240px"></div>
  {:else}
    {#if allTags(scoped).length}
      <div class="chips"><button class="chip" class:on={!tag} onclick={() => (tag = '')}>{t('f.every')}</button>{#each allTags(scoped) as [name, n]}<button class="chip" class:on={tag === name} onclick={() => (tag = tag === name ? '' : name)}>{name}<b>{n}</b></button>{/each}</div>
    {/if}
    <div class="card table-wrap">
      <table class="table">
        <thead><tr>
          <th><button class="sorth" onclick={() => th('name')}>{t('b.name')}{mark(sort, 'name')}</button></th>
          <th class="hide-s"><button class="sorth" onclick={() => th('type')}>{t('b.kind')}{mark(sort, 'type')}</button></th>
          <th class="hide-s"><button class="sorth" onclick={() => th('folder')}>{t('f.folder')}{mark(sort, 'folder')}</button></th>
          <th class="hide-s"><button class="sorth" onclick={() => th('running')}>{t('f.instances')}{mark(sort, 'running')}</button></th></tr></thead>
        <tbody>
          {#each rows as i (i.type + i.id)}
            <tr class="click" onclick={() => go(href(i))}>
              <td><div class="row" style="--gap:10px"><span class="ic">{#if i.type === 'process'}<Workflow size={16} />{:else}<Database size={16} />{/if}</span>
                <a href={'#' + href(i)}><b>{i.name}</b></a>{#each i.tags as tg}<span class="tag">{tg}</span>{/each}{#if i.status !== 'active' && session.user?.admin}<span class="badge warn">{t('nav.draft')}</span>{/if}</div></td>
              <td class="hide-s">{i.type === 'process' ? t('br.process') : t('br.class')}</td>
              <td class="hide-s muted small">{folderOf(i).split('/').join(' › ') || '–'}</td>
              <td class="hide-s tnum">{#if i.type === 'process'}{i.running ? t('f.running', { n: i.running }) : '–'}{:else}{i.count}{/if}</td>
            </tr>
          {/each}
          {#if !rows.length}<tr><td colspan="4" class="muted center">{t('f.empty')}</td></tr>{/if}
        </tbody>
      </table>
    </div>
  {/if}
</div>

<style>
  .center { text-align: center; padding: 24px; }
  .ic { color: var(--muted); display: inline-flex; }
  .tag { font-size: 11.5px; font-weight: 600; color: var(--accent-strong); background: var(--accent-soft); border-radius: 999px; padding: 1px 8px; }
  .chips { display: flex; flex-wrap: wrap; gap: 6px; }
  .chip { display: inline-flex; align-items: center; gap: 6px; border: 1px solid var(--line-strong); background: var(--surface); color: var(--ink-2); border-radius: 999px; padding: 3px 11px; font: 540 12.5px var(--font); cursor: pointer; min-height: 30px; }
  .chip b { font-weight: 600; color: var(--muted); font-size: 11.5px; } .chip:hover { border-color: var(--accent); }
  .chip.on { background: var(--accent); border-color: var(--accent); color: var(--accent-ink); } .chip.on b { color: var(--accent-ink); }
  @media (max-width: 700px) { :global(.hide-s) { display: none; } }
</style>
