<script lang="ts">
  // The one distinction that must never blur: a CLASS is the design (what a process, form or register looks like),
  // an INSTANCE is one real thing made from it (one case, one supplier, one machine).
  import { t } from '../i18n.svelte';
  let { kind, hint = true }: { kind: 'class' | 'instance'; hint?: boolean } = $props();
</script>
<span class="kb {kind}" title={hint ? t('kind.' + kind + '.hint') : undefined}>{t('kind.' + kind)}</span>

<style>
  .kb { display: inline-flex; align-items: center; height: 20px; padding: 0 8px; border-radius: 6px; font-size: 11.5px; font-weight: 650; letter-spacing: .02em; white-space: nowrap; }
  .class { border: 1.5px solid var(--accent); color: var(--accent-strong); background: transparent; }
  .instance { border: 1.5px solid transparent; background: var(--ink-2); color: var(--surface); }
</style>
