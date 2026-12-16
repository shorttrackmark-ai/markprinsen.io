<script lang="ts">
  import type { Snippet } from 'svelte';
  import { X } from 'lucide-svelte';
  import { t } from '../i18n.svelte';
  let { open = $bindable(false), title, wide = false, children }: { open: boolean; title: string; wide?: boolean; children: Snippet } = $props();
  let el: HTMLDialogElement | undefined = $state();
  $effect(() => { if (!el) return; if (open && !el.open) el.showModal(); else if (!open && el.open) el.close(); });
</script>

<dialog bind:this={el} class:wide onclose={() => (open = false)} onclick={(e) => e.target === el && (open = false)}>
  {#if open}
    <header><h2>{title}</h2><button class="icon-btn" onclick={() => (open = false)} aria-label={t('close')}><X size={18} /></button></header>
    <div class="body">{@render children()}</div>
  {/if}
</dialog>

<style>
  dialog { border: 0; padding: 0; border-radius: var(--r-lg); background: var(--surface); color: var(--ink); box-shadow: var(--shadow-lg); width: min(620px, calc(100vw - 24px)); max-height: calc(100vh - 32px); }
  dialog.wide { width: min(900px, calc(100vw - 24px)); }
  dialog::backdrop { background: rgb(10 20 19 / .45); backdrop-filter: blur(2px); }
  header { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 16px 20px; border-bottom: 1px solid var(--line); position: sticky; top: 0; background: var(--surface); z-index: 1; }
  .body { padding: 20px; }
</style>
