<script lang="ts">
  import { Plus, Workflow, FileText, Database } from 'lucide-svelte';
  import { api, ApiError } from '../lib/api';
  import { route, go, toast } from '../lib/state.svelte';
  import { t, fmtDate } from '../lib/i18n.svelte';
  import Status from '../lib/ui/Status.svelte';
  import Dialog from '../lib/ui/Dialog.svelte';

  const isForms = route.path.startsWith('/build/forms');
  const base = isForms ? 'forms' : 'processes';
  let list = $state<any[] | null>(null), open = $state(false), name = $state(''), kind = $state<'step' | 'register'>('step'), err = $state('');
  api.get(`/admin/${base}`).then(r => (list = r));
  const today = new Date().toISOString().slice(0, 10);

  async function create(e: SubmitEvent) {
    e.preventDefault();
    try { const r = await api.post(`/admin/${base}`, { name, kind }); go(`/build/${base}/${r.id}`); }
    catch (x) { err = x instanceof ApiError ? t('err.required') : t('err.server'); toast(err, 'danger'); }
  }
</script>

<div class="page">
  <div class="page-head"><div class="titles"><h1>{isForms ? t('b.forms') : t('b.processes')}</h1></div>
    <button class="btn primary" onclick={() => { name = ''; open = true; }}><Plus size={16} />{isForms ? t('b.newForm') : t('b.newProcess')}</button></div>
  <div class="card table-wrap">
    <table class="table">
      <thead><tr><th>{t('b.name')}</th><th>{t('b.owner')}</th><th>{t('b.review')}</th><th>{t('b.versions')}</th><th></th></tr></thead>
      <tbody>
        {#if !list}<tr><td colspan="5"><div class="skeleton" style="height:20px"></div></td></tr>{/if}
        {#each list || [] as d}
          <tr class="click" onclick={() => go(`/build/${base}/${d.id}`)}>
            <td><div class="row" style="--gap:10px">
              <span class="ic">{#if !isForms}<Workflow size={16} />{:else if d.kind === 'register'}<Database size={16} />{:else}<FileText size={16} />{/if}</span>
              <a href={`#/build/${base}/${d.id}`}><b>{d.name}</b></a>{#if d.dirty && d.version}<span class="badge warn">{t('b.changed')}</span>{/if}</div></td>
            <td>{d.owner_name || '–'}</td>
            <td class="tnum" class:late={d.review_at && d.review_at < today}>{d.review_at ? fmtDate(d.review_at) : '–'}</td>
            <td class="tnum muted">v{d.version}</td>
            <td><Status kind="def" status={d.status} /></td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
</div>

<Dialog bind:open title={isForms ? t('b.newForm') : t('b.newProcess')}>
  <form class="stack" onsubmit={create}>
    <label class="field"><span class="label">{t('b.name')}</span><input class="input" bind:value={name} required /></label>
    {#if isForms}
      <div class="field"><span class="label">{t('b.kind')}</span>
        <div class="choices"><label class="choice"><input type="radio" bind:group={kind} value="step" />{t('b.kind.step')}</label><label class="choice"><input type="radio" bind:group={kind} value="register" />{t('b.kind.register')}</label></div></div>
    {/if}
    <div class="row"><button class="btn primary">{t('b.new')}</button></div>
  </form>
</Dialog>

<style>
  .ic { color: var(--muted); display: inline-flex; }
  .late { color: var(--danger); font-weight: 600; }
</style>
