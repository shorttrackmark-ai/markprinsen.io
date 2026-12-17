<script lang="ts">
  // The class builder: a free class (a register such as Machine, Supplier, Customer) with its own fields.
  import { tick } from 'svelte';
  import { formProblems } from '$shared/logic';
  import { allFolders } from '../lib/folders';
  import { api, ApiError } from '../lib/api';
  import { toast, rev } from '../lib/state.svelte';
  import { t } from '../lib/i18n.svelte';
  import DefShell from '../lib/ui/DefShell.svelte';
  import FieldsEditor from '../lib/ui/FieldsEditor.svelte';
  import UsedBy from '../lib/ui/UsedBy.svelte';

  let { params }: { params: { id: string } } = $props();
  let def = $state<any>(null), dir = $state<any>({ people: [], departments: [], roles: [] }), registers = $state<any[]>([]);
  let saving = $state(false), saved = $state('');
  let folders = $state<string[]>([]);
  Promise.all([api.get('/admin/forms'), api.get('/admin/processes')]).then(([a, b]) => (folders = allFolders([...a, ...b])));
  const load = async () => { def = await api.get(`/admin/forms/${params.id}`); def.fields ||= []; await tick(); saved = snapshot(); };
  load();
  api.get('/directory').then(d => (dir = d));
  api.get('/admin/forms').then(fs => (registers = fs.filter((f: any) => f.kind === 'register' && String(f.id) !== params.id)));

  const snapshot = () => JSON.stringify({ n: def?.name, d: def?.description, o: def?.owner, dep: def?.department, r: def?.review_at, fo: def?.folder, tg: def?.tags, k: def?.kind, f: def?.fields });
  const dirty = $derived(!!def && snapshot() !== saved);
  const problems = $derived(def ? formProblems({ kind: def.kind, fields: def.fields }) : []);

  async function save() {
    saving = true;
    try { await api.put(`/admin/forms/${params.id}`, def); saved = snapshot(); toast(t('b.saved')); }
    catch (e) { toast(t('err.' + (e as ApiError).code), 'danger'); } finally { saving = false; }
  }
  async function publish(note: string) {
    await save();
    try { const r = await api.post(`/admin/forms/${params.id}/publish`, { note }); toast(t('b.published', { v: r.version })); rev.n++; await load(); }
    catch (e) { toast((e as ApiError).problems?.[0] || t('err.server'), 'danger'); }
  }
  async function archive() { await api.post(`/admin/forms/${params.id}/archive`); rev.n++; await load(); }
</script>

{#if !def}<div class="page"><div class="skeleton" style="height:320px"></div></div>
{:else}
<DefShell {folders} roles={dir.roles || []} bind:def kind="form" people={dir.people} departments={dir.departments} {problems} {saving} {dirty} onsave={save} onpublish={publish} onarchive={archive}>
  {#if def.kind === 'register' && def.version}<UsedBy id={params.id} warn />{/if}
  <FieldsEditor bind:fields={def.fields} {dir} {registers} versioned={!!def.version} />
</DefShell>
{/if}
