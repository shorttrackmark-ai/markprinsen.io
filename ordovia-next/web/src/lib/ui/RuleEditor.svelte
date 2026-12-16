<script lang="ts">
  // Point-and-click conditions: field · operator · value. A formula is available for experts, but never needed.
  import { Plus, X } from 'lucide-svelte';
  import type { Cond, Op } from '$shared/model';
  import { t } from '../i18n.svelte';

  type Choice = { key: string; label: string; type?: string; options?: string[]; labels?: Record<string, string> };
  let { cond = $bindable(), fields }: { cond: Cond | null | undefined; fields: Choice[] } = $props();
  const ops: Op[] = ['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'contains', 'filled', 'empty'];
  const noValue = (op: Op) => op === 'filled' || op === 'empty';
  let showFormula = $state(!!cond?.formula);

  const ensure = (): Cond => (cond ??= { clauses: [] });
  function add() { const f = fields[0]; ensure().clauses.push({ field: f?.key || '', op: f?.options?.length || f?.type === 'yesno' ? 'eq' : 'filled', value: f?.options?.[0] ?? (f?.type === 'yesno' ? true : '') }); }
  function remove(i: number) { cond!.clauses.splice(i, 1); if (!cond!.clauses.length && !cond!.formula) cond = null; }
  const fieldOf = (k: string) => fields.find(f => f.key === k);
  const parseVal = (k: string, v: string) => { const f = fieldOf(k); return f?.type === 'number' || f?.type === 'calc' ? (v === '' ? null : Number(v)) : f?.type === 'yesno' ? v === 'true' : v; };
</script>

<div class="rules">
  {#if cond && cond.clauses.length > 1}
    <div class="match small">{t('rule.match')}
      <select class="input mini" bind:value={cond.any}><option value={false}>{t('rule.all')}</option><option value={true}>{t('rule.any')}</option></select>{t('rule.conds')}</div>
  {/if}
  {#each cond?.clauses || [] as c, i}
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
      {/if}
      <button type="button" class="icon-btn" onclick={() => remove(i)} aria-label={t('delete')}><X size={16} /></button>
    </div>
  {/each}
  <div class="row">
    <button type="button" class="btn sm" onclick={add}><Plus size={14} />{t('rule.add')}</button>
    <button type="button" class="btn ghost sm" onclick={() => (showFormula = !showFormula)}>{t('rule.formula')}</button>
  </div>
  {#if showFormula}
    <input class="input mono" placeholder="days > 3 and kind = &quot;Vakantie&quot;" value={cond?.formula || ''} oninput={(e) => { ensure().formula = e.currentTarget.value || undefined; }} />
  {/if}
</div>

<style>
  .rules { display: flex; flex-direction: column; gap: 8px; }
  .clause { display: grid; grid-template-columns: minmax(0, 1.3fr) minmax(112px, 1fr) minmax(0, 1.2fr) auto; gap: 6px; align-items: center; }
  .clause .input { min-height: 34px; padding: 5px 9px; font-size: 13px; }
  .match { display: flex; align-items: center; gap: 6px; color: var(--muted); }
  .mini { width: auto; min-height: 28px; padding: 2px 8px; font-size: 12.5px; }
  @media (max-width: 560px) { .clause { grid-template-columns: 1fr 1fr; } }
</style>
