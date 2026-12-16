<script lang="ts">
  // Two panes: a vertical pane on the left to narrow things down (department, register, process, status),
  // the working area on the right. On a phone the left pane becomes a scrolling row of chips above the list.
  import type { Snippet } from 'svelte';
  import { Search } from 'lucide-svelte';
  import { t } from '../i18n.svelte';
  export type Group = { key: string; label: string; count: number };
  let { title, groups, selected = $bindable(''), q = $bindable(), allLabel, head, children }: {
    title: string; groups: Group[]; selected?: string; q?: string; allLabel?: string; head?: Snippet; children: Snippet;
  } = $props();
  const total = $derived(groups.reduce((a, g) => a + g.count, 0));
</script>

<div class="panes">
  <aside class="pane" aria-label={title}>
    <div class="ph"><span class="eyebrow">{title}</span></div>
    {#if q !== undefined}<label class="find"><Search size={15} /><input type="search" bind:value={q} placeholder={t('search')} aria-label={t('search')} /></label>{/if}
    <nav>
      {#if allLabel}<button class="g" class:on={selected === ''} onclick={() => (selected = '')}><span>{allLabel}</span><b class="tnum">{total}</b></button>{/if}
      {#each groups as g (g.key)}
        <button class="g" class:on={selected === g.key} onclick={() => (selected = g.key)}><span>{g.label}</span><b class="tnum">{g.count}</b></button>
      {/each}
    </nav>
    {#if head}<div class="ph-extra">{@render head()}</div>{/if}
  </aside>
  <div class="work">{@render children()}</div>
</div>

<style>
  .panes { display: grid; grid-template-columns: 248px minmax(0, 1fr); gap: 20px; align-items: start; }
  .pane { position: sticky; top: 16px; background: var(--surface); border: 1px solid var(--line); border-radius: var(--r-lg); padding: 12px; display: flex; flex-direction: column; gap: 10px; max-height: calc(100vh - 32px); overflow-y: auto; }
  .ph { padding: 2px 6px; }
  .find { display: flex; align-items: center; gap: 8px; padding: 0 10px; border: 1px solid var(--line-strong); border-radius: var(--r); background: var(--surface); color: var(--muted); }
  .find:focus-within { border-color: var(--accent); }
  .find input { flex: 1; min-width: 0; border: 0; outline: 0; background: none; color: var(--ink); font: inherit; height: 34px; }
  nav { display: flex; flex-direction: column; gap: 1px; }
  .g { display: flex; align-items: center; justify-content: space-between; gap: 10px; width: 100%; padding: 8px 10px; border: 0; border-radius: var(--r-sm); background: none; color: var(--ink-2); font: 540 13.5px var(--font); text-align: left; cursor: pointer; }
  .g span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .g b { font-weight: 600; font-size: 12px; color: var(--muted); }
  .g:hover { background: var(--surface-2); }
  .g.on { background: var(--accent-soft); color: var(--accent-strong); } .g.on b { color: var(--accent-strong); }
  .work { min-width: 0; display: flex; flex-direction: column; gap: 16px; }
  @media (max-width: 880px) {
    .panes { grid-template-columns: 1fr; gap: 12px; }
    .pane { position: static; max-height: none; padding: 10px; }
    .ph { display: none; }
    nav { flex-direction: row; overflow-x: auto; gap: 6px; padding-bottom: 2px; scrollbar-width: thin; }
    .g { width: auto; flex: none; border: 1px solid var(--line); border-radius: 999px; padding: 6px 12px; gap: 8px; }
    .g.on { border-color: var(--accent); }
  }
</style>
