<script lang="ts">
  // Elements that show something instead of asking for something: headings, explanations, pictures, links, a definition
  // taken live from a register, a list from a register, and formatted text.
  import { ExternalLink } from 'lucide-svelte';
  import type { Field } from '$shared/model';
  import { api, fileUrl } from '../api';
  import { t, fmtValue } from '../i18n.svelte';

  let { field }: { field: Field } = $props();
  type Reg = { fields: Field[]; records: { id: number; data: Record<string, unknown> }[] };
  let reg = $state<Reg | null>(null), html = $state(''), denied = $state(false);

  const wanted = $derived(field.type === 'definition' || field.type === 'registerlist' ? field.recordForm ?? null : null);
  $effect(() => {
    const id = wanted; reg = null; denied = false;
    if (id) api.get<Reg>('/registers/' + id).then(r => { if (id === wanted) reg = { fields: r.fields, records: r.records.map(x => ({ ...x, data: typeof x.data === 'string' ? JSON.parse(x.data) : x.data })) }; }).catch(() => (denied = true));
  });
  $effect(() => {
    const doc = field.type === 'richtext' ? field.doc : null; html = '';
    if (doc) import('../richtext').then(m => { if (doc === field.doc) html = m.toHtml(doc); });
  });
  const shown = $derived((reg?.fields || []).filter(f => f.type !== 'section' && f.type !== 'info' && f.type !== 'calc'));
  const item = $derived(field.type === 'definition' && reg ? reg.records.find(r => r.id === field.itemId) : null);
  const cols = $derived(field.type === 'registerlist' ? shown.filter(f => !(field.columns || []).length || field.columns!.includes(f.key)).slice(0, 6) : []);
  const src = $derived(field.src ? fileUrl(field.src) : field.url || '');
</script>

{#if field.type === 'section'}
  <h3 class="section-title">{field.label}</h3>
{:else if field.type === 'info'}
  <div class="info">{#if field.label}<b>{field.label}</b>{/if}{#if field.text}<p>{field.text}</p>{/if}</div>
{:else if field.type === 'image'}
  {#if src}<figure style:width={(field.width ?? 100) + '%'}><img {src} alt={field.alt || field.label || ''} loading="lazy" />{#if field.label}<figcaption>{field.label}</figcaption>{/if}</figure>{/if}
{:else if field.type === 'link'}
  <a class="btn linkbtn" href={field.url || '#'} target="_blank" rel="noopener noreferrer">{field.label || field.url}<ExternalLink size={15} /></a>
{:else if field.type === 'definition'}
  <dl class="def">
    {#if denied}<dd class="muted">{t('cb.noAccess')}</dd>
    {:else if item}
      {@const first = shown[0]}
      <dt>{field.label || fmtValue(item.data[first?.key])}</dt>
      {#each shown.slice(1) as f}{#if item.data[f.key] != null && item.data[f.key] !== ''}<dd>{#if shown.length > 2}<span class="muted">{f.label}: </span>{/if}{fmtValue(item.data[f.key])}</dd>{/if}{/each}
    {:else if reg}<dd class="muted">{t('cb.pickItem')}</dd>{:else}<dd class="muted">…</dd>{/if}
  </dl>
{:else if field.type === 'registerlist'}
  {#if field.label}<b class="lt">{field.label}</b>{/if}
  {#if denied}<span class="muted">{t('cb.noAccess')}</span>
  {:else if reg}
    <div class="tw"><table class="table"><thead><tr>{#each cols as c}<th>{c.label}</th>{/each}</tr></thead>
      <tbody>{#each reg.records.slice(0, 50) as r}<tr>{#each cols as c}<td>{fmtValue(r.data[c.key])}</td>{/each}</tr>{/each}
        {#if !reg.records.length}<tr><td colspan={cols.length || 1} class="muted">{t('f.empty')}</td></tr>{/if}</tbody></table></div>
  {:else}<span class="muted">…</span>{/if}
{:else if field.type === 'richtext'}
  <div class="rich">{@html html}</div>
{/if}

<style>
  .section-title { margin: 4px 0 0; padding-bottom: 6px; border-bottom: 1px solid var(--line); }
  .info { padding: 10px 14px; border-left: 3px solid var(--accent); background: var(--accent-soft); border-radius: 0 4px 4px 0; } .info p { margin: 4px 0 0; white-space: pre-line; }
  figure { margin: 0; max-width: 100%; } figure img { width: 100%; height: auto; display: block; border-radius: 4px; } figcaption { font-size: 13px; color: var(--muted); margin-top: 4px; }
  .linkbtn { display: inline-flex; gap: 8px; align-items: center; }
  .def { margin: 0; padding: 10px 14px; border: 1px solid var(--line); border-radius: 4px; background: var(--surface); }
  .def dt { font-weight: 650; } .def dd { margin: 4px 0 0; }
  .lt { display: block; margin-bottom: 6px; } .tw { overflow-x: auto; }
  .rich :global(h1), .rich :global(h2), .rich :global(h3) { margin: .6em 0 .3em; } .rich :global(p) { margin: .4em 0; } .rich :global(ul), .rich :global(ol) { padding-left: 1.4em; }
  .rich :global(table) { border-collapse: collapse; width: 100%; } .rich :global(td), .rich :global(th) { border: 1px solid var(--line-strong); padding: 6px 8px; vertical-align: top; } .rich :global(th) { background: var(--surface-2); text-align: left; }
  .rich :global(img) { max-width: 100%; height: auto; border-radius: 4px; } .rich :global(blockquote) { margin: .5em 0; padding-left: 12px; border-left: 3px solid var(--line-strong); color: var(--ink-2); }
  .rich :global(a) { color: var(--accent-strong); text-decoration: underline; } .rich :global(code) { background: var(--surface-2); padding: 1px 4px; border-radius: 3px; }
</style>
