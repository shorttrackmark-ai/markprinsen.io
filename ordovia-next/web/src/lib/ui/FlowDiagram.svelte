<script lang="ts">
  // Draws a process from its step list: the main path straight down, other routes as arcs on the right.
  import type { Step } from '$shared/model';
  import { describeCond } from '../describe';
  import { fallthrough } from '$shared/logic';
  import { t } from '../i18n.svelte';

  let { steps, done = new Set<string>(), current = null, selected = null, onselect, fieldLabel = (k: string) => k }: {
    steps: Step[]; done?: Set<string>; current?: string | null; selected?: string | null; onselect?: (id: string) => void; fieldLabel?: (k: string) => string;
  } = $props();

  const W = 220, H = 52, GAP = 34, X = 16, TOP = 12;
  const y = (i: number) => TOP + i * (H + GAP);
  const index = $derived(new Map(steps.map((s, i) => [s.id, i])));

  type Edge = { from: number; to: number; label: string; straight: boolean };
  const edges = $derived.by(() => {
    const out: Edge[] = [];
    const body = { purpose: '', scope: '', startForm: null, starters: [], steps };
    steps.forEach((s, i) => {
      for (const r of s.routes || []) { const j = index.get(r.goto); if (j != null) out.push({ from: i, to: j, label: describeCond(r.when, fieldLabel), straight: false }); }
      const f = fallthrough(body, s);
      if (f) { const j = index.get(f.id)!; out.push({ from: i, to: j, label: (s.routes || []).length ? t('hb.otherwise') : '', straight: j === i + 1 }); }
    });
    return out;
  });
  const arcs = $derived(edges.filter(e => !e.straight).map((e, n) => ({ ...e, lane: n })));
  const width = $derived(X + W + 40 + arcs.length * 22 + 200);
  const height = $derived(y(steps.length) - GAP + TOP);
  const cls = (s: Step) => [s.type, done.has(s.id) ? 'done' : '', current === s.id ? 'current' : '', selected === s.id ? 'sel' : ''].join(' ');
  const trim = (s: string, n = 26) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
</script>

<div class="diagram">
  <svg viewBox={`0 0 ${width} ${height}`} width={width} height={height} role="img" aria-label={t('b.diagram')}>
    <defs><marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" class="head" /></marker></defs>
    {#each edges.filter(e => e.straight) as e}
      <line x1={X + W / 2} y1={y(e.from) + H} x2={X + W / 2} y2={y(e.to) - 2} class="edge" marker-end="url(#ah)" />
      {#if e.label}<text x={X + W / 2 + 8} y={y(e.from) + H + GAP / 2 + 4} class="elabel">{e.label}</text>{/if}
    {/each}
    {#each arcs as a}
      {@const xr = X + W + 18 + a.lane * 22}
      {@const y1 = y(a.from) + H / 2 + 8}
      {@const y2 = y(a.to) + H / 2 - 8}
      <path d={`M${X + W},${y1} H${xr - 8} Q${xr},${y1} ${xr},${y1 + (y2 > y1 ? 8 : -8)} V${y2 + (y2 > y1 ? -8 : 8)} Q${xr},${y2} ${xr - 8},${y2} H${X + W + 2}`} class="edge arc" class:back={a.to < a.from} marker-end="url(#ah)" />
      <text x={xr + 6} y={(y1 + y2) / 2} class="elabel side">{trim(a.label, 30)}</text>
    {/each}
    {#each steps as s, i (s.id)}
      <g class="node {cls(s)}" transform={`translate(${X},${y(i)})`} role="button" tabindex={onselect ? 0 : -1} aria-label={s.name}
        onclick={() => onselect?.(s.id)} onkeydown={(e) => (e.key === 'Enter' || e.key === ' ') && onselect?.(s.id)}>
        <rect width={W} height={H} rx={s.type === 'end' ? H / 2 : 12} />
        <text x={s.type === 'end' ? W / 2 : 14} y={21} class="kind" text-anchor={s.type === 'end' ? 'middle' : 'start'}>{t('b.step.' + s.type)}</text>
        <text x={s.type === 'end' ? W / 2 : 14} y={39} class="name" text-anchor={s.type === 'end' ? 'middle' : 'start'}>{trim(s.name)}</text>
      </g>
    {/each}
  </svg>
</div>

<style>
  .diagram { overflow-x: auto; }
  svg { display: block; max-width: none; }
  .node rect { fill: var(--surface); stroke: var(--line-strong); stroke-width: 1.2; }
  .node { cursor: default; }
  .node[tabindex='0'] { cursor: pointer; }
  .node.approval rect { stroke: var(--info); }
  .node.register rect { fill: var(--surface-2); }
  .node.automation rect { stroke-dasharray: 4 3; fill: var(--surface-2); }
  .node.end rect { fill: var(--surface-2); }
  .node.done rect { fill: var(--ok-soft); stroke: var(--ok); }
  .node.current rect { fill: var(--accent-soft); stroke: var(--accent); stroke-width: 2.4; }
  .node.sel rect { stroke: var(--accent); stroke-width: 2.4; }
  .node:focus-visible { outline: none; } .node:focus-visible rect { stroke: var(--accent); stroke-width: 3; }
  .kind { font: 600 10.5px var(--font); letter-spacing: .06em; text-transform: uppercase; fill: var(--muted); }
  .name { font: 600 13px var(--font); fill: var(--ink); }
  .edge { stroke: var(--faint); stroke-width: 1.4; fill: none; }
  .edge.arc { stroke: var(--info); }
  .edge.back { stroke: var(--warn); stroke-dasharray: 5 3; }
  .head { fill: var(--faint); }
  .elabel { font: 500 11px var(--font); fill: var(--muted); }
  .elabel.side { fill: var(--info); }
</style>
