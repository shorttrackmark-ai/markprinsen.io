<script lang="ts">
  // One group of conditions: "all of" or "one of" the items below; an item is a condition or a group of its own (shown in brackets).
  import { Plus, X } from 'lucide-svelte';
  import { isGroup, type Cond, type Op } from '$shared/model';
  import { t } from '../i18n.svelte';
  import CondGroup from './CondGroup.svelte';

  type Choice = { key: string; label: string; type?: string; options?: string[]; labels?: Record<string, string> };
  let { group = $bindable(), fields, nested = false, onremove }: { group: Cond; fields: Choice[]; nested?: boolean; onremove?: () => void } = $props();
  const ops: Op[] = ['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'contains', 'filled', 'empty'];
  const noValue = (op: Op) => op === 'filled' || op === 'empty';
  const fieldOf = (k: string) => fields.find(f => f.key === k);
  const parseVal = (k: string, v: string) => { const f = fieldOf(k); return f?.type === 'number' || f?.type === 'calc' ? (v === '' ? null : Number(v)) : f?.type === 'yesno' ? v === 'true' : v; };
  function add() { const f = fields[0]; group.clauses.push({ field: f?.key || '', op: f?.options?.length || f?.type === 'yesno' ? 'eq' : 'filled', value: f?.options?.[0] ?? (f?.type === 'yesno' ? true : '') }); }
  function addGroup() { group.clauses.push({ clauses: [], any: !group.any }); }
</script>

<div class="grp" class:nested>
  {#if group.clauses.length > 1 || nested}
    <div class="match small">
      {#if nested}<span class="br">(</span>{/if}{t('rule.match')}
      <select class="input mini" bind:value={group.any}><option value={false}>{t('rule.all')}</option><option value={true}>{t('rule.any')}</option></select>{t('rule.conds')}
      {#if nested}<span class="spacer"></span><button type="button" class="icon-btn" onclick={onremove} aria-label={t('delete')} title={t('delete')}><X size={15} /></button>{/if}
    </div>
  {/if}
  {#each group.clauses as c, i}
    {#if isGroup(c)}
      <CondGroup bind:group={group.clauses[i] as Cond} {fields} nested onremove={() => group.clauses.splice(i, 1)} />
    {:else}
      <div class="clause">
        <select class="input" bind:value={c.field} aria-label="Field">{#each fields as f}<option value={f.key}>{f.label}</option>{/each}</select>
        <select class="input op" bind:value={c.op} aria-label="Operator">{#each ops as o}<option value={o}>{t('op.' + o)}</option>{/each}</select>
        {#if !noValue(c.op)}
          {@const f = fieldOf(c.field)}
          {#if f?.options?.length}
            <select class="input" value={String(c.value ?? '')} onchange={(e) => (c.value = e.currentTarget.value)} aria-label="Value">{#each f.options as o}<option value={o}>{f.labels?.[o] ?? o}</option>{/each}</select>
          {:else if f?.type === 'yesno'}
            <select class="input" value={String(c.value ?? 'true')} onchange={(e) => (c.value = e.currentTarget.value === 'true')} aria-label="Value"><option value="true">{t('yes')}</option><option value="false">{t('no')}</option></select>
          {:else}
            <input class="input" value={c.value ?? ''} oninput={(e) => (c.value = parseVal(c.field, e.currentTarget.value) as string)} aria-label="Value" />
          {/if}
        {:else}<span></span>{/if}
        <button type="button" class="icon-btn" onclick={() => group.clauses.splice(i, 1)} aria-label={t('delete')}><X size={16} /></button>
      </div>
    {/if}
  {/each}
  <div class="row" style="--gap:6px">
    <button type="button" class="btn sm" onclick={add}><Plus size={14} />{t('rule.add')}</button>
    <button type="button" class="btn sm" onclick={addGroup} title={t('rule.groupHelp')}><Plus size={14} />{t('rule.group')}</button>
    {#if nested}<span class="br end">)</span>{/if}
  </div>
</div>

<style>
  .grp { display: flex; flex-direction: column; gap: 8px; }
  .grp.nested { border-left: 3px solid var(--line-strong, var(--line)); background: var(--bg); border-radius: 4px; padding: 8px 8px 8px 12px; }
  .clause { display: grid; grid-template-columns: minmax(0, 1.3fr) minmax(112px, 1fr) minmax(0, 1.2fr) auto; gap: 6px; align-items: center; }
  .clause .input { min-height: 34px; padding: 5px 9px; font-size: 13px; }
  .match { display: flex; align-items: center; gap: 6px; color: var(--muted); }
  .mini { width: auto; min-height: 28px; padding: 2px 8px; font-size: 12.5px; }
  .br { font: 600 22px/1 var(--font); color: var(--ink-2); } .br.end { margin-left: auto; }
  @media (max-width: 560px) { .clause { grid-template-columns: 1fr 1fr; } }
</style>
