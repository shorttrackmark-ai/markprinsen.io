<script lang="ts">
  import { BookOpen, ArrowRight } from 'lucide-svelte';
  import { api } from '../lib/api';
  import { t, fmtDate } from '../lib/i18n.svelte';
  let list = $state<any[] | null>(null), q = $state('');
  api.get('/handbook').then(r => (list = r));
  const groups = $derived.by(() => {
    const m = new Map<string, any[]>();
    for (const p of (list || []).filter(p => !q || (p.name + ' ' + p.purpose + ' ' + p.description).toLowerCase().includes(q.toLowerCase()))) {
      const k = p.department || '—'; if (!m.has(k)) m.set(k, []); m.get(k)!.push(p);
    }
    return [...m.entries()];
  });
</script>

<div class="page">
  <div class="page-head"><div class="titles"><h1>{t('hb.title')}</h1><p class="muted">{t('hb.lead')}</p></div>
    <input class="input search" type="search" placeholder={t('search')} bind:value={q} aria-label={t('search')} /></div>
  {#if !list}<div class="skeleton" style="height:200px"></div>{/if}
  {#each groups as [dept, items]}
    <section class="section">
      <header><span class="eyebrow">{dept}</span></header>
      <div class="card list">
        {#each items as p}
          <a class="item" href={'#/handbook/' + p.id}>
            <span class="glyph"><BookOpen size={17} /></span>
            <span class="main"><span class="title">{p.name}</span><span class="sub">{p.purpose || p.description}</span></span>
            <span class="meta small muted">{t('hb.version', { v: p.version })}{#if p.owner}{' · ' + p.owner}{/if}</span>
            <ArrowRight size={16} class="faint" />
          </a>
        {/each}
      </div>
    </section>
  {/each}
</div>

<style>
  .search { max-width: 260px; }
  .glyph { width: 34px; height: 34px; border-radius: 4px; background: var(--surface-2); color: var(--ink-2); border: 1px solid var(--line); display: grid; place-items: center; flex: none; }
  .meta { white-space: nowrap; }
  @media (max-width: 600px) { .meta { display: none; } }
</style>
