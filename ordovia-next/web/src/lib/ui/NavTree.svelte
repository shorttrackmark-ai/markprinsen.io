<script lang="ts">
  // The company in the menu: folders (departments, areas) with the processes and classes inside them. One tree, no second menu.
  import { Folder, FolderOpen, ChevronRight, Workflow, Database, Plus, Search } from 'lucide-svelte';
  import { api, ApiError } from '../api';
  import { route, session, go, toast, rev } from '../state.svelte';
  import { t } from '../i18n.svelte';
  import { rowsOf, folderOf, parentOf } from '../folders';
  import Dialog from './Dialog.svelte';
  import { ordered, pad, type UnitRow } from '../units';

  let items = $state<any[]>([]), q = $state('');
  const saved = (() => { try { return JSON.parse(localStorage.getItem('ordovia.tree') || '[]') as string[]; } catch { return []; } })();
  let open = $state(new Set<string>(saved));
  const load = () => api.get('/nav').then(r => (items = r)).catch(() => {});
  $effect(() => { route.path; rev.n; load(); });
  const persist = () => { try { localStorage.setItem('ordovia.tree', JSON.stringify([...open])); } catch { /* ignore */ } };
  const toggle = (p: string) => { const s = new Set(open); s.has(p) ? s.delete(p) : s.add(p); open = s; persist(); };

  const active = $derived.by(() => {
    const m = /^\/(?:handbook|build\/processes)\/(\d+)/.exec(route.path); if (m) return 'process:' + m[1];
    const c = /^\/(?:registers|build\/forms)\/(\d+)/.exec(route.path); if (c) return 'class:' + c[1];
    return '';
  });
  const key = (i: any) => i.type + ':' + i.id;
  const href = (i: any) => '#' + (i.type === 'process' ? (i.status === 'active' ? '/handbook/' : '/build/processes/') : i.status === 'active' ? '/registers/' : '/build/forms/') + i.id;
  // keep the folders around the page you are on open
  $effect(() => {
    const it = active ? items.find(i => key(i) === active) : null;
    const f = it ? folderOf(it) : '';
    if (f) { const s = new Set(open); let p = f; while (p) { s.add(p); p = parentOf(p); } if (s.size !== open.size) open = s; }
  });
  const rows = $derived(rowsOf(items, open, true));
  const found = $derived(q.trim() ? items.filter(i => (i.name + ' ' + folderOf(i) + ' ' + i.tags.join(' ')).toLowerCase().includes(q.trim().toLowerCase())) : []);

  let creating = $state(false), kind = $state<'process' | 'class'>('process'), name = $state(''), unit = $state<number | null>(null), unitList = $state<UnitRow[]>([]);
  const unitOptions = $derived(ordered(unitList.filter(u => u.kind === 'department')));
  const openCreate = () => { name = ''; unit = null; creating = true; api.get<UnitRow[]>('/units').then(u => (unitList = u)); };
  async function create(e: SubmitEvent) {
    e.preventDefault();
    try {
      const r = kind === 'process' ? await api.post('/admin/processes', { name, unit }) : await api.post('/admin/forms', { name, kind: 'register', unit });
      creating = false; await load(); go(kind === 'process' ? '/build/processes/' + r.id : '/build/forms/' + r.id);
    } catch (x) { toast(x instanceof ApiError ? t('err.required') : t('err.server'), 'danger'); }
  }
</script>

<div class="tree-head"><span class="eyebrow">{t('nav.company')}</span>
  {#if session.user?.admin || session.user?.builder}<button class="icon-btn add" onclick={openCreate} aria-label={t('nav.newProcess')} title={t('nav.newProcess')}><Plus size={16} /></button>{/if}</div>
<label class="find"><Search size={14} /><input type="search" bind:value={q} placeholder={t('nav.find')} aria-label={t('nav.find')} /></label>

<div class="tree" role="tree">
  {#if q.trim()}
    {#each found as i (key(i))}
      <a class="leaf flat" class:on={key(i) === active} href={href(i)} role="treeitem" aria-selected={key(i) === active}>
        {#if i.type === 'process'}<Workflow size={14} />{:else}<Database size={14} />{/if}<span>{i.name}<small>{folderOf(i).split('/').join(' › ')}</small></span></a>
    {/each}
    {#if !found.length}<p class="muted small none">{t('f.empty')}</p>{/if}
  {:else}
    {#each rows as r (r.kind === 'folder' ? 'f' + r.path : 'l' + key(r.item))}
      {#if r.kind === 'folder'}
        <div class="folder" style={'--d:' + r.depth} role="treeitem" aria-expanded={r.open} aria-selected="false">
          <button class="chev" class:open={r.open} onclick={() => toggle(r.path)} aria-label={r.open ? t('f.close') : t('f.open')}><ChevronRight size={14} /></button>
          <a class="flabel" href={'#/handbook?folder=' + encodeURIComponent(r.path)} onclick={() => { if (!r.open) toggle(r.path); }}>{#if r.open}<FolderOpen size={15} />{:else}<Folder size={15} />{/if}<span>{r.name}</span><b class="tnum">{r.count}</b></a>
        </div>
      {:else}
        <a class="leaf" class:on={key(r.item) === active} style={'--d:' + r.depth} href={href(r.item)} role="treeitem" aria-selected={key(r.item) === active}>
          {#if r.item.type === 'process'}<Workflow size={14} />{:else}<Database size={14} />{/if}<span>{r.item.name}</span>
          {#if r.item.status !== 'active'}<em>{t('nav.draft')}</em>{:else if r.item.type === 'process' && r.item.running}<b class="tnum" title={t('f.running', { n: r.item.running })}>{r.item.running}</b>{/if}</a>
      {/if}
    {/each}
    {#if !items.length}<p class="muted small none">{t('nav.empty')}</p>{/if}
  {/if}
</div>

<Dialog bind:open={creating} title={t('b.new')}>
  <form class="stack" onsubmit={create}>
    <div class="choices">
      <label class="choice"><input type="radio" bind:group={kind} value="process" />{t('br.process')} <span class="muted small">· {t('f.explainProcess')}</span></label>
      <label class="choice"><input type="radio" bind:group={kind} value="class" />{t('br.class')} <span class="muted small">· {t('f.explainForm')}</span></label>
    </div>
    <label class="field"><span class="label">{t('b.name')}</span><input class="input" bind:value={name} required /></label>
    <label class="field"><span class="label">{t('unit.pick')}</span><select class="input" bind:value={unit} required={!session.user?.admin}><option value={null}>{t('unit.nopick')}</option>{#each unitOptions as u}<option value={u.id}>{pad(u.depth)}{u.name}</option>{/each}</select></label>
    <div class="row"><button class="btn primary">{t('b.new')}</button></div>
  </form>
</Dialog>

<style>
  .tree-head { display: flex; align-items: center; padding: 18px 10px 4px; }
  .tree-head .eyebrow { flex: 1; }
  .add { width: 28px; height: 28px; }
  .find { display: flex; align-items: center; gap: 7px; margin: 4px 4px 6px; padding: 0 9px; border: 1px solid var(--line-strong); border-radius: var(--r); background: var(--surface); color: var(--muted); }
  .find:focus-within { border-color: var(--accent); }
  .find input { flex: 1; min-width: 0; border: 0; outline: 0; background: none; color: var(--ink); font: inherit; font-size: 13.5px; height: 32px; }
  .tree { display: flex; flex-direction: column; gap: 1px; }
  .folder { display: flex; align-items: center; padding-left: calc(2px + var(--d, 0) * 14px); }
  .chev { border: 0; background: none; color: var(--faint); width: 24px; height: 30px; display: grid; place-items: center; cursor: pointer; padding: 0; transition: transform .12s; flex: none; }
  .chev.open { transform: rotate(90deg); }
  .flabel { flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px; padding: 6px 8px 6px 2px; border-radius: var(--r-sm); color: var(--ink-2); font-weight: 560; font-size: 13.5px; text-decoration: none !important; }
  .flabel:hover { background: var(--surface-2); }
  .flabel span { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .flabel b { font-weight: 600; font-size: 12px; color: var(--muted); }
  .leaf { display: flex; align-items: center; gap: 8px; padding: 6px 8px 6px calc(26px + var(--d, 0) * 14px); border-radius: var(--r-sm); color: var(--ink-2); font-size: 13.5px; font-weight: 500; text-decoration: none !important; }
  .leaf:hover { background: var(--surface-2); color: var(--ink); }
  .leaf.on { background: var(--accent-soft); color: var(--accent-strong); font-weight: 600; }
  .leaf :global(svg) { flex: none; color: var(--muted); } .leaf.on :global(svg) { color: var(--accent-strong); }
  .leaf span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .leaf span small { display: block; font-size: 11.5px; color: var(--muted); font-weight: 450; }
  .leaf.flat { padding-left: 8px; }
  .leaf b { font-size: 11.5px; min-width: 18px; height: 18px; padding: 0 5px; border-radius: 99px; background: var(--surface-2); color: var(--muted); display: grid; place-items: center; font-weight: 650; }
  .leaf em { font-style: normal; font-size: 11px; color: var(--warn, var(--muted)); font-weight: 600; }
  .none { padding: 8px 10px; }
</style>
