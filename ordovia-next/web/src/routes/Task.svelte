<script lang="ts">
  import { Check, X, BookOpen, Clock } from 'lucide-svelte';
  import { api, ApiError } from '../lib/api';
  import { go, toast, refreshCounts } from '../lib/state.svelte';
  import { t, fmtDate } from '../lib/i18n.svelte';
  import FormView from '../lib/ui/FormView.svelte';
  import Timeline from '../lib/ui/Timeline.svelte';
  import DataList from '../lib/ui/DataList.svelte';

  let { params }: { params: { id: string } } = $props();
  let d = $state<any>(null), options = $state<Record<string, any[]>>({}), errors = $state<Record<string, string>>({}), failed = $state('');
  let comment = $state(''), busy = $state(false);
  api.get(`/tasks/${params.id}`).then(async r => { d = r; if (r.form && r.canComplete) options = await api.get(`/forms/${r.form.id}/options`); }).catch(e => (failed = t('err.' + e.code)));

  async function complete(body: Record<string, unknown>) {
    busy = true;
    try {
      const r = await api.post(`/tasks/${params.id}/complete`, body);
      toast(t('task.doneToast')); refreshCounts();
      go(r.taskId ? `/task/${r.taskId}` : `/cases/${r.caseId}`);
    } catch (e) {
      if (e instanceof ApiError && e.status === 422) { errors = e.errors; toast(t('err.check'), 'danger'); } else toast(t('err.' + (e as ApiError).code), 'danger');
    } finally { busy = false; }
  }
</script>

<div class="page">
  {#if failed}<div class="notice danger">{failed}</div>
  {:else if !d}<div class="skeleton" style="height:280px"></div>
  {:else}
    <div class="page-head">
      <div class="titles"><a class="crumb" href={'#/cases/' + d.case.id}>← {d.case.title}</a><h1>{d.task.name}</h1>
        <div class="row small muted"><span>{t('task.for')}: {d.task.assignee}</span>{#if d.task.due_at}<span class="badge" class:danger={d.task.status === 'open' && d.task.due_at < new Date().toISOString()}><Clock size={12} />{t('home.due', { d: fmtDate(d.task.due_at) })}</span>{/if}</div>
      </div>
    </div>

    <div class="layout">
      <div class="stack" style="--gap:16px">
        {#if d.step?.instructions}
          <div class="card pad instr"><div class="eyebrow"><BookOpen size={13} /> {t('task.instructions')}</div><p class="prose">{d.step.instructions}</p></div>
        {/if}
        <div class="card pad">
          {#if d.task.status !== 'open'}
            <div class="notice ok">{t('task.done', { n: d.task.done_by_name || '', d: fmtDate(d.task.done_at, true) })}</div>
            {#if d.task.data?.decision}<p style="margin-top:12px"><b>{t('decision.' + d.task.data.decision)}</b>{#if d.task.data.comment} – {d.task.data.comment}{/if}</p>{/if}
          {:else if !d.canComplete}
            <div class="notice">{t('task.notYours', { w: d.task.assignee })}</div>
          {:else if d.task.type === 'approval'}
            <div class="stack">
              <label class="field" class:invalid={errors.comment}><span class="label">{t('task.comment')}</span>
                <textarea class="input" bind:value={comment} placeholder={t('task.commentReject')}></textarea>{#if errors.comment}<span class="error">{t('task.commentReject')}</span>{/if}</label>
              <div class="row">
                <button class="btn primary lg" disabled={busy} onclick={() => complete({ decision: 'approve', comment })}><Check size={17} />{t('task.approve')}</button>
                <button class="btn lg danger" disabled={busy} onclick={() => complete({ decision: 'reject', comment })}><X size={17} />{t('task.reject')}</button>
              </div>
            </div>
          {:else if d.form}
            <FormView fields={d.form.fields} {options} context={d.case.data} bind:errors onsubmit={(input) => complete({ data: input })}>
              {#snippet actions({ busy: b })}<button class="btn primary lg" disabled={b || busy}>{t('task.complete')}</button>{/snippet}
            </FormView>
          {:else}
            <p class="muted" style="margin-bottom:14px">{t('task.noForm')}</p>
            <button class="btn primary lg" disabled={busy} onclick={() => complete({})}><Check size={17} />{t('task.complete')}</button>
          {/if}
        </div>
      </div>
      <aside class="stack" style="--gap:16px">
        <div class="card pad stack"><h3>{t('case.data')}</h3><DataList fields={d.fields} data={d.case.data} /></div>
        <div class="card pad stack"><h3>{t('case.timeline')}</h3><Timeline events={d.history} /></div>
      </aside>
    </div>
  {/if}
</div>

<style>
  .layout { display: grid; grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr); gap: 20px; align-items: start; }
  .instr { border-left: 3px solid var(--accent); display: flex; flex-direction: column; gap: 8px; }
  .instr .eyebrow { display: flex; align-items: center; gap: 6px; }
  @media (max-width: 900px) { .layout { grid-template-columns: 1fr; } }
</style>
