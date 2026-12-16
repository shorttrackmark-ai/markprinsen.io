<script lang="ts">
  import { fmtValue } from '../i18n.svelte';
  let { fields, data }: { fields: { key: string; label: string; type: string }[]; data: Record<string, unknown> } = $props();
  const shown = $derived(fields.filter(f => data[f.key] != null && data[f.key] !== '' && !(Array.isArray(data[f.key]) && !(data[f.key] as unknown[]).length)));
  const val = (f: { key: string; type: string }) => (f.type === 'person' || f.type === 'record' ? data[f.key + '_label'] ?? data[f.key] : data[f.key]);
</script>

{#if shown.length}
  <dl class="dl">
    {#each shown as f}<dt>{f.label}</dt><dd class:tnum={f.type === 'number' || f.type === 'calc'}>{fmtValue(val(f))}</dd>{/each}
  </dl>
{/if}

<style>
  .dl { display: grid; grid-template-columns: minmax(120px, max-content) 1fr; gap: 8px 20px; margin: 0; }
  dt { color: var(--muted); font-size: 13px; }
  dd { margin: 0; font-weight: 540; white-space: pre-line; overflow-wrap: anywhere; }
  @media (max-width: 480px) { .dl { grid-template-columns: 1fr; gap: 2px; } dd { margin-bottom: 8px; } }
</style>
