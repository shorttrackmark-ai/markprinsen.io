<script lang="ts">
  // The form builder. Pick an element on the left (drag it, or tap it), drop it on the form in the middle, change it on the right.
  // The middle is the form as the person filling it in will see it. Used for a register and for the form inside a process step.
  import Sortable from 'sortablejs';
  import { Trash2, Type, AlignLeft, Hash, Euro, Calendar, Mail, Phone, ListChecks, CircleDot, ToggleLeft, User, Database, Calculator, Heading, Info, ScanLine, GripVertical, Eye, Pencil } from 'lucide-svelte';
  import { isLayout, type Field, type FieldType } from '$shared/model';
  import { toast } from '../state.svelte';
  import { t } from '../i18n.svelte';
  import FormView from './FormView.svelte';
  import RuleEditor from './RuleEditor.svelte';

  let { fields = $bindable(), dir, registers, versioned = false, extra = [] }: {
    fields: Field[]; dir: { roles: string[] }; registers: { id: number; name: string }[]; versioned?: boolean;
    /** fields from elsewhere in the process, available to rules and formulas */
    extra?: { key: string; label: string; type?: string; options?: string[] }[];
  } = $props();
  let sel = $state<number>(fields.length ? 0 : -1), previewKey = $state(0), keyTouched = $state(false), tryOpen = $state(false);

  const groups: { title: string; types: { type: FieldType; icon: any }[] }[] = [
    { title: 'fb.input', types: [{ type: 'text', icon: Type }, { type: 'textarea', icon: AlignLeft }, { type: 'number', icon: Hash }, { type: 'amount', icon: Euro }, { type: 'date', icon: Calendar }, { type: 'email', icon: Mail }, { type: 'phone', icon: Phone }] },
    { title: 'fb.choose', types: [{ type: 'choice', icon: CircleDot }, { type: 'multi', icon: ListChecks }, { type: 'yesno', icon: ToggleLeft }] },
    { title: 'fb.data', types: [{ type: 'person', icon: User }, { type: 'record', icon: Database }, { type: 'scan', icon: ScanLine }, { type: 'calc', icon: Calculator }] },
    { title: 'fb.layout', types: [{ type: 'section', icon: Heading }, { type: 'info', icon: Info }] },
  ];
  const iconOf = (ty: string) => groups.flatMap(g => g.types).find(x => x.type === ty)?.icon || Type;
  const field = $derived(sel >= 0 ? (fields[sel] as Field | undefined) : undefined);
  const others = $derived([...extra, ...fields.filter((f, i) => i !== sel && !isLayout(f)).map(f => ({ key: f.key, label: f.label, type: f.type, options: f.options }))]);

  function keyFrom(label: string) {
    const base = label.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^(\d)/, 'f_$1').slice(0, 30) || 'veld';
    let k = base, n = 2; while (fields.some(f => f.key === k)) k = `${base}_${n++}`;
    return k;
  }
  /** a new element, at a place (the end, or right after the chosen one when you tap) */
  function addAt(type: FieldType, at: number) {
    const label = t('ft.' + type);
    const f: Field = { key: keyFrom(label), label, type, required: false, ...(type === 'choice' || type === 'multi' ? { options: [t('fb.opt', { n: 1 }), t('fb.opt', { n: 2 })] } : {}), ...(type === 'info' ? { label: '', text: t('fb.infoText') } : {}) };
    if (type === 'info') f.key = keyFrom('info');
    fields.splice(at, 0, f); sel = at; keyTouched = false;
  }
  const tap = (type: FieldType) => addAt(type, sel >= 0 ? sel + 1 : fields.length);
  function reorder(from: number, to: number) { if (from === to) return; const [f] = fields.splice(from, 1); fields.splice(to, 0, f); sel = to; }
  function remove() { if (sel < 0) return; fields.splice(sel, 1); sel = Math.min(sel, fields.length - 1); }
  $effect(() => { sel; keyTouched = false; });
  const onLabel = (v: string) => { field!.label = v; if (!keyTouched && !versioned && field!.type !== 'info') field!.key = keyFrom(v); };

  let palEl = $state<HTMLElement>(), listEl = $state<HTMLElement>();
  $effect(() => {
    if (!palEl || !listEl) return;
    const pal = Sortable.create(palEl, { group: { name: 'form', pull: 'clone', put: false }, sort: false, animation: 150, draggable: '.tile', fallbackOnBody: true });
    const list = Sortable.create(listEl, {
      group: 'form', animation: 150, draggable: '.el', handle: '.grip', ghostClass: 'ghost', delay: 120, delayOnTouchOnly: true, fallbackOnBody: true,
      // Svelte owns the DOM: put it back the way it was, then change the data and let Svelte draw it
      onAdd(evt) { const type = (evt.item as HTMLElement).dataset.type as FieldType; evt.item.remove(); addAt(type, evt.newIndex ?? fields.length); },
      onUpdate(evt) { const { oldIndex, newIndex } = evt; evt.item.remove(); evt.from.insertBefore(evt.item, evt.from.children[oldIndex!] ?? null); reorder(oldIndex!, newIndex!); },
    });
    return () => { pal.destroy(); list.destroy(); };
  });
</script>

{#snippet mock(f: Field)}
  {#if f.type === 'section'}
    <h3 class="section-title">{f.label || '—'}</h3>
  {:else if f.type === 'info'}
    <div class="info">{#if f.label}<b>{f.label}</b>{/if}<p>{f.text || '—'}</p></div>
  {:else}
    {#if f.type === 'yesno'}
      <label class="check"><input type="checkbox" disabled /><span class="label">{f.label || '—'}</span></label>
    {:else}
      <span class="label">{f.label || '—'}{#if f.required}<span class="req">*</span>{/if}</span>
      {#if f.type === 'textarea'}<div class="input fake tall"></div>
      {:else if f.type === 'choice' && (f.options || []).length <= 4}<div class="choices">{#each f.options || [] as o}<span class="choice"><input type="radio" disabled />{o}</span>{/each}</div>
      {:else if f.type === 'multi'}<div class="choices">{#each f.options || [] as o}<span class="choice"><input type="checkbox" disabled />{o}</span>{/each}</div>
      {:else if f.type === 'calc'}<div class="input fake mono">= {f.formula || '…'}</div>
      {:else}<div class="input fake">{#if f.type === 'amount'}€ {:else if f.type === 'email'}naam@bedrijf.nl{:else if f.type === 'phone'}+31 6 …{:else if f.type === 'date'}dd-mm-jjjj{:else if f.type === 'person' || f.type === 'record' || f.type === 'choice'}—{:else if f.type === 'scan'}▥ scan{/if}</div>{/if}
    {/if}
    {#if f.help}<div class="help">{f.help}</div>{/if}
  {/if}
{/snippet}

<div class="fb">
  <aside class="pal" aria-label={t('b.addField')}>
    <span class="eyebrow">{t('b.addField')}</span>
    <div bind:this={palEl} class="tiles">
      {#each groups as g}
        <span class="gtitle">{t(g.title)}</span>
        {#each g.types as ty (ty.type)}<button type="button" class="tile" data-type={ty.type} onclick={() => tap(ty.type)} title={t('fb.tapHint')}><ty.icon size={16} /><span>{t('ft.' + ty.type)}</span></button>{/each}
      {/each}
    </div>
  </aside>

  <section class="stage" aria-label={t('b.fields')}>
    <div bind:this={listEl} class="list">
      {#each fields as f, i}
        <div class="el" class:on={i === sel} class:half={f.half && !isLayout(f)} role="button" tabindex="0" aria-label={f.label}
             onclick={() => (sel = i)} onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); sel = i; } }}>
          <span class="grip" aria-label={t('fb.move')} title={t('fb.move')}><GripVertical size={16} /></span>
          <div class="body">{@render mock(f)}</div>
          {#if f.showWhen || f.editWhen}<span class="rules">{#if f.showWhen}<Eye size={13} />{/if}{#if f.editWhen}<Pencil size={13} />{/if}</span>{/if}
        </div>
      {/each}
    </div>
    {#if !fields.length}<div class="drop">{t('fb.drop')}</div>{/if}
  </section>

  <aside class="props">
    {#if field}
      <div class="row"><h3 class="spacer"><svelte:component this={iconOf(field.type)} size={16} /> {t('ft.' + field.type)}</h3>
        <button class="icon-btn" onclick={remove} aria-label={t('b.field.delete')} title={t('b.field.delete')}><Trash2 size={16} /></button></div>
      <label class="field"><span class="label">{field.type === 'info' ? t('fb.infoTitle') : t('b.field.label')}</span><input class="input" value={field.label} oninput={(e) => onLabel(e.currentTarget.value)} /></label>
      {#if field.type === 'info'}
        <label class="field"><span class="label">{t('fb.infoBody')}</span><textarea class="input" rows="4" bind:value={field.text}></textarea></label>
      {/if}
      {#if !isLayout(field)}
        <div class="row" style="--gap:18px">
          {#if field.type !== 'calc'}<label class="check"><input type="checkbox" bind:checked={field.required} />{t('b.field.required')}</label>{/if}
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
        {#if field.type === 'number' || field.type === 'amount' || field.type === 'text' || field.type === 'textarea'}
          <div class="row two"><label class="field"><span class="label">{t('b.field.min')}</span><input class="input" type="number" value={field.min ?? ''} oninput={(e) => (field!.min = e.currentTarget.value === '' ? null : Number(e.currentTarget.value))} /></label>
            <label class="field"><span class="label">{t('b.field.max')}</span><input class="input" type="number" value={field.max ?? ''} oninput={(e) => (field!.max = e.currentTarget.value === '' ? null : Number(e.currentTarget.value))} /></label></div>
        {/if}
        <label class="field"><span class="label">{t('b.field.help')}</span><input class="input" bind:value={field.help} /></label>
      {/if}
      <details open={!!field.showWhen}><summary>{t('b.field.showWhen')}</summary><RuleEditor bind:cond={field.showWhen} fields={others} /></details>
      {#if !isLayout(field) && field.type !== 'calc'}
        <details open={!!field.editWhen}><summary>{t('b.field.editWhen')}</summary><p class="help" style="margin:0 0 8px">{t('b.field.editWhenHelp')}</p><RuleEditor bind:cond={field.editWhen} fields={others} /></details>
        <details open={!!field.rule}><summary>{t('b.field.rule')}</summary>
          <RuleEditor bind:cond={field.rule} fields={[{ key: field.key, label: field.label, type: field.type, options: field.options }, ...others]} />
          <label class="field" style="margin-top:8px"><span class="label">{t('b.field.ruleMsg')}</span><input class="input" bind:value={field.ruleMessage} /></label></details>
      {/if}
      {#if field.type !== 'info' && field.type !== 'section'}
        <details><summary>{t('b.field.advanced')}</summary>
          <label class="field"><span class="label">{t('b.field.key')}</span><input class="input mono" value={field.key} oninput={(e) => { keyTouched = true; field!.key = e.currentTarget.value; }} /></label></details>
      {/if}
    {:else}
      <div class="empty">{t('fb.pick')}</div>
    {/if}
  </aside>
</div>

<div class="try">
  <button class="btn ghost sm" onclick={() => { tryOpen = !tryOpen; previewKey++; }}>{tryOpen ? t('fb.tryClose') : t('fb.try')}</button>
  {#if tryOpen}
    {#key previewKey + JSON.stringify(fields)}
      <div class="card pad"><FormView {fields} onsubmit={() => toast(t('b.ready'))}>{#snippet actions()}<button class="btn primary">{t('start.submit')}</button>{/snippet}</FormView></div>
    {/key}
  {/if}
</div>

<style>
  .fb { display: grid; grid-template-columns: 190px minmax(0, 1fr) 320px; gap: 18px; align-items: start; }
  .pal { position: sticky; top: 0; display: flex; flex-direction: column; gap: 8px; }
  .tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 6px; }
  .gtitle { grid-column: 1 / -1; font-size: 11.5px; font-weight: 640; letter-spacing: .06em; text-transform: uppercase; color: var(--muted); margin-top: 8px; }
  .tile { display: flex; align-items: center; gap: 7px; padding: 8px 9px; border: 1px solid var(--line); border-radius: 4px; background: var(--surface); color: var(--ink-2); font: 520 12.5px var(--font); cursor: grab; text-align: left; touch-action: manipulation; }
  .tile:hover { border-color: var(--accent); color: var(--accent-strong); }
  .tile span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .stage { min-height: 320px; background: var(--surface-2); border: 1px dashed var(--line-strong); border-radius: 6px; padding: 18px; position: relative; }
  .list { display: grid; grid-template-columns: 1fr 1fr; gap: 14px 14px; align-content: start; min-height: 120px; }
  .el { grid-column: span 2; position: relative; display: flex; gap: 8px; align-items: flex-start; padding: 12px 12px 12px 6px; background: var(--surface); border: 1px solid transparent; border-radius: 6px; cursor: pointer; }
  .el.half { grid-column: span 1; }
  .el:hover { border-color: var(--line-strong); } .el.on { border-color: var(--accent); box-shadow: 0 0 0 2px var(--accent-soft); }
  .el.ghost, :global(.ghost) { opacity: .45; }
  .grip { color: var(--faint, var(--muted)); cursor: grab; padding: 2px 0; touch-action: none; flex: none; }
  .body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; pointer-events: none; }
  .rules { position: absolute; right: 8px; top: 8px; display: inline-flex; gap: 4px; color: var(--accent-strong); }
  .fake { min-height: 38px; color: var(--muted); display: flex; align-items: center; background: var(--surface-2); } .fake.tall { min-height: 76px; align-items: flex-start; } .mono { font-family: ui-monospace, monospace; font-size: 13px; }
  .drop { position: absolute; inset: 0; display: grid; place-items: center; color: var(--muted); pointer-events: none; text-align: center; padding: 24px; }
  .info { padding: 10px 14px; border-left: 3px solid var(--accent); background: var(--accent-soft); border-radius: 0 4px 4px 0; } .info p { margin: 4px 0 0; white-space: pre-line; }
  .section-title { margin: 4px 0 0; padding-bottom: 6px; border-bottom: 1px solid var(--line); }
  .props { display: flex; flex-direction: column; gap: 14px; position: sticky; top: 0; max-height: 100vh; overflow-y: auto; padding-right: 2px; }
  .props h3 { display: flex; align-items: center; gap: 8px; }
  .two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  details summary { cursor: pointer; font-weight: 580; font-size: 13.5px; padding: 4px 0; }
  details[open] summary { margin-bottom: 8px; }
  .empty { color: var(--muted); padding: 16px 0; }
  .try { margin-top: 18px; display: flex; flex-direction: column; gap: 12px; }
  @media (max-width: 1000px) { .fb { grid-template-columns: 1fr; } .pal, .props { position: static; max-height: none; } .tiles { grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); } }
</style>
