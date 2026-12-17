<script lang="ts">
  import { t, fmtDate } from '../i18n.svelte';
  type Ev = { id: number; at: string; actor_name: string | null; kind: string; data: Record<string, any> };
  let { events }: { events: Ev[] } = $props();
  const text = (e: Ev) => {
    const d = e.data || {};
    const base = t('ev.' + e.kind, { name: d.name ?? '', outcome: d.outcome ?? '' });
    if (e.kind === 'case.stuck' && d.reason) return `${base} · ${t('rs.stuck')}: ${d.name || ''} (${d.reason})`;
    if (e.kind === 'step.register') return `${base} · ${t('rs.' + d.mode)}`;
    if (e.kind === 'task.completed' && d.result?.decision) return `${base} · ${t('decision.' + d.result.decision)}${d.result.comment ? ` – “${d.result.comment}”` : ''}`;
    return base;
  };
  const tone = (k: string) => (k === 'case.done' ? 'ok' : k === 'task.overdue' || k === 'case.stuck' ? 'danger' : k === 'task.completed' ? 'accent' : '');
</script>

<ol class="tl">
  {#each events as e (e.id)}
    <li class={tone(e.kind)}>
      <span class="pin"></span>
      <div class="what">{text(e)}</div>
      <div class="meta small">{fmtDate(e.at, true)}{#if e.actor_name}{' · ' + e.actor_name}{/if}</div>
    </li>
  {/each}
</ol>

<style>
  .tl { list-style: none; margin: 0; padding: 0 0 0 4px; }
  li { position: relative; padding: 0 0 16px 22px; border-left: 1.5px solid var(--line); }
  li:last-child { border-left-color: transparent; padding-bottom: 0; }
  .pin { position: absolute; left: -6px; top: 4px; width: 11px; height: 11px; border-radius: 50%; background: var(--surface); border: 2px solid var(--faint); }
  li.ok .pin { border-color: var(--ok); background: var(--ok); }
  li.accent .pin { border-color: var(--accent); }
  li.danger .pin { border-color: var(--danger); background: var(--danger); }
  .what { font-weight: 540; color: var(--ink); line-height: 1.4; }
  .meta { color: var(--muted); margin-top: 2px; }
</style>
