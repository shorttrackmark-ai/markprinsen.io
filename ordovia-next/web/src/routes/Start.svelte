<script lang="ts">
  import { api, ApiError } from '../lib/api';
  import { go, toast, refreshCounts } from '../lib/state.svelte';
  import { t } from '../lib/i18n.svelte';
  import FormView from '../lib/ui/FormView.svelte';

  let { params }: { params: { id: string } } = $props();
  let p = $state<any>(null), options = $state<Record<string, any[]>>({}), errors = $state<Record<string, string>>({}), failed = $state('');
  api.get(`/processes/${params.id}/start`).then(async d => { p = d; if (d.form) options = await api.get(`/forms/${d.form.id}/options`); }).catch(e => (failed = t('err.' + e.code)));

  async function submit(input: Record<string, unknown> = {}) {
    try {
      const r = await api.post(`/processes/${params.id}/start`, { data: input });
      toast(t('start.ok')); refreshCounts();
      go(r.taskId ? `/task/${r.taskId}` : `/cases/${r.caseId}`);
    } catch (e) { if (e instanceof ApiError && e.status === 422) { errors = e.errors; toast(t('err.check'), 'danger'); } else toast(t('err.' + (e as ApiError).code), 'danger'); }
  }
</script>

<div class="page">
  {#if failed}<div class="notice danger">{failed}</div>
  {:else if !p}<div class="skeleton" style="height:240px"></div>
  {:else}
    <div class="page-head"><div class="titles"><a class="crumb" href="#/">← {t('nav.home')}</a><h1>{p.name}</h1>{#if p.purpose}<p class="muted prose">{p.purpose}</p>{/if}</div>
      <a class="btn ghost sm" href={'#/handbook/' + p.id}>{t('hb.title')}</a></div>
    <div class="card pad narrow">
      {#if p.form}
        <FormView fields={p.form.fields} {options} bind:errors onsubmit={submit}>
          {#snippet actions({ busy })}<button class="btn primary lg" disabled={busy}>{t('start.submit')}</button>{#if p.firstStep}<span class="muted small next">{t('start.next', { s: p.firstStep })}</span>{/if}{/snippet}
        </FormView>
      {:else}
        <button class="btn primary lg" onclick={() => submit()}>{t('start.submit')}</button>
      {/if}
    </div>
  {/if}
</div>

<style>
  .narrow { max-width: 720px; }
  .next { align-self: center; }
</style>
