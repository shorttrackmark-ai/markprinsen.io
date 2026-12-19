<script lang="ts">
  // Point-and-click conditions: field · operator · value, combined with "all of" / "one of" and brackets (groups).
  // A formula is available for experts, but never needed.
  import type { Cond } from '$shared/model';
  import { t } from '../i18n.svelte';
  import CondGroup from './CondGroup.svelte';

  type Choice = { key: string; label: string; type?: string; options?: string[]; labels?: Record<string, string> };
  let { cond = $bindable(), fields }: { cond: Cond | null | undefined; fields: Choice[] } = $props();
  let showFormula = $state(!!cond?.formula);
  const first = () => { cond = { clauses: [{ field: fields[0]?.key || '', op: fields[0]?.options?.length || fields[0]?.type === 'yesno' ? 'eq' : 'filled', value: fields[0]?.options?.[0] ?? (fields[0]?.type === 'yesno' ? true : '') }] }; };
</script>

<div class="rules">
  {#if cond}<CondGroup bind:group={cond} {fields} />{:else}<div class="row"><button type="button" class="btn sm" onclick={first}>{t('rule.add')}</button></div>{/if}
  <div class="row"><button type="button" class="btn ghost sm" onclick={() => (showFormula = !showFormula)}>{t('rule.formula')}</button></div>
  {#if showFormula && cond}
    <input class="input mono" placeholder="days > 3 and kind = &quot;Vakantie&quot;" value={cond.formula || ''} oninput={(e) => { cond!.formula = e.currentTarget.value || undefined; }} />
  {/if}
</div>

<style>
  .rules { display: flex; flex-direction: column; gap: 8px; }
</style>
