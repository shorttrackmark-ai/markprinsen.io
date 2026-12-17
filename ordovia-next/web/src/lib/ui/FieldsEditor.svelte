<script lang="ts">
  // The form builder: a list of fields, the properties of the chosen field, and a live preview.
  // Used for a register's class and for the form inside a process step.
  import { Plus, ArrowUp, ArrowDown, Trash2, Type, AlignLeft, Hash, Calendar, ListChecks, CircleDot, ToggleLeft, User, Database, Calculator, Heading, ScanLine } from 'lucide-svelte';
  import type { Field, FieldType } from '$shared/model';
  import { toast } from '../state.svelte';
  import { t } from '../i18n.svelte';
  import FormView from './FormView.svelte';
  import RuleEditor from './RuleEditor.svelte';

  let { fields = $bindable(), dir, registers, versioned = false, extra = [] }: {
    fields: Field[]; dir: { roles: string[] }; registers: { id: number; name: string }[]; versioned?: boolean;
    /** fields from elsewhere in the process, available to rules and formulas */
    extra?: { key: string; label: string; type?: string; options?: string[] }[];
  } = $props();
  let sel = $state(0), previewKey = $state(0), keyTouched = $state(false);

  const types: { type: FieldType; icon: any }[] = [
    { type: 'text', icon: Type }, { type: 'textarea', icon: AlignLeft }, { type: 'number', icon: Hash }, { type: 'date', icon: Calendar },
    { type: 'choice', icon: CircleDot }, { type: 'multi', icon: ListChecks }, { type: 'yesno', icon: ToggleLeft }, { type: 'person', icon: User },
    { type: 'record', icon: Database }, { type: 'calc', icon: Calculator }, { type: 'scan', icon: ScanLine }, { type: 'section', icon: Heading },
  ];
  const iconOf = (ty: string) => types.find(x => x.type === ty)?.icon || Type;
  const field = $derived(fields[sel] as Field | undefined);
  const others = $derived([...extra, ...fields.filter((f, i) => i !== sel && f.type !== 'section').map(f => ({ key: f.key, label: f.label, type: f.type, options: f.options }))]);

  function keyFrom(label: string) {
    const base = label.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^(\d)/, 'f_$1').slice(0, 30) || 'veld';
    let k = base, n = 2; while (fields.some((f, i) => f.key === k && i !== sel)) k = `${base}_${n++}`;
    return k;
  }
  function add(type: FieldType) {
    const label = t('ft.' + type);
    const f: Field = { key: '', label, type, required: false, ...(type === 'choice' || type === 'multi' ? { options: ['Optie 1', 'Optie 2'] } : {}) };
    fields.splice(fields.length ? sel + 1 : 0, 0, f); sel = Math.min(fields.length ? sel + 1 : 0, fields.length - 1); f.key = keyFrom(label); fields[sel] = f;
  }
  function move(d: number) { const j = sel + d; if (j < 0 || j >= fields.length) return; [fields[sel], fields[j]] = [fields[j], fields[sel]]; sel = j; }
  function remove() { fields.splice(sel, 1); sel = Math.max(0, sel - 1); }
  $effect(() => { sel; keyTouched = false; });
  const onLabel = (v: string) => { field!.label = v; if (!keyTouched && !versioned) field!.key = keyFrom(v); };
</script>

<div class="editor">
  <div class="card fields">
    <div class="fhead"><h3>{t('b.fields')}</h3></div>
    <ol class="flist">
      {#each fields as f, i}
        {@const Icon = iconOf(f.type)}
        <li><button class="fitem" class:on={i === sel} onclick={() => (sel = i)}><Icon size={15} /><span class="main"><span class="title">{f.label || '—'}</span><span class="sub">{t('ft.' + f.type)}{f.required ? ' · ' + t('b.field.required').toLowerCase() : ''}{f.showWhen ? ' · ⑂' : ''}</span></span></button></li>
      {/each}
    </ol>
    <div class="palette">
      <span class="eyebrow">{t('b.addField')}</span>
      <div class="types">{#each types as ty}<button class="type" onclick={() => add(ty.type)} title={t('ft.' + ty.type)}><ty.icon size={15} /><span>{t('ft.' + ty.type)}</span></button>{/each}</div>
    </div>
  </div>

  <div class="card pad props">
    {#if field}
      <div class="row"><h3 class="spacer">{t('ft.' + field.type)}</h3>
        <button class="icon-btn" onclick={() => move(-1)} aria-label="Up"><ArrowUp size={16} /></button><button class="icon-btn" onclick={() => move(1)} aria-label="Down"><ArrowDown size={16} /></button>
        <button class="icon-btn" onclick={remove} aria-label={t('b.field.delete')}><Trash2 size={16} /></button></div>
      <label class="field"><span class="label">{t('b.field.label')}</span><input class="input" value={field.label} oninput={(e) => onLabel(e.currentTarget.value)} /></label>
      {#if field.type !== 'section'}
        <div class="row" style="--gap:18px">
          <label class="check"><input type="checkbox" bind:checked={field.required} />{t('b.field.required')}</label>
          <label class="check"><input type="checkbox" bind:checked={field.half} />{t('b.field.half')}</label>
        </div>
        {#if field.type === 'choice' || field.type === 'multi'}
          <label class="field"><span class="label">{t('b.field.options')}</span><textarea class="input" rows="4" value={(field.options || []).join('\n')} oninput={(e) => (field!.options = e.currentTarget.value.split('\n').map(s => s.trim()).filter(Boolean))}></textarea></label>
        {/if}
        {#if field.type === 'calc'}
          <label class="field"><span class="label">{t('b.field.formula')}</span><input class="input mono" bind:value={field.formula} placeholder="qty * price" />
            <span class="help">{others.map(o => o.key).join(' · ')}</span></label>
        {/if}
        {#if field.type === 'person'}
          <label class="field"><span class="label">{t('b.field.role')}</span><select class="input" bind:value={field.role}><option value={null}>{t('b.everyone')}</option>{#each dir.roles as r}<option value={r}>{r}</option>{/each}</select></label>
        {/if}
        {#if field.type === 'record'}
          <label class="field"><span class="label">{t('b.field.register')}</span><select class="input" bind:value={field.recordForm}><option value={null}>—</option>{#each registers as r}<option value={r.id}>{r.name}</option>{/each}</select></label>
        {/if}
        {#if field.type === 'number' || field.type === 'text' || field.type === 'textarea'}
          <div class="row two"><label class="field"><span class="label">{t('b.field.min')}</span><input class="input" type="number" value={field.min ?? ''} oninput={(e) => (field!.min = e.currentTarget.value === '' ? null : Number(e.currentTarget.value))} /></label>
            <label class="field"><span class="label">{t('b.field.max')}</span><input class="input" type="number" value={field.max ?? ''} oninput={(e) => (field!.max = e.currentTarget.value === '' ? null : Number(e.currentTarget.value))} /></label></div>
        {/if}
        <label class="field"><span class="label">{t('b.field.help')}</span><input class="input" bind:value={field.help} /></label>
      {/if}
      <details open={!!field.showWhen}><summary>{t('b.field.showWhen')}</summary><RuleEditor bind:cond={field.showWhen} fields={others} /></details>
      {#if field.type !== 'section' && field.type !== 'calc'}
        <details open={!!field.rule}><summary>{t('b.field.rule')}</summary>
          <RuleEditor bind:cond={field.rule} fields={[{ key: field.key, label: field.label, type: field.type, options: field.options }, ...others]} />
          <label class="field" style="margin-top:8px"><span class="label">{t('b.field.ruleMsg')}</span><input class="input" bind:value={field.ruleMessage} /></label></details>
        <details><summary>{t('b.field.advanced')}</summary>
          <label class="field"><span class="label">{t('b.field.key')}</span><input class="input mono" value={field.key} oninput={(e) => { keyTouched = true; field!.key = e.currentTarget.value; }} /></label></details>
      {/if}
    {:else}
      <div class="empty">{t('b.addField')}</div>
    {/if}
  </div>
</div>

<div class="card pad preview">
  <div class="row"><span class="eyebrow spacer">{t('b.preview')}</span><button class="btn ghost sm" onclick={() => previewKey++}>↺</button></div>
  {#key previewKey + JSON.stringify(fields)}
    <FormView {fields} onsubmit={() => toast(t('b.ready'))}>{#snippet actions()}<button class="btn primary">{t('start.submit')}</button>{/snippet}</FormView>
  {/key}
</div>

<style>
  .editor { display: grid; grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.1fr); gap: 16px; align-items: start; }
  .fields { display: flex; flex-direction: column; }
  .fhead { padding: 14px 16px 8px; }
  .flist { list-style: none; margin: 0; padding: 0 8px; display: flex; flex-direction: column; gap: 2px; }
  .fitem { display: flex; align-items: center; gap: 10px; width: 100%; padding: 8px 10px; border: 1px solid transparent; border-radius: 4px; background: none; color: var(--muted); font: inherit; text-align: left; cursor: pointer; }
  .fitem:hover { background: var(--surface-2); }
  .fitem.on { background: var(--accent-soft); border-color: var(--accent); color: var(--accent-strong); }
  .fitem .main { min-width: 0; display: flex; flex-direction: column; }
  .fitem .title { color: var(--ink); font-weight: 560; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .fitem .sub { font-size: 12px; }
  .palette { padding: 14px 16px 16px; border-top: 1px solid var(--line); margin-top: 10px; display: flex; flex-direction: column; gap: 8px; }
  .types { display: grid; grid-template-columns: repeat(auto-fill, minmax(118px, 1fr)); gap: 6px; }
  .type { display: flex; align-items: center; gap: 7px; padding: 7px 9px; border: 1px solid var(--line); border-radius: 4px; background: var(--surface); color: var(--ink-2); font: 520 12.5px var(--font); cursor: pointer; }
  .type:hover { border-color: var(--accent); color: var(--accent-strong); }
  .props { display: flex; flex-direction: column; gap: 14px; }
  .two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  details summary { cursor: pointer; font-weight: 580; font-size: 13.5px; padding: 4px 0; }
  details[open] summary { margin-bottom: 8px; }
  .preview { display: flex; flex-direction: column; gap: 14px; margin-top: 16px; }
  @media (max-width: 760px) { .editor { grid-template-columns: 1fr; } }
</style>
