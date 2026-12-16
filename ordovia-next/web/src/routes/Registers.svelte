<script lang="ts">
  import { Database, ArrowRight } from 'lucide-svelte';
  import { api } from '../lib/api';
  import { t } from '../lib/i18n.svelte';
  let list = $state<any[] | null>(null);
  api.get('/registers').then(r => (list = r));
</script>

<div class="page">
  <div class="page-head"><div class="titles"><h1>{t('reg.title')}</h1><p class="muted">{t('reg.lead')}</p></div></div>
  {#if !list}<div class="skeleton" style="height:120px"></div>
  {:else if !list.length}<div class="card empty"><span class="glyph"><Database size={22} /></span>{t('reg.lead')}</div>
  {:else}
    <div class="card list">
      {#each list as r}
        <a class="item" href={'#/registers/' + r.id}><span class="main"><span class="title">{r.name}</span><span class="sub">{r.description}</span></span>
          <span class="badge tnum">{t('reg.records', { n: r.count })}</span><ArrowRight size={16} class="faint" /></a>
      {/each}
    </div>
  {/if}
</div>
