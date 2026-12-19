<script lang="ts">
  // A small picture of a procedure's flowchart: the same blocks and arrows as the editor, scaled down, not clickable.
  let { steps = [], color = 'var(--accent)', height = 92 }: { steps?: any[]; color?: string; height?: number } = $props();
  const W = 210, H = 62;
  const box = $derived.by(() => {
    const s = steps.filter(x => typeof x.x === 'number' && typeof x.y === 'number');
    if (!s.length) return null;
    const x0 = Math.min(...s.map(x => x.x)) - 20, y0 = Math.min(...s.map(x => x.y)) - 20;
    const x1 = Math.max(...s.map(x => x.x)) + W + 20, y1 = Math.max(...s.map(x => x.y)) + H + 20;
    return { s, vb: `${x0} ${y0} ${x1 - x0} ${y1 - y0}` };
  });
  const lines = $derived.by(() => {
    if (!box) return [];
    const by = new Map(box.s.map(x => [x.id, x]));
    const out: string[] = [];
    for (const a of box.s) {
      const to = [...(a.routes || []).map((r: any) => r.goto), a.type !== 'end' ? a.next : null].filter(Boolean);
      for (const id of new Set(to)) {
        const b = by.get(id); if (!b) continue;
        const ax = a.x + W / 2, ay = a.y + H, bx = b.x + W / 2, by2 = b.y, my = (ay + by2) / 2;
        out.push(`M${ax},${ay} C${ax},${my} ${bx},${my} ${bx},${by2}`);
      }
    }
    return out;
  });
</script>

<div class="mini" style="height:{height}px;--c:{color}" aria-hidden="true">
  {#if box}
    <svg viewBox={box.vb} preserveAspectRatio="xMidYMid meet">
      {#each lines as d}<path {d} />{/each}
      {#each box.s as s}<rect x={s.x} y={s.y} width={W} height={H} rx="6" class:end={s.type === 'end'} class:dec={s.type === 'approval'} />{/each}
    </svg>
  {/if}
</div>

<style>
  .mini { background: var(--surface-2); border: 1px solid var(--line); border-radius: var(--r-sm); display: grid; overflow: hidden; }
  svg { width: 100%; height: 100%; padding: 8px; box-sizing: border-box; }
  path { fill: none; stroke: var(--muted); stroke-width: 7; opacity: 0.55; }
  rect { fill: var(--surface); stroke: var(--c); stroke-width: 8; }
  rect.end { fill: var(--surface-2); stroke: var(--muted); }
  rect.dec { fill: color-mix(in srgb, var(--c) 12%, var(--surface)); }
</style>
