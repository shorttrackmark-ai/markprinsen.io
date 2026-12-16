<script lang="ts">
  import { ArrowRight, Clock, Inbox, Plus } from 'lucide-svelte';
  import { api } from '../lib/api';
  import { session } from '../lib/state.svelte';
  import { t, fmtDate, lang } from '../lib/i18n.svelte';
  import Status from '../lib/ui/Status.svelte';

  type Home = { tasks: any[]; startable: any[]; mine: any[] };
  let data = $state<Home | null>(null);
  api.get<Home>('/home').then(d => { data = d; session.openTasks = d.tasks.length; });
  const hour = new Date().getHours();
  const hi = hour < 12 ? t('home.hi') : hour < 18 ? t('home.hiAfternoon') : t('home.hiEvening');
</script>

<div class="page">
  <div class="page-head"><div class="titles"><span class="crumb">{new Date().toLocaleDateString(lang() === 'nl' ? 'nl-NL' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</span><h1>{hi}, {session.user?.name.split(' ')[0]}</h1></div></div>

  <section class="section">
    <header><h2>{t('home.tasks')}</h2>{#if data}<span class="badge accent tnum">{data.tasks.length}</span>{/if}</header>
    {#if !data}
      <div class="card"><div class="skeleton" style="height:64px;margin:12px"></div></div>
    {:else if data.tasks.length}
      <div class="card list">
        {#each data.tasks as task}
          <a class="item" href={'#/task/' + task.id}>
            <span class="kind" class:approval={task.type === 'approval'}>{task.type === 'approval' ? '✓' : '•'}</span>
            <span class="main"><span class="title">{task.name}</span><span class="sub">{task.title}</span></span>
            {#if task.due_at}<span class="badge" class:danger={task.overdue}><Clock size={12} />{task.overdue ? t('home.overdue') : t('home.due', { d: fmtDate(task.due_at) })}</span>{/if}
            <ArrowRight size={16} class="faint" />
          </a>
        {/each}
      </div>
    {:else}
      <div class="card empty"><span class="glyph"><Inbox size={22} /></span><b>{t('home.noTasks')}</b></div>
    {/if}
  </section>

  <section class="section">
    <header><h2>{t('home.start')}</h2></header>
    <div class="starts">
      {#each data?.startable || [] as p}
        <a class="card start" href={'#/start/' + p.id}><span class="plus"><Plus size={16} /></span><b>{p.name}</b><span class="muted small">{p.description}</span></a>
      {/each}
    </div>
  </section>

  {#if data?.mine.length}
    <section class="section">
      <header><h2>{t('home.mine')}</h2><a class="small" href="#/cases">{t('case.mine')} →</a></header>
      <div class="card list">
        {#each data.mine as c}
          <a class="item" href={'#/cases/' + c.id}><span class="main"><span class="title">{c.process}</span><span class="sub">{fmtDate(c.created_at, true)}</span></span><Status status={c.status} outcome={c.outcome} /></a>
        {/each}
      </div>
    </section>
  {/if}
</div>

<style>
  .kind { width: 30px; height: 30px; border-radius: 9px; display: grid; place-items: center; background: var(--accent-soft); color: var(--accent-strong); font-weight: 700; flex: none; }
  .kind.approval { background: var(--info-soft); color: var(--info); }
  .starts { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 250px), 1fr)); gap: 12px; }
  .start { display: flex; flex-direction: column; gap: 6px; padding: 16px 18px; color: inherit; text-decoration: none !important; transition: border-color .12s, transform .12s; }
  .start:hover { border-color: var(--accent); transform: translateY(-1px); }
  .start b { font-weight: 620; }
  .plus { width: 28px; height: 28px; border-radius: 8px; background: var(--surface-2); display: grid; place-items: center; color: var(--accent); margin-bottom: 4px; }
</style>
