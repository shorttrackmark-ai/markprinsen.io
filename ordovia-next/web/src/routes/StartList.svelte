<script lang="ts">
  // Starten: everything you may start, grouped by afdeling, each afdeling in its own colour.
  import { ArrowRight, CirclePlus } from 'lucide-svelte';
  import { api } from '../lib/api';
  import { org } from '../lib/state.svelte';
  import { t } from '../lib/i18n.svelte';
  import { rootOf, unitColor } from '../lib/units';

  let list = $state<any[] | null>(null), q = $state('');
  api.get<{ startable: any[] }>('/home').then(d => (list = d.startable));
  const NONE = -1;
  const groups = $derived.by(() => {
    const m = new Map<number, { name: string; color: string; items: any[] }>();
    const s = q.trim().toLowerCase();
    for (const p of (list || []).filter(p => !s || (p.name + ' ' + (p.description || '') + ' ' + (p.folder || '')).toLowerCase().includes(s))) {
      const root = p.unit ? rootOf(org.units, p.unit) : undefined;
      const k = root?.id ?? NONE;
      if (!m.has(k)) m.set(k, { name: root?.name || (p.folder ? p.folder.split('/')[0] : t('f.noFolder')), color: unitColor(org.units, root?.id), items: [] });
      m.get(k)!.items.push(p);
    }
    return [...m.entries()].sort((a, b) => (a[0] === NONE ? 1 : b[0] === NONE ? -1 : a[1].name.localeCompare(b[1].name, 'nl'))).map(e => e[1]);
  });
  const sub = (p: any) => (p.folder || '').split('/').slice(1).join(' › ');
</script>

<div class="page">
  <div class="page-head"><div class="titles"><h1>{t('st.title')}</h1><p class="muted">{t('st.lead')}</p></div></div>
  <input class="input find" type="search" bind:value={q} placeholder={t('st.find')} aria-label={t('st.find')} />
  {#if !list}<div class="skeleton" style="height:200px"></div>
  {:else if !groups.length}
    <div class="card empty"><span class="glyph"><CirclePlus size={22} /></span><b>{q ? t('f.empty') : t('st.none')}</b></div>
  {:else}
    {#each groups as g}
      <section class="dept" style="--c:{g.color}">
        <h2><span class="dot"></span>{g.name}<span class="muted n">{g.items.length}</span></h2>
        <div class="grid">
          {#each g.items as p}
            <a class="card proc" href={'#/start/' + p.id}>
              <span class="txt"><b>{p.name}</b>{#if sub(p)}<span class="eyebrow">{sub(p)}</span>{/if}{#if p.description}<span class="muted small">{p.description}</span>{/if}</span>
              <ArrowRight size={18} class="faint" />
            </a>
          {/each}
        </div>
      </section>
    {/each}
  {/if}
</div>

<style>
  .find { max-width: 420px; height: 42px; }
  .dept { display: flex; flex-direction: column; gap: 10px; }
  h2 { display: flex; align-items: center; gap: 10px; font-size: 16px; margin: 0; }
  .dot { width: 12px; height: 12px; border-radius: 3px; background: var(--c); flex: none; }
  .n { font-weight: 500; font-size: 13px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 10px; }
  .proc { display: flex; align-items: center; gap: 12px; padding: 14px 16px; border-left: 4px solid var(--c); color: inherit; text-decoration: none !important; min-height: 64px; }
  .proc:hover { border-color: var(--c); background: var(--surface-2); }
  .txt { flex: 1; display: flex; flex-direction: column; gap: 3px; min-width: 0; }
  .txt b { color: var(--ink); font-weight: 620; }
</style>
