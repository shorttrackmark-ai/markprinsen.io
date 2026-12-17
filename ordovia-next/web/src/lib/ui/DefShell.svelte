<script lang="ts">
  // Shared frame for the form and process builders: name, status, save, publish (with a change note for the audit trail),
  // the list of problems that block publishing, metadata (owner, department, review date) and the version history.
  import type { Snippet } from 'svelte';
  import { Save, Rocket, Archive, CircleAlert, CircleCheck } from 'lucide-svelte';
  import { t, fmtDate } from '../i18n.svelte';
  import Status from './Status.svelte';
  import Dialog from './Dialog.svelte';
  import KindBadge from './KindBadge.svelte';
  import { api } from '../api';
  import { ordered, rootName, pad, type UnitRow } from '../units';

  let { def = $bindable(), kind, people, departments, folders = [], roles = [], problems, saving, dirty, onsave, onpublish, onarchive, children, side }: {
    def: any; kind: 'form' | 'process'; people: { id: number; name: string }[]; departments: { name: string }[]; folders?: string[]; roles?: string[];
    problems: string[]; saving: boolean; dirty: boolean;
    onsave: () => Promise<void>; onpublish: (note: string) => Promise<void>; onarchive: () => Promise<void>; children: Snippet; side?: Snippet;
  } = $props();
  let unitList = $state<UnitRow[]>([]);
  api.get<UnitRow[]>('/units').then(u => (unitList = u));
  const unitOptions = $derived(ordered(unitList.filter(u => u.kind === 'department')));
  const pickUnit = () => { def.department = rootName(unitList, def.unit); };
  const ACTIONS = ['read', 'add', 'edit'] as const;
  const hasRole = (a: string, r: string) => (def.access?.[a] || []).includes(r);
  const toggleRole = (a: string, r: string, on: boolean) => { def.access = { read: [], add: [], edit: [], ...(def.access || {}) }; def.access[a] = on ? [...def.access[a], r] : def.access[a].filter((x: string) => x !== r); };
  let publishOpen = $state(false), note = $state(''), tagIn = $state('');
  const addTag = () => { const v = tagIn.trim(); if (v && !(def.tags ||= []).some((x: string) => x.toLowerCase() === v.toLowerCase())) def.tags = [...def.tags, v]; tagIn = ''; };
  const explain = $derived(kind === 'process' ? t('f.explainProcess') : def.kind === 'register' ? t('f.explainForm') : t('f.explainStep'));
</script>

<div class="page wide">
  <div class="page-head">
    <div class="titles"><a class="crumb" href="#/handbook">← {t('br.title')}</a>
      <input class="title-input" bind:value={def.name} aria-label={t('b.name')} />
      <div class="row small" style="--gap:8px"><KindBadge kind="class" /><Status kind="def" status={def.status} /><span class="muted tnum">v{def.version}</span>{#if dirty || (def.dirty && def.version)}<span class="badge warn">{t('b.changed')}</span>{/if}</div>
      <p class="muted small explain">{explain}{#if def.instances != null}{' '}
        <a href={kind === 'process' ? '#/handbook/' + def.id + '/cases' : def.kind === 'register' ? '#/registers/' + def.id : '#/handbook'}>{kind === 'process' ? t('tab.cases') : t('f.instances')}: <b>{def.instances}</b></a>{/if}</p>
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
        <label class="field"><span class="label">{t('unit.pick')}</span><select class="input" bind:value={def.unit} onchange={pickUnit}><option value={null}>{t('unit.nopick')}</option>{#each unitOptions as u}<option value={u.id}>{pad(u.depth)}{u.name}</option>{/each}</select><span class="help">{t('unit.pickHelp')}</span></label>
        <div class="field"><span class="label">{t('f.tags')}</span>
          <div class="chips">{#each def.tags || [] as tg}<span class="chip on">{tg}<button type="button" aria-label="×" onclick={() => (def.tags = def.tags.filter((x: string) => x !== tg))}>×</button></span>{/each}</div>
          <input class="input" bind:value={tagIn} placeholder={t('f.addTag')} onkeydown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addTag(); } }} onblur={addTag} /><span class="help">{t('f.tagsHelp')}</span></div>
        <label class="field"><span class="label">{t('b.owner')}</span><select class="input" bind:value={def.owner}><option value={null}>—</option>{#each people as p}<option value={p.id}>{p.name}</option>{/each}</select></label>
        <label class="field"><span class="label">{t('b.review')}</span><input class="input" type="date" bind:value={def.review_at} /></label>
      </div>
      {#if kind === 'form' && def.kind === 'register' && roles.length}
        <div class="card pad stack" style="--gap:8px"><span class="eyebrow">{t('acc.title')}</span><p class="small muted" style="margin:0">{t('acc.help')}</p>
          {#each ACTIONS as a}<div class="field"><span class="label">{t('acc.' + a)}</span><div class="choices">{#each roles as r}<label class="choice"><input type="checkbox" checked={hasRole(a, r)} onchange={(e) => toggleRole(a, r, e.currentTarget.checked)} />{r}</label>{/each}</div>{#if !(def.access?.[a] || []).length}<span class="help">{t('acc.everyone')}</span>{/if}</div>{/each}</div>
      {/if}
      {#if def.versions?.length}
        <div class="card pad stack" style="--gap:8px"><h3>{t('b.versions')}</h3>
          <ol class="versions">{#each def.versions as v}<li><b class="tnum">v{v.version}</b> <span class="muted small">{fmtDate(v.published_at, true)} · {v.by_name || ''}</span>{#if v.note}<div class="small">{v.note}</div>{/if}</li>{/each}</ol></div>
      {/if}
    </aside>
  </div>
</div>
<datalist id="folders">{#each folders as f}<option value={f}></option>{/each}</datalist>

<Dialog bind:open={publishOpen} title={t('b.publish')}>
  <form class="stack" onsubmit={async (e) => { e.preventDefault(); await onpublish(note); publishOpen = false; }}>
    <label class="field"><span class="label">{t('b.note')}</span><textarea class="input" bind:value={note} rows="3"></textarea></label>
    <div class="row"><button class="btn primary"><Rocket size={15} />{t('b.publish')}</button><button type="button" class="btn ghost" onclick={() => (publishOpen = false)}>{t('cancel')}</button></div>
  </form>
</Dialog>

<style>
  .title-input { font: 680 1.55rem/1.2 var(--font); color: var(--ink); background: none; border: 1px solid transparent; border-radius: 4px; padding: 2px 6px; margin-left: -7px; width: min(640px, 100%); }
  .title-input:hover { border-color: var(--line); } .title-input:focus { outline: none; border-color: var(--accent); background: var(--surface); }
  .explain { max-width: 70ch; }
  .chips { display: flex; flex-wrap: wrap; gap: 6px; } .chip { display: inline-flex; align-items: center; gap: 6px; border-radius: 999px; padding: 2px 4px 2px 10px; font: 560 12.5px var(--font); } .chip.on { background: var(--accent-soft); color: var(--accent-strong); border: 1px solid var(--accent); } .chip button { border: 0; background: none; color: inherit; cursor: pointer; font-size: 15px; line-height: 1; padding: 0 5px; }
  .layout { display: grid; grid-template-columns: minmax(0, 1fr) 320px; gap: 20px; align-items: start; }
  .main-col { min-width: 0; display: flex; flex-direction: column; gap: 16px; }
  .side-col { display: flex; flex-direction: column; gap: 16px; position: sticky; top: 20px; }
  .problems { margin: 0; padding-left: 18px; color: var(--warn); font-size: 13px; display: flex; flex-direction: column; gap: 4px; }
  .warnish { color: var(--warn); display: flex; align-items: center; gap: 6px; }
  .ready { color: var(--ok); font-weight: 600; display: flex; align-items: center; gap: 8px; }
  .versions { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
  @media (max-width: 1080px) { .layout { grid-template-columns: 1fr; } .side-col { position: static; } }
</style>
