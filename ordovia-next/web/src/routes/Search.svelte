<script lang="ts">
  // Zoeken: one box for everything you may see. Procedures, registers, runs (by number, title or procedure) and register items.
  import { Workflow, Database, Play, FileText, Search as SearchIcon } from 'lucide-svelte';
  import { api } from '../lib/api';
  import { route, go } from '../lib/state.svelte';
  import { t } from '../lib/i18n.svelte';
  import Status from '../lib/ui/Status.svelte';

  type Res = { processes: any[]; registers: any[]; runs: any[]; items: any[] };
  let q = $state(route.query.get('q') || ''), res = $state<Res | null>(null), busy = $state(false), regs = $state<any[]>([]);
  api.get<any[]>('/nav').then(n => (regs = n.filter(x => x.type === 'class' && x.status === 'active')));
  let timer: ReturnType<typeof setTimeout> | undefined, asked = '';
  $effect(() => {
    const s = q.trim();
    clearTimeout(timer);
    if (s.length < 2) { res = null; return; }
    timer = setTimeout(async () => {
      asked = s; busy = true;
      const r = await api.get<Res>('/search?q=' + encodeURIComponent(s)).catch(() => null);
      if (asked === s) { res = r; busy = false; }
    }, 180);
  });
  const procHref = (p: any) => (p.status === 'active' ? '/handbook/' : '/build/processes/') + p.id;
  const total = $derived(res ? res.processes.length + res.registers.length + res.runs.length + res.items.length : 0);
  /** Enter opens the first hit. */
  function first(e: SubmitEvent) {
    e.preventDefault(); if (!res) return;
    const h = res.runs[0] ? '/cases/' + res.runs[0].id : res.processes[0] ? procHref(res.processes[0]) : res.registers[0] ? '/registers/' + res.registers[0].id : res.items[0] ? `/registers/${res.items[0].form_id}?r=${res.items[0].id}` : '';
    if (h) go(h);
  }
</script>

<div class="page">
  <form class="box" onsubmit={first} role="search">
    <SearchIcon size={20} class="faint" />
    <!-- svelte-ignore a11y_autofocus -->
    <input type="search" bind:value={q} placeholder={t('sr.place')} aria-label={t('nav.search')} autofocus />
    {#if busy}<span class="muted small">…</span>{/if}
  </form>

  {#if !res}
    <section class="section">
      <header><h2>{t('sr.browse')}</h2></header>
      <div class="card list">
        <a class="item" href="#/cases"><span class="ic"><Play size={16} /></span><span class="main"><span class="title">{t('nav.cases')}</span><span class="sub">{t('sr.runsHint')}</span></span></a>
        {#each regs as r}<a class="item" href={'#/registers/' + r.id}><span class="ic"><Database size={16} /></span><span class="main"><span class="title">{r.name}</span><span class="sub">{(r.folder || '').split('/').join(' › ')}</span></span><span class="muted small tnum">{r.count}</span></a>{/each}
      </div>
    </section>
    <p class="muted small">{t('sr.tip')}</p>
  {:else if !total}
    <div class="card empty"><span class="glyph"><SearchIcon size={22} /></span><b>{t('sr.none', { q: q.trim() })}</b></div>
  {:else}
    {#if res.runs.length}
      <section class="section"><header><h2>{t('nav.cases')}</h2><span class="badge">{res.runs.length}</span></header>
        <div class="card list">{#each res.runs as c}<a class="item" href={'#/cases/' + c.id}><span class="ic"><Play size={16} /></span><span class="ref tnum">{c.ref}</span><span class="main"><span class="title">{c.title}</span><span class="sub">{c.process}</span></span><Status status={c.status} outcome={c.outcome} /></a>{/each}</div></section>
    {/if}
    {#if res.processes.length}
      <section class="section"><header><h2>{t('nav.processes')}</h2><span class="badge">{res.processes.length}</span></header>
        <div class="card list">{#each res.processes as p}<a class="item" href={'#' + procHref(p)}><span class="ic"><Workflow size={16} /></span><span class="main"><span class="title">{p.name}</span><span class="sub">{(p.folder || '').split('/').join(' › ')}</span></span>{#if p.status !== 'active'}<span class="badge warn">{t('nav.draft')}</span>{/if}</a>{/each}</div></section>
    {/if}
    {#if res.registers.length}
      <section class="section"><header><h2>{t('nav.registers')}</h2><span class="badge">{res.registers.length}</span></header>
        <div class="card list">{#each res.registers as r}<a class="item" href={'#/registers/' + r.id}><span class="ic"><Database size={16} /></span><span class="main"><span class="title">{r.name}</span><span class="sub">{(r.folder || '').split('/').join(' › ')}</span></span></a>{/each}</div></section>
    {/if}
    {#if res.items.length}
      <section class="section"><header><h2>{t('sr.items')}</h2><span class="badge">{res.items.length}</span></header>
        <div class="card list">{#each res.items as i}<a class="item" href={`#/registers/${i.form_id}?r=${i.id}`}><span class="ic"><FileText size={16} /></span><span class="main"><span class="title">{i.label}</span><span class="sub">{i.register}</span></span></a>{/each}</div></section>
    {/if}
  {/if}
</div>

<style>
  .box { display: flex; align-items: center; gap: 10px; padding: 0 16px; height: 54px; background: var(--surface); border: 1px solid var(--line-strong); border-radius: var(--r); box-shadow: 0 1px 2px rgb(0 0 0 / 0.04); }
  .box:focus-within { border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-soft); }
  .box input { flex: 1; border: 0; outline: 0; background: none; font: 500 17px var(--font); color: var(--ink); min-width: 0; height: 100%; }
  .ic { color: var(--muted); display: inline-flex; flex: none; }
  .ref { font-weight: 650; font-size: 13px; color: var(--ink-2); min-width: 78px; }
</style>
