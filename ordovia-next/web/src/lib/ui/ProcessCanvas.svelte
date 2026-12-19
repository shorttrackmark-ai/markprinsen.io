<script lang="ts" module>
  export type EdgeRef = { from: string; route: number }; // route -1 = the default arrow ("otherwise" / next)
</script>

<script lang="ts">
  // The process as a canvas: blocks you drag, arrows between them. Click a block or an arrow to open it in the panel.
  // Drag from the dot under a block to another block to draw an arrow. Arrows with a condition show it as a label.
  import { UserCheck, CheckCheck, Zap, Flag, Database } from 'lucide-svelte';
  import type { Step, StepType } from '$shared/model';
  import { describeCond } from '../describe';
  import { t } from '../i18n.svelte';

  let { steps = $bindable(), sel = null, edge = null, onselect, onedge, fieldLabel }: {
    steps: Step[]; sel: string | null; edge: EdgeRef | null; onselect: (id: string | null) => void; onedge: (e: EdgeRef | null) => void; fieldLabel: (k: string) => string;
  } = $props();

  const W = 210, H = 62, SNAP = 10;
  const icons = { task: UserCheck, approval: CheckCheck, automation: Zap, register: Database, end: Flag } as const;
  const byId = $derived(new Map(steps.map(s => [s.id, s])));
  const edges = $derived.by(() => {
    const out: { key: string; from: Step; to: Step; label: string; route: number }[] = [];
    for (const s of steps) {
      (s.routes || []).forEach((r, i) => { const to = byId.get(r.goto); if (to) out.push({ key: s.id + ':' + i, from: s, to, label: describeCond(r.when, fieldLabel) || t('cv.condition'), route: i }); });
      const n = s.next ? byId.get(s.next) : null;
      if (n && s.type !== 'end') out.push({ key: s.id + ':-1', from: s, to: n, label: (s.routes || []).length ? t('hb.otherwise') : '', route: -1 });
    }
    return out;
  });
  const size = $derived({ w: Math.max(900, ...steps.map(s => (s.x ?? 0) + W + 260)), h: Math.max(520, ...steps.map(s => (s.y ?? 0) + H + 260)) });
  const path = (a: Step, b: Step) => {
    const x1 = (a.x ?? 0) + W / 2, y1 = (a.y ?? 0) + H, x2 = (b.x ?? 0) + W / 2, y2 = (b.y ?? 0) - 10;
    const dy = Math.max(50, Math.abs(y2 - y1) / 2);
    return { d: `M${x1} ${y1} C${x1} ${y1 + dy} ${x2} ${y2 - dy} ${x2} ${y2}`, mx: (x1 + x2) / 2, my: (y1 + y2) / 2 };
  };

  let surface = $state<HTMLDivElement>();
  let drag = $state<{ id: string; ox: number; oy: number; sx: number; sy: number; moved: boolean } | null>(null);
  let conn = $state<{ from: string; side: 'out' | 'in'; x: number; y: number } | null>(null), hover = $state<string | null>(null);
  /** Where a block dropped at the given screen position would land on the canvas (centred on the pointer, snapped to the grid). */
  export function at(clientX: number, clientY: number): { x: number; y: number } | null {
    if (!surface) return null; const r = surface.getBoundingClientRect();
    if (clientX < r.left || clientY < r.top || clientX > r.right || clientY > r.bottom) { const c = surface.parentElement!.getBoundingClientRect(); if (clientX < c.left || clientX > c.right || clientY < c.top || clientY > c.bottom) return null; }
    return { x: Math.max(0, Math.round((clientX - r.left - W / 2) / SNAP) * SNAP), y: Math.max(0, Math.round((clientY - r.top - H / 2) / SNAP) * SNAP) };
  }
  const rel = (e: PointerEvent) => { const r = surface!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };

  function down(e: PointerEvent, s: Step) {
    if (e.button > 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag = { id: s.id, ox: s.x ?? 0, oy: s.y ?? 0, sx: e.clientX, sy: e.clientY, moved: false };
  }
  function move(e: PointerEvent, s: Step) {
    if (!drag || drag.id !== s.id) return;
    const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
    if (!drag.moved && Math.hypot(dx, dy) < 5) return;
    drag.moved = true; s.x = Math.max(0, Math.round((drag.ox + dx) / SNAP) * SNAP); s.y = Math.max(0, Math.round((drag.oy + dy) / SNAP) * SNAP);
  }
  function up(s: Step) { if (drag && drag.id === s.id && !drag.moved) { onselect(s.id); onedge(null); } drag = null; }

  function cdown(e: PointerEvent, s: Step, side: 'out' | 'in') { e.stopPropagation(); e.preventDefault(); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); conn = { from: s.id, side, ...rel(e) }; }
  function cmove(e: PointerEvent) { if (!conn) return; conn = { ...conn, ...rel(e) }; hover = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest<HTMLElement>('[data-step]')?.dataset.step ?? null; }
  function cup(e: PointerEvent) {
    if (!conn) return;
    const here = byId.get(conn.from), otherId = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest<HTMLElement>('[data-step]')?.dataset.step, side = conn.side;
    conn = null; hover = null;
    const other = otherId ? byId.get(otherId) : null;
    // from the bottom dot the arrow leaves this block; from the top dot it arrives at it
    const from = side === 'out' ? here : other, to = side === 'out' ? other : here;
    if (!from || !to || to.id === from.id || from.type === 'end') return;
    if (from.next === to.id || (from.routes || []).some(r => r.goto === to.id && !r.when.clauses.length)) { onedge({ from: from.id, route: from.next === to.id ? -1 : 0 }); return; }
    if (!from.next) { from.next = to.id; onedge({ from: from.id, route: -1 }); }
    else { from.routes ??= []; from.routes.push({ when: { clauses: [] }, goto: to.id }); onedge({ from: from.id, route: from.routes.length - 1 }); }
    onselect(null);
  }
  const isEdge = (e: { from: Step; route: number }) => edge && edge.from === e.from.id && edge.route === e.route;
  const head = $derived(steps[0]);
  // keep the chosen block in view (also in the small diagram above a form)
  $effect(() => { const id = sel; if (!id || !surface) return; queueMicrotask(() => surface?.querySelector<HTMLElement>(`[data-step="${id}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })); });
</script>

<div class="canvas" role="presentation" onclick={() => { onselect(null); onedge(null); }}>
  <div class="surface" bind:this={surface} style="width:{size.w}px;height:{size.h}px" onclick={(e) => e.stopPropagation()} role="presentation">
    <svg width={size.w} height={size.h}>
      <defs><marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" class="head" /></marker></defs>
      {#each edges as e (e.key)}
        {@const p = path(e.from, e.to)}
        <g class="edge" class:on={isEdge(e)} role="button" tabindex="0" aria-label={e.label || t('cv.arrow')}
           onclick={(ev) => { ev.stopPropagation(); onedge({ from: e.from.id, route: e.route }); onselect(null); }} onkeydown={(ev) => { if (ev.key === 'Enter') { onedge({ from: e.from.id, route: e.route }); onselect(null); } }}>
          <path d={p.d} class="hit" /><path d={p.d} class="line" class:dash={e.route === -1 && (e.from.routes || []).length > 0} marker-end="url(#ah)" />
          {#if e.label}<g transform={`translate(${p.mx},${p.my})`}><rect x={-Math.min(80, e.label.length * 3.4 + 10)} y="-11" width={Math.min(160, e.label.length * 6.8 + 20)} height="22" rx="11" class="pill" /><text text-anchor="middle" y="4" class="elabel">{e.label.length > 26 ? e.label.slice(0, 25) + '…' : e.label}</text></g>{/if}
        </g>
      {/each}
      {#if conn}{@const f = byId.get(conn.from)!}<path d={`M${(f.x ?? 0) + W / 2} ${(f.y ?? 0) + (conn.side === 'out' ? H : 0)} L${conn.x} ${conn.y}`} class="line temp" />{/if}
    </svg>
    {#if head}<div class="start" style="left:{(head.x ?? 0) + W / 2 - 28}px;top:{(head.y ?? 0) - 30}px">{t('cv.start')}</div>{/if}
    {#each steps as s (s.id)}
      {@const Icon = icons[s.type as StepType]}
      <div class="block {s.type}" class:on={s.id === sel} class:drag={drag?.id === s.id && drag.moved} class:target={conn && hover === s.id && conn.from !== s.id} data-step={s.id} role="button" tabindex="0" aria-label={s.name}
           style="left:{s.x ?? 0}px;top:{s.y ?? 0}px;width:{W}px;height:{H}px"
           onpointerdown={(e) => down(e, s)} onpointermove={(e) => move(e, s)} onpointerup={() => up(s)} onpointercancel={() => (drag = null)}
           onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onselect(s.id); onedge(null); } }}>
        <span class="ico"><Icon size={17} /></span>
        <span class="txt"><b>{s.name}</b><small>{t('b.step.' + s.type)}{s.dueDays ? ' · ' + s.dueDays + 'd' : ''}</small></span>
        <span class="port in" role="button" tabindex="-1" aria-label={t('cv.connectIn')} title={t('cv.connectIn')} onpointerdown={(e) => cdown(e, s, 'in')} onpointermove={cmove} onpointerup={cup} onpointercancel={() => { conn = null; hover = null; }}></span>
        {#if s.type !== 'end'}<span class="port out" role="button" tabindex="-1" aria-label={t('cv.connect')} title={t('cv.connect')} onpointerdown={(e) => cdown(e, s, 'out')} onpointermove={cmove} onpointerup={cup} onpointercancel={() => { conn = null; hover = null; }}></span>{/if}
      </div>
    {/each}
  </div>
</div>

<style>
  .canvas { position: relative; overflow: auto; flex: 1; min-height: 0; background-color: var(--bg); background-image: radial-gradient(var(--line) 1px, transparent 1px); background-size: 20px 20px; }
  .surface { position: relative; }
  svg { position: absolute; inset: 0; pointer-events: none; }
  .edge { pointer-events: auto; cursor: pointer; outline: none; }
  .edge .hit { fill: none; stroke: transparent; stroke-width: 18; }
  .edge .line, .line.temp { fill: none; stroke: var(--muted); stroke-width: 2; }
  .edge .line.dash { stroke-dasharray: 6 4; }
  .edge:hover .line, .edge.on .line, .edge:focus-visible .line { stroke: var(--accent); stroke-width: 3; }
  .line.temp { stroke: var(--accent); stroke-dasharray: 4 4; }
  .head { fill: var(--muted); } .edge.on ~ .head { fill: var(--accent); }
  .pill { fill: var(--surface); stroke: var(--line-strong, var(--line)); } .edge.on .pill, .edge:hover .pill { stroke: var(--accent); }
  .elabel { font: 560 11.5px var(--font); fill: var(--ink-2); }
  .start { position: absolute; width: 56px; text-align: center; font: 700 11px var(--font); letter-spacing: .06em; text-transform: uppercase; color: var(--accent-strong); background: var(--accent-soft); border-radius: 3px; padding: 3px 0; pointer-events: none; }
  .block { position: absolute; display: flex; align-items: center; gap: 10px; padding: 0 12px; box-sizing: border-box; background: var(--surface); border: 1px solid var(--line); border-left: 4px solid var(--muted); border-radius: 6px; box-shadow: 0 1px 2px rgb(0 0 0 / .06); cursor: grab; touch-action: none; user-select: none; }
  .block.drag { cursor: grabbing; box-shadow: var(--shadow-lg); z-index: 3; }
  .block.on { border-color: var(--accent); box-shadow: 0 0 0 2px var(--accent-soft), 0 1px 2px rgb(0 0 0 / .06); }
  .block.task { border-left-color: var(--accent); } .block.approval { border-left-color: var(--warn); } .block.automation { border-left-color: var(--info); } .block.register { border-left-color: var(--ok); } .block.end { border-left-color: var(--ink); border-radius: 30px 6px 6px 30px; }
  .ico { color: var(--ink-2); display: grid; flex: none; }
  .txt { display: flex; flex-direction: column; min-width: 0; } .txt b { font-weight: 620; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .txt small { color: var(--muted); font-size: 12px; }
  .port.in { bottom: auto; top: -9px; }
  .block.target { border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-soft); }
  .port { position: absolute; left: 50%; bottom: -9px; width: 18px; height: 18px; margin-left: -9px; border-radius: 50%; background: var(--surface); border: 2px solid var(--muted); cursor: crosshair; touch-action: none; }
  .port::after { content: ''; position: absolute; inset: -12px; }
  .port:hover, .block.on .port { border-color: var(--accent); background: var(--accent); }
</style>
