<script lang="ts">
  import { t } from '../i18n.svelte';
  let { status, outcome = null, kind = 'case' }: { status: string; outcome?: string | null; kind?: 'case' | 'def' } = $props();
  const tone = $derived(kind === 'def'
    ? { active: 'ok', draft: 'warn', archived: '' }[status] ?? ''
    : { open: 'accent', done: 'ok', stuck: 'danger', cancelled: '' }[status] ?? '');
  const label = $derived(kind === 'def' ? t('b.status.' + status) : status === 'done' && outcome ? outcome : t('case.status.' + status));
</script>

<span class="badge {tone}"><span class="dot"></span>{label}</span>
