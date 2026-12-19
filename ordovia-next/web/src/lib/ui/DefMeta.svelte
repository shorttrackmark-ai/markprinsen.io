<script lang="ts">
  // The settings every design has, as plain fields: description, department, labels, owner, review date, who may use it, versions.
  // Used by the register builder (in its side column) and by the process builder (in the panel when nothing is selected).
  import { api } from '../api';
  import { t, fmtDate } from '../i18n.svelte';
  import { ordered, rootName, pad, type UnitRow } from '../units';
  let { def = $bindable(), kind, people, roles = [] }: { def: any; kind: 'form' | 'process'; people: { id: number; name: string }[]; roles?: string[] } = $props();

  let unitList = $state<UnitRow[]>([]), tagIn = $state('');
  api.get<UnitRow[]>('/units').then(u => (unitList = u));
  const unitOptions = $derived(ordered(unitList.filter(u => u.kind === 'department')));
  const pickUnit = () => { def.department = rootName(unitList, def.unit); };
  const addTag = () => { const v = tagIn.trim(); if (v && !(def.tags ||= []).some((x: string) => x.toLowerCase() === v.toLowerCase())) def.tags = [...def.tags, v]; tagIn = ''; };
  const ACTIONS = ['read', 'add', 'edit'] as const;
  const hasRole = (a: string, r: string) => (def.access?.[a] || []).includes(r);
  const toggleRole = (a: string, r: string, on: boolean) => { def.access = { read: [], add: [], edit: [], ...(def.access || {}) }; def.access[a] = on ? [...def.access[a], r] : def.access[a].filter((x: string) => x !== r); };
</script>

<div class="meta">
  <label class="field"><span class="label">{t('b.description')}</span><textarea class="input" rows="2" bind:value={def.description}></textarea></label>
  {#if kind === 'process'}<label class="field"><span class="label">{t('b.code')}</span><input class="input" maxlength="16" bind:value={def.code} placeholder="INK" /><span class="help">{t('b.codeHelp')}</span></label>{/if}
  <label class="field"><span class="label">{t('unit.pick')}</span><select class="input" bind:value={def.unit} onchange={pickUnit}><option value={null}>{t('unit.nopick')}</option>{#each unitOptions as u}<option value={u.id}>{pad(u.depth)}{u.name}</option>{/each}</select><span class="help">{t('unit.pickHelp')}</span></label>
  <div class="field"><span class="label">{t('f.tags')}</span>
    <div class="chips">{#each def.tags || [] as tg}<span class="chip on">{tg}<button type="button" aria-label="×" onclick={() => (def.tags = def.tags.filter((x: string) => x !== tg))}>×</button></span>{/each}</div>
    <input class="input" bind:value={tagIn} placeholder={t('f.addTag')} onkeydown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addTag(); } }} onblur={addTag} /><span class="help">{t('f.tagsHelp')}</span></div>
  <label class="field"><span class="label">{t('b.owner')}</span><select class="input" bind:value={def.owner}><option value={null}>—</option>{#each people as p}<option value={p.id}>{p.name}</option>{/each}</select></label>
  <label class="field"><span class="label">{t('b.review')}</span><input class="input" type="date" bind:value={def.review_at} /></label>

  {#if kind === 'form' && def.kind === 'register' && roles.length}
    <div class="sect"><span class="eyebrow">{t('acc.title')}</span><p class="small muted" style="margin:0">{t('acc.help')}</p>
      {#each ACTIONS as a}<div class="field"><span class="label">{t('acc.' + a)}</span><div class="choices">{#each roles as r}<label class="choice"><input type="checkbox" checked={hasRole(a, r)} onchange={(e) => toggleRole(a, r, e.currentTarget.checked)} />{r}</label>{/each}</div>{#if !(def.access?.[a] || []).length}<span class="help">{t('acc.everyone')}</span>{/if}</div>{/each}</div>
  {/if}
  {#if def.versions?.length}
    <div class="sect"><span class="eyebrow">{t('b.versions')}</span>
      <ol class="versions">{#each def.versions as v}<li><b class="tnum">v{v.version}</b> <span class="muted small">{fmtDate(v.published_at, true)} · {v.by_name || ''}</span>{#if v.note}<div class="small">{v.note}</div>{/if}</li>{/each}</ol></div>
  {/if}
</div>

<style>
  .meta { display: flex; flex-direction: column; gap: 14px; }
  .sect { display: flex; flex-direction: column; gap: 8px; border-top: 1px solid var(--line); padding-top: 14px; }
  .chips { display: flex; flex-wrap: wrap; gap: 6px; } .chip { display: inline-flex; align-items: center; gap: 6px; border-radius: 999px; padding: 2px 4px 2px 10px; font: 560 12.5px var(--font); } .chip.on { background: var(--accent-soft); color: var(--accent-strong); border: 1px solid var(--accent); } .chip button { border: 0; background: none; cursor: pointer; color: inherit; font-size: 15px; line-height: 1; padding: 0 4px; }
  .versions { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
</style>
