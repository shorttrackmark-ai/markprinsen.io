<script lang="ts">
  import { Plus, Workflow, FileText, Database } from 'lucide-svelte';
  import { api, ApiError } from '../lib/api';
  import { route, go, toast } from '../lib/state.svelte';
  import { t, fmtDate } from '../lib/i18n.svelte';
  import { sorted, toggle, mark, type Sort } from '../lib/sort';
  import Status from '../lib/ui/Status.svelte';
  import Dialog from '../lib/ui/Dialog.svelte';
  import Panes from '../lib/ui/Panes.svelte';

  const isForms = route.path.startsWith('/build/forms');
  const base = isForms ? 'forms' : 'processes';
  let list = $state<any[] | null>(null), open = $state(false), name = $state(''), kind = $state<'step' | 'register'>('step'), err = $state('');
  let q = $state(''), sel = $state(''), sort = $state<Sort>({ key: 'name', dir: 1 });
  api.get(`/admin/${base}`).then(r => (list = r));
  const today = new Date().toISOString().slice(0, 10);
  // the left pane: for processes the departments, for forms the kind (step form / register)
  const keyOf = (d: any) => (isForms ? (d.kind === 'register' ? 'register' : 'step') : d.department || '\u0000');
  const groups = $derived.by(() => {
    const m = new Map<string, number>(); for (const d of list || []) m.set(keyOf(d), (m.get(keyOf(d)) || 0) + 1);
    return [...m.entries()].sort((a, b) => (a[0] === '\u0000' ? 1 : b[0] === '\u0000' ? -1 : a[0].localeCompare(b[0], 'nl')))
      .map(([key, count]) => ({ key, count, label: key === '\u0000' ? t('f.noDept') : key === 'register' ? t('f.registers') : key === 'step' ? t('f.stepForms') : key }));
  });
  const rows = $derived(sorted((list || []).filter(d => (!sel || keyOf(d) === sel) && (!q || (d.name + ' ' + (d.owner_name || '')).toLowerCase().includes(q.toLowerCase()))), sort));
  const th = (k: string) => (sort = toggle(sort, k));

  async function create(e: SubmitEvent) {
    e.preventDefault();
    try { const r = await api.post(`/admin/${base}`, { name, kind }); go(`/build/${base}/${r.id}`); }
    catch (x) { err = x instanceof ApiError ? t('err.required') : t('err.server'); toast(err, 'danger'); }
  }
</script>

<div class="page wide">
  <div class="page-head"><div class="titles"><h1>{isForms ? t('b.forms') : t('b.processes')}</h1></div>
    <button class="btn primary" onclick={() => { name = ''; open = true; }}><Plus size={16} />{isForms ? t('b.newForm') : t('b.newProcess')}</button></div>
  <Panes title={isForms ? t('b.kind') : t('b.department')} {groups} bind:selected={sel} bind:q allLabel={isForms ? t('f.allForms') : t('f.allDepts')}>
    <div class="card table-wrap">
      <table class="table">
        <thead><tr><th><button class="sorth" onclick={() => th('name')}>{t('b.name')}{mark(sort, 'name')}</button></th>
          <th class="hide-s"><button class="sorth" onclick={() => th('owner_name')}>{t('b.owner')}{mark(sort, 'owner_name')}</button></th>
          <th class="hide-s"><button class="sorth" onclick={() => th('review_at')}>{t('b.review')}{mark(sort, 'review_at')}</button></th>
          <th class="hide-s"><button class="sorth" onclick={() => th('version')}>{t('b.versions')}{mark(sort, 'version')}</button></th>
          <th><button class="sorth" onclick={() => th('status')}>{t('f.status')}{mark(sort, 'status')}</button></th></tr></thead>
        <tbody>
          {#if !list}<tr><td colspan="5"><div class="skeleton" style="height:20px"></div></td></tr>{/if}
          {#each rows as d}
            <tr class="click" onclick={() => go(`/build/${base}/${d.id}`)}>
              <td><div class="row" style="--gap:10px">
                <span class="ic">{#if !isForms}<Workflow size={16} />{:else if d.kind === 'register'}<Database size={16} />{:else}<FileText size={16} />{/if}</span>
                <a href={`#/build/${base}/${d.id}`}><b>{d.name}</b></a>{#if d.dirty && d.version}<span class="badge warn">{t('b.changed')}</span>{/if}</div></td>
              <td class="hide-s">{d.owner_name || '–'}</td>
              <td class="hide-s tnum" class:late={d.review_at && d.review_at < today}>{d.review_at ? fmtDate(d.review_at) : '–'}</td>
              <td class="hide-s tnum muted">v{d.version}</td>
              <td><Status kind="def" status={d.status} /></td>
            </tr>
          {/each}
          {#if list && !rows.length}<tr><td colspan="5" class="muted" style="text-align:center;padding:24px">{t('f.empty')}</td></tr>{/if}
        </tbody>
      </table>
    </div>
  </Panes>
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
  @media (max-width: 700px) { :global(.hide-s) { display: none; } }
</style>
