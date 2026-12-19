<script lang="ts">
  // One flat list: all processes (or all registers) in one sortable table. The afdeling (department) is only a filter here.
  import { Workflow, Database, Plus } from 'lucide-svelte';
  import { api, ApiError } from '../lib/api';
  import { route, go, session, toast } from '../lib/state.svelte';
  import { t } from '../lib/i18n.svelte';
  import { sorted, toggle, mark, type Sort } from '../lib/sort';
  import { inFolder, folderOf, allTags, allFolders } from '../lib/folders';
  import { ordered, pad, type UnitRow } from '../lib/units';
  import Dialog from '../lib/ui/Dialog.svelte';
  let list = $state<any[] | null>(null), q = $state(''), tag = $state(''), sort = $state<Sort>({ key: 'name', dir: 1 });
  const load = () => api.get('/nav').then(r => (list = r));
  load();
  const kind = $derived<'process' | 'class'>(route.path.startsWith('/registers') || route.path.startsWith('/build/forms') ? 'class' : 'process');
  let folder = $state(route.query.get('folder') || '');
  const href = (i: any) => '/' + (i.type === 'process' ? (i.status === 'active' ? 'handbook/' : 'build/processes/') : i.status === 'active' ? 'registers/' : 'build/forms/') + i.id;
  const ofKind = $derived((list || []).filter(i => i.type === kind));
  const folders = $derived(allFolders(ofKind));
  const scoped = $derived(ofKind.filter(i => inFolder(i, folder)));
  const rows = $derived(sorted(scoped.filter(i => (!tag || i.tags.includes(tag)) && (!q || (i.name + ' ' + i.tags.join(' ')).toLowerCase().includes(q.toLowerCase()))), sort));
  const th = (k: string) => (sort = toggle(sort, k));
  const canBuild = $derived(!!(session.user?.admin || session.user?.builder));

  let creating = $state(false), name = $state(''), unit = $state<number | null>(null), unitList = $state<UnitRow[]>([]);
  api.get<UnitRow[]>('/units').then(u => (unitList = u));
  const unitOptions = $derived(ordered(unitList.filter(u => u.kind === 'department')));
  /** A new process opens its editor at once; name and place are asked at the first save (place starts at the department you were looking at). */
  const newOne = () => { if (kind === 'process') go('/build/processes/new' + (folderUnit() ? '?unit=' + folderUnit() : '')); else openCreate(); };
  const folderUnit = () => (folder ? unitList.find(u => u.kind === 'department' && u.path === folder)?.id : '') ?? '';
  const openCreate = () => { name = ''; unit = null; creating = true; api.get<UnitRow[]>('/units').then(u => (unitList = u)); };
  async function create(e: SubmitEvent) {
    e.preventDefault();
    try {
      const r = kind === 'process' ? await api.post('/admin/processes', { name, unit }) : await api.post('/admin/forms', { name, kind: 'register', unit });
      creating = false; go(kind === 'process' ? '/build/processes/' + r.id : '/build/forms/' + r.id);
    } catch (x) { toast(x instanceof ApiError ? t('err.required') : t('err.server'), 'danger'); }
  }
</script>

<div class="page wide">
  <div class="page-head"><div class="titles">
    <h1>{kind === 'process' ? t('nav.processes') : t('nav.registers')}</h1>
    <p class="muted">{kind === 'process' ? t('ls.processLead') : t('ls.registerLead')}</p></div>
    {#if kind === 'process'}<a class="btn ghost sm" href="#/cases">{t('nav.cases')}</a>{/if}
    {#if canBuild}<button class="btn primary sm" onclick={newOne}><Plus size={15} />{kind === 'process' ? t('b.newProcess') : t('ls.newRegister')}</button>{/if}</div>
  <div class="row" style="--gap:10px">
    <input class="input" style="width:220px" type="search" placeholder={t('search')} bind:value={q} aria-label={t('search')} />
    {#if folders.length}<select class="input" style="width:auto" bind:value={folder} aria-label={t('ls.dept')}><option value="">{t('ls.allDepts')}</option>{#each folders as f}<option value={f}>{pad(f.split('/').length - 1)}{f.split('/').pop()}</option>{/each}</select>{/if}
  </div>
  {#if !list}<div class="skeleton" style="height:240px"></div>
  {:else}
    {#if allTags(scoped).length}
      <div class="chips"><button class="chip" class:on={!tag} onclick={() => (tag = '')}>{t('f.every')}</button>{#each allTags(scoped) as [name, n]}<button class="chip" class:on={tag === name} onclick={() => (tag = tag === name ? '' : name)}>{name}<b>{n}</b></button>{/each}</div>
    {/if}
    <div class="table-wrap">
      <table class="table">
        <thead><tr>
          <th><button class="sorth" onclick={() => th('name')}>{t('b.name')}{mark(sort, 'name')}</button></th>
          <th class="hide-s"><button class="sorth" onclick={() => th('folder')}>{t('ls.dept')}{mark(sort, 'folder')}</button></th>
          <th class="hide-s"><button class="sorth" onclick={() => th('running')}>{kind === 'process' ? t('tab.cases') : t('f.instances')}{mark(sort, 'running')}</button></th></tr></thead>
        <tbody>
          {#each rows as i (i.type + i.id)}
            <tr class="click" onclick={() => go(href(i))}>
              <td><div class="row" style="--gap:10px"><span class="ic">{#if i.type === 'process'}<Workflow size={16} />{:else}<Database size={16} />{/if}</span>
                <a href={'#' + href(i)}><b>{i.name}</b></a>{#each i.tags as tg}<span class="tag">{tg}</span>{/each}{#if i.status !== 'active' && canBuild}<span class="badge warn">{t('nav.draft')}</span>{/if}</div></td>
              <td class="hide-s muted small">{folderOf(i).split('/').join(' › ') || '–'}</td>
              <td class="hide-s tnum">{#if i.type === 'process'}{i.running ? t('f.running', { n: i.running }) : '–'}{:else}{i.count}{/if}</td>
            </tr>
          {/each}
          {#if !rows.length}<tr><td colspan="3" class="muted center">{t('f.empty')}</td></tr>{/if}
        </tbody>
      </table>
    </div>
  {/if}
</div>

<Dialog bind:open={creating} title={kind === 'process' ? t('b.newProcess') : t('ls.newRegister')}>
  <form class="stack" onsubmit={create}>
    <label class="field"><span class="label">{t('b.name')}</span><input class="input" bind:value={name} required /></label>
    <label class="field"><span class="label">{t('unit.pick')}</span><select class="input" bind:value={unit} required={!session.user?.admin}><option value={null}>{t('unit.nopick')}</option>{#each unitOptions as u}<option value={u.id}>{pad(u.depth)}{u.name}</option>{/each}</select></label>
    <div class="row"><button class="btn primary">{t('b.new')}</button></div>
  </form>
</Dialog>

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
