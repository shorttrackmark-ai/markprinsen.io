<script lang="ts">
  import { Clock } from 'lucide-svelte';
  import { api } from '../lib/api';
  import { t, fmtDate } from '../lib/i18n.svelte';
  import KindBadge from '../lib/ui/KindBadge.svelte';
  import Status from '../lib/ui/Status.svelte';
  import FlowDiagram from '../lib/ui/FlowDiagram.svelte';
  import Timeline from '../lib/ui/Timeline.svelte';
  import DataList from '../lib/ui/DataList.svelte';

  let { params }: { params: { id: string } } = $props();
  let d = $state<any>(null), failed = $state('');
  api.get(`/cases/${params.id}`).then(r => (d = r)).catch(e => (failed = t('err.' + e.code)));
  const done = $derived(new Set<string>((d?.tasks || []).filter((x: any) => x.status === 'done').map((x: any) => x.step_id)));
  const label = (k: string) => d?.fields.find((f: any) => f.key === k)?.label || k;
</script>

<div class="page">
  {#if failed}<div class="notice danger">{failed}</div>
  {:else if !d}<div class="skeleton" style="height:300px"></div>
  {:else}
    <div class="page-head"><div class="titles"><a class="crumb" href="#/cases">← {t('nav.cases')}</a><div class="row small" style="--gap:8px"><KindBadge kind="instance" /><span class="muted">{t('f.explainCases')}</span></div><h1>{d.case.title}</h1>
      <span class="small"><KindBadge kind="class" hint={false} /> <a href={'#/handbook/' + d.case.process_id}>{d.case.process}</a> <span class="muted tnum">v{d.case.version}</span></span>
      <span class="muted">{t('case.started', { n: d.case.starter_name })} · {fmtDate(d.case.created_at, true)} · <b class="tnum">{d.case.ref}</b></span></div>
      <Status status={d.case.status} outcome={d.case.outcome} /></div>

    <div class="layout">
      <div class="stack" style="--gap:16px">
        {#if d.tasks.some((x: any) => x.status === 'open')}
          <div class="card list">
            {#each d.tasks.filter((x: any) => x.status === 'open') as task}
              <a class="item" href={'#/task/' + task.id}><span class="main"><span class="title">{task.name}</span><span class="sub">{task.assignee}</span></span>
                {#if task.due_at}<span class="badge" class:danger={task.overdue}><Clock size={12} />{fmtDate(task.due_at)}</span>{/if}</a>
            {/each}
          </div>
        {/if}
        <div class="card pad stack"><h3>{t('case.data')}</h3><DataList fields={d.fields} data={d.case.data} /></div>
        <div class="card pad stack"><h3>{t('case.flow')}</h3><FlowDiagram steps={d.process.steps} {done} current={d.case.current} fieldLabel={label} /></div>
      </div>
      <aside class="card pad stack"><h3>{t('case.timeline')}</h3><Timeline events={d.history} /></aside>
    </div>
  {/if}
</div>

<style>
  .layout { display: grid; grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr); gap: 20px; align-items: start; }
  @media (max-width: 900px) { .layout { grid-template-columns: 1fr; } }
</style>
