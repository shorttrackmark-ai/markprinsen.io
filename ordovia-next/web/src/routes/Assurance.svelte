<script lang="ts">
  import { ShieldCheck, ShieldAlert, Download, RefreshCw, CalendarClock, Clock, UserX } from 'lucide-svelte';
  import { api } from '../lib/api';
  import { t, fmtDate } from '../lib/i18n.svelte';

  let chain = $state<any>(null), info = $state<any>(null), events = $state<any[]>([]), kind = $state(''), more = $state(true);
  const verify = () => { chain = null; api.get('/admin/audit/verify').then(r => (chain = r)); };
  const loadEvents = async (reset = false) => {
    const before = reset || !events.length ? '' : `&before=${events.at(-1).id}`;
    const r = await api.get(`/admin/audit?${kind ? 'kind=' + kind : ''}${before}`);
    events = reset ? r : [...events, ...r]; more = r.length === 200;
  };
  verify(); api.get('/admin/assurance').then(r => (info = r));
  $effect(() => { kind; loadEvents(true); });
  const kinds = ['', 'case', 'task', 'process', 'form', 'record', 'person', 'auth', 'settings'];
  const summary = (e: any) => { const d = e.data || {}; return d.name || d.process || d.register || d.outcome || (d.changes ? Object.keys(d.changes).join(', ') : '') || ''; };
</script>

<div class="page">
  <div class="page-head"><div class="titles"><h1>{t('as.title')}</h1><p class="muted">{t('as.lead')}</p></div>
    <a class="btn" href="/api/admin/audit/export"><Download size={15} />{t('as.export')}</a></div>

  <div class="card pad chain" class:bad={chain && !chain.ok}>
    {#if !chain}<div class="skeleton" style="height:44px"></div>
    {:else}
      <span class="seal">{#if chain.ok}<ShieldCheck size={26} />{:else}<ShieldAlert size={26} />{/if}</span>
      <div class="main"><h2>{t('as.chain')}</h2><p>{chain.ok ? t('as.intact', { n: chain.total }) : t('as.broken', { id: chain.brokenAt })}</p>
        <p class="small muted">{t('as.fingerprint')}: <code>{chain.last.slice(0, 16)}…</code> · {fmtDate(chain.at, true)}</p></div>
      <button class="btn ghost" onclick={verify}><RefreshCw size={15} />{t('as.verify')}</button>
    {/if}
  </div>

  {#if info}
    <div class="grid-3">
      <div class="card pad stack"><div class="row" style="--gap:8px"><CalendarClock size={17} /><h3>{t('as.reviews')}</h3><span class="badge" class:warn={info.reviews.processes.length + info.reviews.forms.length}>{info.reviews.processes.length + info.reviews.forms.length}</span></div>
        {#each [...info.reviews.processes.map((x: any) => ({ ...x, href: '#/build/processes/' + x.id })), ...info.reviews.forms.map((x: any) => ({ ...x, href: '#/build/forms/' + x.id }))] as r}
          <a class="line" href={r.href}><span>{r.name}</span><span class="small" class:late={!r.review_at || r.review_at < info.today}>{r.review_at ? fmtDate(r.review_at) : t('as.never')}</span></a>
        {:else}<p class="muted small">{t('as.noReviews')}</p>{/each}</div>
      <div class="card pad stack"><div class="row" style="--gap:8px"><Clock size={17} /><h3>{t('as.overdue')}</h3><span class="badge" class:danger={info.overdue.length}>{info.overdue.length}</span></div>
        {#each info.overdue as o}<a class="line" href={'#/task/' + o.id}><span>{o.name}</span><span class="small late">{fmtDate(o.due_at)}</span></a>{:else}<p class="muted small">{t('as.noOverdue')}</p>{/each}</div>
      <div class="card pad stack"><div class="row" style="--gap:8px"><UserX size={17} /><h3>{t('as.noOwner')}</h3><span class="badge" class:warn={info.noOwner.length}>{info.noOwner.length}</span></div>
        {#each info.noOwner as o}<a class="line" href={`#/build/${o.def === 'process' ? 'processes' : 'forms'}/${o.id}`}><span>{o.name}</span></a>{:else}<p class="muted small">—</p>{/each}</div>
    </div>
  {/if}

  <section class="section">
    <header><h2>{t('as.events')}</h2><span class="spacer"></span>
      <select class="input slim" bind:value={kind} aria-label={t('as.what')}>{#each kinds as k}<option value={k}>{k || '•••'}</option>{/each}</select></header>
    <div class="card table-wrap"><table class="table">
      <thead><tr><th>#</th><th>{t('as.when')}</th><th>{t('as.who')}</th><th>{t('as.what')}</th><th>{t('as.subject')}</th></tr></thead>
      <tbody>{#each events as e (e.id)}
        <tr><td class="tnum muted">{e.id}</td><td class="tnum nowrap">{fmtDate(e.at, true)}</td><td>{e.actor_name || t('as.system')}</td><td><code>{e.kind}</code><div class="small muted">{summary(e)}</div></td><td class="small muted">{e.subject}</td></tr>
      {/each}</tbody>
    </table></div>
    {#if more && events.length}<button class="btn" onclick={() => loadEvents()}>{t('as.more')}</button>{/if}
  </section>
</div>

<style>
  .chain { display: flex; align-items: center; gap: 18px; border-left: 4px solid var(--ok); }
  .chain.bad { border-left-color: var(--danger); }
  .seal { width: 52px; height: 52px; border-radius: 4px; display: grid; place-items: center; background: var(--surface-2); border: 1px solid var(--line); color: var(--ok); flex: none; }
  .bad .seal { background: var(--danger-soft); color: var(--danger); }
  .chain .main { flex: 1; display: flex; flex-direction: column; gap: 4px; }
  .grid-3 { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr)); gap: 16px; }
  .line { display: flex; justify-content: space-between; gap: 10px; color: var(--ink); padding: 4px 0; border-bottom: 1px dashed var(--line); }
  .late { color: var(--danger); font-weight: 600; }
  .slim { width: auto; min-height: 32px; padding: 4px 10px; }
  .nowrap { white-space: nowrap; }
  @media (max-width: 560px) { .chain { flex-wrap: wrap; } }
</style>
