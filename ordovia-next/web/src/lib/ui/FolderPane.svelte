<script lang="ts">
  // The left pane for classes: a folder tree (open/close), tags to narrow down, and search.
  // With `leaves` the classes themselves are listed inside their folder (an explorer); otherwise a click filters the list on the right.
  import type { Snippet } from 'svelte';
  import { Folder, FolderOpen, ChevronRight, Search, Tag } from 'lucide-svelte';
  import { t } from '../i18n.svelte';
  import { folderOf, rowsOf, allTags, NONE, parentOf } from '../folders';
  let { items, selected = $bindable(''), tag = $bindable(''), q = $bindable(), title, allLabel, leaves = false, activeId = null, onpick, children }: {
    items: any[]; selected?: string; tag?: string; q?: string; title: string; allLabel?: string; leaves?: boolean; activeId?: number | string | null; onpick?: (item: any) => void; children?: Snippet;
  } = $props();
  let open = $state(new Set<string>()), seeded = false;
  // start with the first level open; open the folder of the active item or selection
  $effect(() => {
    if (!seeded && items.length) { seeded = true; const s = new Set<string>(); for (const it of items) { const f = folderOf(it); if (f) s.add(f.split('/')[0]); } open = s; }
  });
  $effect(() => {
    const act = activeId != null ? items.find(i => String(i.id) === String(activeId)) : null;
    const f = act ? folderOf(act) : selected && selected !== NONE ? selected : '';
    if (f) { const s = new Set(open); let p = f; while (p) { s.add(p); p = parentOf(p); } if (s.size !== open.size) open = s; }
  });
  const rows = $derived(rowsOf(items, open, leaves));
  const tags = $derived(allTags(items));
  const unfiled = $derived(items.filter(i => !folderOf(i)).length);
  // narrow screens: the pane is one line (the current choice) that unfolds on tap
  let unfolded = $state(false);
  const current = $derived(leaves ? (items.find(i => String(i.id) === String(activeId))?.name || title) : selected === NONE ? t('f.noFolder') : selected ? selected.split('/').join(' › ') : allLabel || title);
  const toggle = (p: string) => { const s = new Set(open); s.has(p) ? s.delete(p) : s.add(p); open = s; };
</script>

<aside class="pane" class:unfolded aria-label={title}>
  <button class="fold" onclick={() => (unfolded = !unfolded)} aria-expanded={unfolded}><Folder size={16} /><span><small>{title}</small>{current}</span><ChevronRight size={16} class="fc" /></button>
  <div class="ph"><span class="eyebrow">{title}</span></div>
  {#if q !== undefined}<label class="find"><Search size={15} /><input type="search" bind:value={q} placeholder={t('search')} aria-label={t('search')} /></label>{/if}
  <nav class="tree">
    {#if !leaves}<button class="g" class:on={selected === ''} onclick={() => (selected = '')}><Folder size={15} /><span>{allLabel}</span><b class="tnum">{items.length}</b></button>{/if}
    {#each rows as r (r.kind === 'folder' ? 'f' + r.path : 'l' + r.item.id)}
      {#if r.kind === 'folder'}
        <div class="g row-f" class:on={!leaves && selected === r.path} style={'--d:' + r.depth}>
          <button class="chev" class:open={r.open} onclick={() => toggle(r.path)} aria-label={r.open ? t('f.close') : t('f.open')} disabled={!r.hasKids}><ChevronRight size={14} /></button>
          <button class="lab" onclick={() => { if (leaves) toggle(r.path); else { selected = r.path; if (!r.open) toggle(r.path); } }}>{#if r.open}<FolderOpen size={15} />{:else}<Folder size={15} />{/if}<span>{r.name}</span><b class="tnum">{r.count}</b></button>
        </div>
      {:else}
        <button class="g leaf" class:on={String(r.item.id) === String(activeId)} style={'--d:' + r.depth} onclick={() => onpick?.(r.item)}><span class="dot"></span><span>{r.item.name}</span>{#if r.item.count != null}<b class="tnum">{r.item.count}</b>{/if}</button>
      {/if}
    {/each}
    {#if !leaves && unfiled}<button class="g" class:on={selected === NONE} onclick={() => (selected = NONE)}><Folder size={15} /><span class="muted">{t('f.noFolder')}</span><b class="tnum">{unfiled}</b></button>{/if}
  </nav>
  {#if tags.length}
    <div class="tags"><span class="eyebrow"><Tag size={12} /> {t('f.tags')}</span>
      <div class="chips">{#each tags as [name, n]}<button class="chip" class:on={tag === name} onclick={() => (tag = tag === name ? '' : name)}>{name}<b>{n}</b></button>{/each}</div></div>
  {/if}
  {#if children}<div class="extra">{@render children()}</div>{/if}
</aside>

<style>
  .pane { position: sticky; top: 16px; background: var(--surface); border: 1px solid var(--line); border-radius: var(--r-lg); padding: 12px; display: flex; flex-direction: column; gap: 10px; max-height: calc(100vh - 32px); overflow-y: auto; }
  .ph { padding: 2px 6px; }
  .find { display: flex; align-items: center; gap: 8px; padding: 0 10px; border: 1px solid var(--line-strong); border-radius: var(--r); background: var(--surface); color: var(--muted); }
  .find:focus-within { border-color: var(--accent); }
  .find input { flex: 1; min-width: 0; border: 0; outline: 0; background: none; color: var(--ink); font: inherit; height: 34px; }
  .tree { display: flex; flex-direction: column; gap: 1px; }
  .g { display: flex; align-items: center; gap: 8px; width: 100%; padding: 6px 8px 6px calc(8px + var(--d, 0) * 16px); border: 0; border-radius: var(--r-sm); background: none; color: var(--ink-2); font: 540 13.5px var(--font); text-align: left; cursor: pointer; }
  .g span { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .g b { font-weight: 600; font-size: 12px; color: var(--muted); }
  .g:hover { background: var(--surface-2); }
  .g.on { background: var(--accent-soft); color: var(--accent-strong); } .g.on b { color: var(--accent-strong); }
  .row-f { padding: 0 8px 0 calc(2px + var(--d, 0) * 16px); gap: 0; cursor: default; }
  .chev { border: 0; background: none; color: var(--faint); width: 22px; height: 30px; display: grid; place-items: center; cursor: pointer; padding: 0; transition: transform .12s; flex: none; }
  .chev.open { transform: rotate(90deg); } .chev:disabled { opacity: .25; cursor: default; }
  .lab { flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px; border: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; padding: 6px 0; }
  .lab span { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .lab b { font-weight: 600; font-size: 12px; color: var(--muted); }
  .leaf { padding-left: calc(30px + var(--d, 0) * 16px - 16px); font-weight: 500; }
  .leaf .dot { width: 5px; height: 5px; border-radius: 50%; background: var(--faint); flex: none; }
  .tags { display: flex; flex-direction: column; gap: 6px; padding: 4px 4px 0; border-top: 1px solid var(--line); margin-top: 2px; padding-top: 10px; }
  .tags .eyebrow { display: flex; align-items: center; gap: 5px; }
  .chips { display: flex; flex-wrap: wrap; gap: 6px; }
  .chip { display: inline-flex; align-items: center; gap: 6px; border: 1px solid var(--line-strong); background: var(--surface); color: var(--ink-2); border-radius: 999px; padding: 3px 10px; font: 540 12.5px var(--font); cursor: pointer; }
  .chip b { font-weight: 600; color: var(--muted); font-size: 11.5px; }
  .chip:hover { border-color: var(--accent); } .chip.on { background: var(--accent); border-color: var(--accent); color: var(--accent-ink); } .chip.on b { color: var(--accent-ink); }
  .extra { border-top: 1px solid var(--line); padding-top: 10px; }
  .fold { display: none; }
  @media (max-width: 880px) {
    .pane { position: static; max-height: 70vh; padding: 6px; }
    .fold { display: flex; align-items: center; gap: 10px; width: 100%; border: 0; background: none; color: var(--ink); font: 600 14px var(--font); text-align: left; padding: 8px 8px; cursor: pointer; min-height: 44px; }
    .fold span { flex: 1; min-width: 0; display: flex; flex-direction: column; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .fold small { font-weight: 600; font-size: 11px; color: var(--muted); text-transform: uppercase; letter-spacing: .06em; }
    :global(.fc) { transition: transform .12s; } .unfolded :global(.fc) { transform: rotate(90deg); }
    .ph, .find, .tree, .tags, .extra { display: none; }
    .unfolded .find, .unfolded .tree, .unfolded .tags, .unfolded .extra { display: flex; }
  }
</style>
