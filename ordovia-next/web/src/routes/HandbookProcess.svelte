<script lang="ts">
  import { Play, Printer } from 'lucide-svelte';
  import { api } from '../lib/api';
  import { session } from '../lib/state.svelte';
  import { t, fmtDate } from '../lib/i18n.svelte';
  import KindBadge from '../lib/ui/KindBadge.svelte';
  import FlowDiagram from '../lib/ui/FlowDiagram.svelte';
  import { describeCond } from '../lib/describe';

  let { params }: { params: { id: string } } = $props();
  let h = $state<any>(null), failed = $state('');
  api.get(`/handbook/${params.id}`).then(r => (h = r)).catch(e => (failed = t('err.' + e.code)));
  const nameOf = (id: string | null | undefined) => h?.steps.find((s: any) => s.id === id)?.name || '';
  const overdue = $derived(!!h?.review_at && h.review_at < new Date().toISOString().slice(0, 10));
  const label = (k: string) => h?.fields?.find((f: any) => f.key === k)?.label || (k === 'decision' ? t('b.step.approval') : k);
</script>

<div class="page">
  {#if failed}<div class="notice danger">{failed}</div>
  {:else if !h}<div class="skeleton" style="height:320px"></div>
  {:else}
    <div class="page-head">
      <div class="titles"><a class="crumb" href={"#/handbook" + (h.folder ? "?folder=" + encodeURIComponent(h.folder) : "")}>← {h.folder ? h.folder.split('/').join(' › ') : t('br.title')}</a><div class="row small" style="--gap:8px"><KindBadge kind="class" />{#if h.folder}<span class="muted">{h.folder.split('/').join(' › ')}</span>{/if}{#each h.tags || [] as tg}<span class="tg">{tg}</span>{/each}</div><h1>{h.name}</h1>
        <span class="muted small">{t('hb.version', { v: h.version })}{#if h.published}{' · '}{t('hb.published', { d: fmtDate(h.published.published_at), n: h.published.by_name || '' })}{/if}</span></div>
      <div class="row no-print">
        <button class="btn" onclick={() => window.print()}><Printer size={15} />PDF</button>
        <a class="btn primary" href={'#/start/' + h.id}><Play size={15} />{t('hb.start')}</a>
      </div>
    </div>

    <div class="facts card">
      <div><span class="eyebrow">{t('hb.purpose')}</span><p>{h.purpose || '–'}</p></div>
      <div><span class="eyebrow">{t('hb.scope')}</span><p>{h.scope || '–'}</p></div>
      <div><span class="eyebrow">{t('hb.owner')}</span><p>{h.owner || '–'}{#if h.department}{' · ' + h.department}{/if}</p></div>
      <div><span class="eyebrow">{t('hb.review')}</span><p class:late={overdue}>{h.review_at ? fmtDate(h.review_at) : t('as.never')}</p></div>
      <div><span class="eyebrow">{t('hb.input')}</span><p>{h.startFormName || '–'}</p></div>
      {#if h.stats?.cases}<div><span class="eyebrow">{t('nav.cases')}</span><p class="tnum">{t('hb.stats', { c: h.stats.cases, d: h.stats.days ?? '–' })}</p></div>{/if}
    </div>

    <div class="layout">
      <section class="section">
        <header><h2>{t('hb.steps')}</h2></header>
        <ol class="steps">
          {#each h.steps as s, i}
            <li class={s.type}>
              <span class="num">{s.type === 'end' ? '■' : i + 1}</span>
              <div class="body">
                <div class="row" style="--gap:8px"><b>{s.name}</b><span class="badge">{t('b.step.' + s.type)}</span></div>
                {#if s.who}<div class="small"><span class="muted">{t('hb.who')}:</span> {s.who}{#if s.dueDays}{' · '}<span class="muted">{t('hb.within', { n: s.dueDays })}</span>{/if}</div>{/if}
                {#if s.register}<div class="small"><span class="muted">{t('rs.does.' + s.register.mode, { n: s.registerName || '?' })}</span></div>{/if}
                {#if s.formName}<div class="small"><span class="muted">{t('hb.form')}:</span> {s.formName}</div>{/if}
                {#if s.instructions}<div class="instr prose">{s.instructions}</div>{/if}
                {#if s.routes?.length}
                  <ul class="routes small">
                    {#each s.routes as r}<li><span class="muted">{t('hb.then')}</span> {describeCond(r.when, label)} → <b>{nameOf(r.goto)}</b></li>{/each}
                    {#if s.next !== ''}<li><span class="muted">{t('hb.otherwise')}</span> → <b>{s.next ? nameOf(s.next) : nameOf(h.steps[i + 1]?.id)}</b></li>{/if}
                  </ul>
                {/if}
              </div>
            </li>
          {/each}
        </ol>
      </section>
      <aside class="card pad diagram-card"><span class="eyebrow">{t('b.diagram')}</span><FlowDiagram steps={h.steps} fieldLabel={label} /></aside>
    </div>
  {/if}
</div>

<style>
  .tg { font-size: 11.5px; font-weight: 600; color: var(--accent-strong); background: var(--accent-soft); border-radius: 999px; padding: 1px 8px; }
  .facts { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr)); gap: 18px 24px; padding: 20px; }
  .facts p { margin-top: 4px; font-weight: 520; }
  .late { color: var(--danger); }
  .layout { display: grid; grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr); gap: 24px; align-items: start; }
  .steps { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
  .steps > li { display: flex; gap: 14px; padding: 14px 16px; background: var(--surface); border: 1px solid var(--line); border-radius: var(--r); }
  .num { flex: none; width: 28px; height: 28px; border-radius: 50%; display: grid; place-items: center; background: var(--surface-2); color: var(--ink-2); border: 1px solid var(--line); border-radius: 3px; font-weight: 700; font-size: 12.5px; }
  .end .num { background: var(--surface-2); color: var(--muted); font-size: 10px; }
  .register .num, .automation .num { background: var(--surface-2); color: var(--muted); }
  .body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
  .instr { margin-top: 6px; padding: 10px 12px; background: var(--surface-2); border-radius: 4px; font-size: 13.5px; }
  .routes { margin: 4px 0 0; padding-left: 16px; display: flex; flex-direction: column; gap: 2px; }
  .diagram-card { position: sticky; top: 20px; display: flex; flex-direction: column; gap: 10px; }
  @media (max-width: 960px) { .layout { grid-template-columns: 1fr; } .diagram-card { position: static; } }
  @media print { :global(.side), :global(.topbar), .no-print { display: none !important; } :global(.shell) { display: block !important; } }
</style>
