<script lang="ts">
  // One class (register), two tabs: Items (its instances: the records) and Design (the class builder, admins).
  import { route, session, rev } from '../lib/state.svelte';
  import { api } from '../lib/api';
  import { t } from '../lib/i18n.svelte';
  import PageTabs from '../lib/ui/PageTabs.svelte';
  import Register from './Register.svelte';
  import FormEditor from './FormEditor.svelte';

  let { params }: { params: { id: string } } = $props();
  const admin = !!session.user?.admin;
  let meta = $state<any>(admin ? null : { status: 'active', version: 1, kind: 'register' });
  $effect(() => { rev.n; if (admin) api.get(`/admin/forms/${params.id}`).then(m => (meta = m)); });
  const live = $derived(meta?.status === 'active' && meta?.version > 0 && meta?.kind === 'register');
  const tab = $derived(!live && admin ? 'design' : route.path.startsWith('/build/') ? 'design' : 'items');
  const tabs = $derived([
    ...(live ? [{ href: '#/registers/' + params.id, label: t('tab.records'), on: tab === 'items' }] : []),
    ...(admin ? [{ href: '#/build/forms/' + params.id, label: t('tab.classdesign'), on: tab === 'design' }] : []),
  ]);
</script>

{#if meta}
  {#if tabs.length > 1}<PageTabs kind="class" {tabs} />{/if}
  {#if tab === 'items'}<Register {params} />{:else}<FormEditor {params} />{/if}
{:else}<div class="page"><div class="skeleton" style="height:320px"></div></div>{/if}
