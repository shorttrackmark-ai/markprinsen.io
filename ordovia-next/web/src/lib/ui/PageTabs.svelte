<script lang="ts">
  // The tabs of one process or one class: the same thing seen as overview, its instances, or its design.
  let { tabs, kind }: { tabs: { href: string; label: string; on: boolean }[]; kind: 'process' | 'class' } = $props();
</script>
<div class="tabbar no-print">
  <div class="in">
    <nav aria-label="tabs">{#each tabs as tb}<a href={tb.href} class:on={tb.on} aria-current={tb.on ? 'page' : undefined}>{tb.label}</a>{/each}</nav>
  </div>
</div>
<style>
  .tabbar { border-bottom: 1px solid var(--line); background: var(--surface); position: sticky; top: 0; z-index: 20; }
  .in { max-width: 1440px; margin: 0 auto; padding: 0 max(24px, env(safe-area-inset-left)); display: flex; align-items: center; gap: 18px; }
  nav { display: flex; gap: 2px; overflow-x: auto; }
  a { padding: 13px 14px 11px; color: var(--muted); font-weight: 580; font-size: 14px; border-bottom: 2px solid transparent; text-decoration: none !important; white-space: nowrap; min-height: 44px; box-sizing: border-box; }
  a:hover { color: var(--ink); }
  a.on { color: var(--accent-strong); border-bottom-color: var(--accent); }
  @media (max-width: 880px) { .tabbar { top: 53px; } .in { padding: 0 12px; gap: 10px; } }
</style>
