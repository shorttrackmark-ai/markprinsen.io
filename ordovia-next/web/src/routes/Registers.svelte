<script lang="ts">
  import { Database } from 'lucide-svelte';
  import { api } from '../lib/api';
  import { t } from '../lib/i18n.svelte';
  let list = $state<any[] | null>(null);
  api.get('/registers').then(r => { list = r; if (r.length) location.replace('#/registers/' + r[0].id); });
</script>

<div class="page">
  <div class="page-head"><div class="titles"><h1>{t('reg.title')}</h1><p class="muted">{t('reg.lead')}</p></div></div>
  {#if !list}<div class="skeleton" style="height:120px"></div>
  {:else if !list.length}<div class="card empty"><span class="glyph"><Database size={22} /></span>{t('reg.lead')}</div>{/if}
</div>
