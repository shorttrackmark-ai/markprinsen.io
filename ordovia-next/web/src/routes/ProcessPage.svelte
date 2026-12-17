<script lang="ts">
  // One process, three tabs: Overview (the handbook page), Cases (its instances), Design (the builder, admins).
  import { route, session, rev } from '../lib/state.svelte';
  import { api } from '../lib/api';
  import { t } from '../lib/i18n.svelte';
  import PageTabs from '../lib/ui/PageTabs.svelte';
  import HandbookProcess from './HandbookProcess.svelte';
  import Cases from './Cases.svelte';
  import ProcessEditor from './ProcessEditor.svelte';

  let { params }: { params: { id: string } } = $props();
  const admin = !!session.user?.admin;
  let meta = $state<any>(admin ? null : { status: 'active', version: 1 });
  $effect(() => { rev.n; if (admin) api.get(`/admin/processes/${params.id}`).then(m => (meta = m)); });
  const wanted = $derived(route.path.endsWith('/cases') ? 'cases' : route.path.startsWith('/build/') ? 'design' : 'overview');
  const live = $derived(meta?.status === 'active' && meta?.version > 0);
  const tab = $derived(!live && admin ? 'design' : wanted);
  const tabs = $derived([
    ...(live ? [{ href: '#/handbook/' + params.id, label: t('tab.overview'), on: tab === 'overview' }, { href: '#/handbook/' + params.id + '/cases', label: t('tab.cases'), on: tab === 'cases' }] : []),
    ...(admin ? [{ href: '#/build/processes/' + params.id, label: t('tab.design'), on: tab === 'design' }] : []),
  ]);
</script>

{#if meta}
  <PageTabs kind="process" {tabs} />
  {#if tab === 'overview'}<HandbookProcess {params} />
  {:else if tab === 'cases'}<Cases processId={params.id} />
  {:else}<ProcessEditor {params} />{/if}
{:else}<div class="page"><div class="skeleton" style="height:320px"></div></div>{/if}
