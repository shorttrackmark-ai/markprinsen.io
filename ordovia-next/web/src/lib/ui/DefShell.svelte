<script lang="ts">
  // Shared frame for the form and process builders: name, status, save, publish (with a change note for the audit trail),
  // the list of problems that block publishing, metadata (owner, department, review date) and the version history.
  import type { Snippet } from 'svelte';
  import { Save, Rocket, Archive, CircleAlert, CircleCheck } from 'lucide-svelte';
  import { t, fmtDate } from '../i18n.svelte';
  import Status from './Status.svelte';
  import Dialog from './Dialog.svelte';

  let { def = $bindable(), kind, people, departments, problems, saving, dirty, onsave, onpublish, onarchive, children, side }: {
    def: any; kind: 'form' | 'process'; people: { id: number; name: string }[]; departments: { name: string }[];
    problems: string[]; saving: boolean; dirty: boolean;
    onsave: () => Promise<void>; onpublish: (note: string) => Promise<void>; onarchive: () => Promise<void>; children: Snippet; side?: Snippet;
  } = $props();
  let publishOpen = $state(false), note = $state('');
</script>

<div class="page wide">
  <div class="page-head">
    <div class="titles"><a class="crumb" href={kind === 'form' ? '#/build/forms' : '#/build/processes'}>← {kind === 'form' ? t('b.forms') : t('b.processes')}</a>
      <input class="title-input" bind:value={def.name} aria-label={t('b.name')} />
      <div class="row small" style="--gap:8px"><Status kind="def" status={def.status} /><span class="muted tnum">v{def.version}</span>{#if dirty || (def.dirty && def.version)}<span class="badge warn">{t('b.changed')}</span>{/if}</div>
    </div>
    <div class="row">
      {#if def.status === 'active'}<button class="btn ghost sm" onclick={onarchive}><Archive size={15} />{t('b.archive')}</button>{/if}
      <button class="btn" onclick={onsave} disabled={saving}><Save size={15} />{t('b.save')}</button>
      <button class="btn primary" onclick={() => { note = ''; publishOpen = true; }} disabled={saving || problems.length > 0}><Rocket size={15} />{t('b.publish')}</button>
    </div>
  </div>

  <div class="layout">
    <div class="main-col">{@render children()}</div>
    <aside class="side-col">
      <div class="card pad stack" style="--gap:10px">
        {#if problems.length}
          <div class="eyebrow warnish"><CircleAlert size={14} /> {t('b.problems')}</div>
          <ul class="problems">{#each problems as p}<li>{p}</li>{/each}</ul>
        {:else}
          <div class="ready"><CircleCheck size={16} /> {t('b.ready')}</div>
        {/if}
      </div>
      {#if side}{@render side()}{/if}
      <div class="card pad stack">
        <label class="field"><span class="label">{t('b.description')}</span><textarea class="input" rows="2" bind:value={def.description}></textarea></label>
        <label class="field"><span class="label">{t('b.owner')}</span><select class="input" bind:value={def.owner}><option value={null}>—</option>{#each people as p}<option value={p.id}>{p.name}</option>{/each}</select></label>
        <label class="field"><span class="label">{t('b.department')}</span><select class="input" bind:value={def.department}><option value={null}>—</option>{#each departments as d}<option value={d.name}>{d.name}</option>{/each}</select></label>
        <label class="field"><span class="label">{t('b.review')}</span><input class="input" type="date" bind:value={def.review_at} /></label>
      </div>
      {#if def.versions?.length}
        <div class="card pad stack" style="--gap:8px"><h3>{t('b.versions')}</h3>
          <ol class="versions">{#each def.versions as v}<li><b class="tnum">v{v.version}</b> <span class="muted small">{fmtDate(v.published_at, true)} · {v.by_name || ''}</span>{#if v.note}<div class="small">{v.note}</div>{/if}</li>{/each}</ol></div>
      {/if}
    </aside>
  </div>
</div>

<Dialog bind:open={publishOpen} title={t('b.publish')}>
  <form class="stack" onsubmit={async (e) => { e.preventDefault(); await onpublish(note); publishOpen = false; }}>
    <label class="field"><span class="label">{t('b.note')}</span><textarea class="input" bind:value={note} rows="3"></textarea></label>
    <div class="row"><button class="btn primary"><Rocket size={15} />{t('b.publish')}</button><button type="button" class="btn ghost" onclick={() => (publishOpen = false)}>{t('cancel')}</button></div>
  </form>
</Dialog>

<style>
  .title-input { font: 680 1.55rem/1.2 var(--font); letter-spacing: -0.015em; color: var(--ink); background: none; border: 1px solid transparent; border-radius: 8px; padding: 2px 6px; margin-left: -7px; width: min(640px, 100%); }
  .title-input:hover { border-color: var(--line); } .title-input:focus { outline: none; border-color: var(--accent); background: var(--surface); }
  .layout { display: grid; grid-template-columns: minmax(0, 1fr) 320px; gap: 20px; align-items: start; }
  .main-col { min-width: 0; display: flex; flex-direction: column; gap: 16px; }
  .side-col { display: flex; flex-direction: column; gap: 16px; position: sticky; top: 20px; }
  .problems { margin: 0; padding-left: 18px; color: var(--warn); font-size: 13px; display: flex; flex-direction: column; gap: 4px; }
  .warnish { color: var(--warn); display: flex; align-items: center; gap: 6px; }
  .ready { color: var(--ok); font-weight: 600; display: flex; align-items: center; gap: 8px; }
  .versions { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
  @media (max-width: 1080px) { .layout { grid-template-columns: 1fr; } .side-col { position: static; } }
</style>
