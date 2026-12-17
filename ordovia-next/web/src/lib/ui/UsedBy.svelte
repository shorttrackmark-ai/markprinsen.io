<script lang="ts">
  // "Find usages" for a register: which processes find, create, change or pick from it, and which registers refer to it.
  import { Workflow, Database } from 'lucide-svelte';
  import { api } from '../api';
  import { t } from '../i18n.svelte';
  let { id, warn = false }: { id: number | string; warn?: boolean } = $props();
  let procs = $state<{ id: number; name: string; how: string[] }[] | null>(null), regs = $state<{ id: number; name: string }[]>([]);
  api.get<any>('/map').then(m => {
    const me = Number(id);
    procs = m.processes.filter((p: any) => p.uses.some((u: any) => u.register === me)).map((p: any) => ({ id: p.id, name: p.name, how: p.uses.find((u: any) => u.register === me).how }));
    regs = m.registers.filter((r: any) => r.refers.includes(me)).map((r: any) => ({ id: r.id, name: r.name }));
  }).catch(() => (procs = []));
</script>

{#if procs}
  <div class="card pad stack" style="--gap:8px">
    <span class="eyebrow">{t('ub.title')}</span>
    {#if procs.length || regs.length}
      {#if warn}<p class="small muted" style="margin:0">{t('ub.warn')}</p>{/if}
      <div class="row" style="flex-wrap:wrap;--gap:6px">
        {#each procs as p}<a class="u" href={'#/handbook/' + p.id}><Workflow size={13} />{p.how.map(h => t('map.how.' + h)).join(', ')} <b>{p.name}</b></a>{/each}
        {#each regs as r}<a class="u" href={'#/registers/' + r.id}><Database size={13} /><b>{r.name}</b> {t('ub.refers')}</a>{/each}
      </div>
    {:else}<span class="muted small">{t('ub.none')}</span>{/if}
  </div>
{/if}

<style>
  .u { display: inline-flex; align-items: center; gap: 5px; padding: 3px 10px; border: 1px solid var(--line); border-radius: 999px; background: var(--surface-2); color: var(--ink-2); font-size: 12.5px; text-decoration: none !important; }
  .u:hover { border-color: var(--accent); }
  .u b { color: var(--ink); font-weight: 640; }
</style>
