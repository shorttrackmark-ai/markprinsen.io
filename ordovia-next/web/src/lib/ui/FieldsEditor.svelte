<script lang="ts">
  // The form builder. Pick an element on the left (drag it, or tap it), drop it on the form in the middle, change it on the right.
  // The middle is the form as the person filling it in will see it. Used for a register and for the form inside a process step.
  // Keys: Delete removes, Ctrl+Z / Ctrl+Y undo and redo, Ctrl+D duplicates, Ctrl+C / X / V copy, cut and paste, Alt+arrows move, arrows choose, Esc lets go.
  import Sortable from 'sortablejs';
  import { Trash2, Copy, Type, AlignLeft, Hash, Euro, Calendar, Clock, CalendarClock, Mail, Phone, Link2, SlidersHorizontal, Star, Palette, ListChecks, CircleDot, ChevronDown, ToggleLeft, ToggleRight, CheckSquare, User, Users, Database, DatabaseZap, Calculator, Heading, Info, ScanLine, Paperclip, Camera, PenLine, FileText, Image as ImageIcon, ExternalLink, BookOpen, Table2, GripVertical, Eye, Pencil, Undo2, Redo2 } from 'lucide-svelte';
  import { isLayout, isFile, type Field, type FieldType } from '$shared/model';
  import { api, uploadFile, fileUrl } from '../api';
  import { toast } from '../state.svelte';
  import { t } from '../i18n.svelte';
  import { useHistory, typing } from '../history.svelte';
  import FormView from './FormView.svelte';
  import RuleEditor from './RuleEditor.svelte';
  import RichEditor from './RichEditor.svelte';
  import ContentBlock from './ContentBlock.svelte';

  import type { Snippet } from 'svelte';
  let { fields = $bindable(), dir, registers, versioned = false, extra = [], head, idle, idleLabel = '', fill = false }: {
    fields: Field[]; dir: { roles: string[] }; registers: { id: number; name: string }[]; versioned?: boolean;
    /** inside the process editor: the diagram above the form, the step settings in the right column, and the whole screen used */
    head?: Snippet; idle?: Snippet; idleLabel?: string; fill?: boolean;
    /** fields from elsewhere in the process, available to rules and formulas */
    extra?: { key: string; label: string; type?: string; options?: string[] }[];
  } = $props();
  let sel = $state<number>(idle || !fields.length ? -1 : 0), previewKey = $state(0), keyTouched = $state(false), tryOpen = $state(false), clip = $state<Field | null>(null);

  type Tile = { id: string; type: FieldType; icon: any; label?: string; preset?: Partial<Field> };
  const groups: { title: string; tiles: Tile[] }[] = [
    { title: 'fb.input', tiles: [{ id: 'text', type: 'text', icon: Type }, { id: 'textarea', type: 'textarea', icon: AlignLeft }, { id: 'number', type: 'number', icon: Hash }, { id: 'amount', type: 'amount', icon: Euro },
      { id: 'email', type: 'email', icon: Mail }, { id: 'phone', type: 'phone', icon: Phone }, { id: 'url', type: 'url', icon: Link2 }, { id: 'slider', type: 'slider', icon: SlidersHorizontal }, { id: 'rating', type: 'rating', icon: Star }, { id: 'color', type: 'color', icon: Palette }] },
    { title: 'fb.when', tiles: [{ id: 'date', type: 'date', icon: Calendar }, { id: 'time', type: 'time', icon: Clock }, { id: 'datetime', type: 'datetime', icon: CalendarClock }] },
    { title: 'fb.choose', tiles: [{ id: 'radio', type: 'choice', icon: CircleDot, label: 'ft.radio', preset: { display: 'radio' } }, { id: 'dropdown', type: 'choice', icon: ChevronDown, label: 'ft.dropdown', preset: { display: 'dropdown' } },
      { id: 'multi', type: 'multi', icon: ListChecks, label: 'ft.multi' }, { id: 'multidd', type: 'multi', icon: ListChecks, label: 'ft.multidd', preset: { display: 'dropdown' } },
      { id: 'yesno', type: 'yesno', icon: CheckSquare }, { id: 'switch', type: 'yesno', icon: ToggleRight, label: 'ft.switch', preset: { display: 'switch' } }] },
    { title: 'fb.data', tiles: [{ id: 'person', type: 'person', icon: User }, { id: 'persons', type: 'person', icon: Users, label: 'ft.persons', preset: { multiple: true } },
      { id: 'record', type: 'record', icon: Database }, { id: 'records', type: 'record', icon: DatabaseZap, label: 'ft.records', preset: { multiple: true } },
      { id: 'scan', type: 'scan', icon: ScanLine }, { id: 'calc', type: 'calc', icon: Calculator }] },
    { title: 'fb.files', tiles: [{ id: 'file', type: 'file', icon: Paperclip }, { id: 'photo', type: 'photo', icon: Camera }, { id: 'signature', type: 'signature', icon: PenLine }] },
    { title: 'fb.layout', tiles: [{ id: 'section', type: 'section', icon: Heading }, { id: 'info', type: 'info', icon: Info }, { id: 'richtext', type: 'richtext', icon: FileText }, { id: 'image', type: 'image', icon: ImageIcon },
      { id: 'link', type: 'link', icon: ExternalLink }, { id: 'definition', type: 'definition', icon: BookOpen }, { id: 'registerlist', type: 'registerlist', icon: Table2 }] },
  ];
  const tileOf = (f: Field) => groups.flatMap(g => g.tiles).find(x => x.type === f.type && Object.entries(x.preset || {}).every(([k, v]) => (f as never)[k] === v)) || groups.flatMap(g => g.tiles).find(x => x.type === f.type);
  const iconOf = (f: Field) => tileOf(f)?.icon || Type;
  const nameOf = (f: Field) => t(tileOf(f)?.label || 'ft.' + f.type);
  const field = $derived(sel >= 0 ? (fields[sel] as Field | undefined) : undefined);
  const others = $derived([...extra, ...fields.filter((f, i) => i !== sel && !isLayout(f)).map(f => ({ key: f.key, label: f.label, type: f.type, options: f.options }))]);

  function keyFrom(label: string) {
    const base = label.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^(\d)/, 'f_$1').slice(0, 30) || 'veld';
    let k = base, n = 2; while (fields.some(f => f.key === k)) k = `${base}_${n++}`;
    return k;
  }
  /** a new element, at a place (the end, or right after the chosen one when you tap) */
  function addAt(tile: Tile, at: number) {
    const type = tile.type, label = t(tile.label || 'ft.' + type), content = isLayout({ type }) && type !== 'section';
    const f: Field = { key: keyFrom(content ? type : label), label: content ? '' : label, type, required: false, ...(tile.preset || {}),
      ...(type === 'choice' || type === 'multi' ? { options: [t('fb.opt', { n: 1 }), t('fb.opt', { n: 2 })] } : {}),
      ...(type === 'info' ? { text: t('fb.infoText') } : {}), ...(type === 'link' ? { label: t('ft.link'), url: 'https://' } : {}), ...(type === 'image' ? { width: 100 } : {}) };
    if (type === 'section') f.label = label;
    fields.splice(at, 0, f); sel = at; keyTouched = false;
  }
  const tap = (tile: Tile) => addAt(tile, sel >= 0 ? sel + 1 : fields.length);
  function reorder(from: number, to: number) { if (from === to || to < 0 || to >= fields.length) return; const [f] = fields.splice(from, 1); fields.splice(to, 0, f); sel = to; }
  function remove() { if (sel < 0) return; fields.splice(sel, 1); sel = Math.min(sel, fields.length - 1); }
  function copyOf(f: Field): Field { const c = JSON.parse(JSON.stringify(f)) as Field; c.key = keyFrom(c.key.replace(/_\d+$/, '')); if (c.label && !isLayout(c)) c.label += ' ' + t('fb.copy'); return c; }
  function duplicate() { if (!field) return; fields.splice(sel + 1, 0, copyOf(field)); sel++; }
  $effect(() => { sel; keyTouched = false; });
  const onLabel = (v: string) => { field!.label = v; if (!keyTouched && !versioned && !isLayout(field!)) field!.key = keyFrom(v); };

  // undo and redo
  const hist = useHistory(() => JSON.stringify(fields), (s) => { fields = JSON.parse(s); sel = Math.min(sel, fields.length - 1); });

  function keys(e: KeyboardEvent) {
    const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    if (mod && k === 'z' && !typing(e)) { e.preventDefault(); e.shiftKey ? hist.redo() : hist.undo(); return; }
    if (mod && k === 'y' && !typing(e)) { e.preventDefault(); hist.redo(); return; }
    if (typing(e)) { if (e.key === 'Escape') (e.target as HTMLElement).blur(); return; }
    if (mod && k === 'd') { e.preventDefault(); duplicate(); }
    else if (mod && k === 'c' && field) { e.preventDefault(); clip = JSON.parse(JSON.stringify(field)); toast(t('fb.copied')); }
    else if (mod && k === 'x' && field) { e.preventDefault(); clip = JSON.parse(JSON.stringify(field)); remove(); }
    else if (mod && k === 'v' && clip) { e.preventDefault(); fields.splice(sel + 1, 0, copyOf(clip)); sel++; }
    else if (e.key === 'Delete' || e.key === 'Backspace') { if (field) { e.preventDefault(); remove(); } }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const d = e.key === 'ArrowDown' ? 1 : -1; if (e.altKey || mod) reorder(sel, sel + d); else sel = Math.max(0, Math.min(fields.length - 1, (sel < 0 ? (d > 0 ? -1 : fields.length) : sel) + d)); }
    else if (e.key === 'Escape') sel = -1;
    else if (e.key === 'Enter' && field) { e.preventDefault(); document.querySelector<HTMLInputElement>('.props input.input')?.focus(); }
  }

  let palEl = $state<HTMLElement>(), listEl = $state<HTMLElement>();
  $effect(() => {
    if (!palEl || !listEl) return;
    const pal = Sortable.create(palEl, { group: { name: 'form', pull: 'clone', put: false }, sort: false, animation: 150, draggable: '.tile', fallbackOnBody: true });
    const list = Sortable.create(listEl, {
      group: 'form', animation: 150, draggable: '.el', handle: '.grip', ghostClass: 'sort-ghost', delay: 120, delayOnTouchOnly: true, fallbackOnBody: true,
      // Svelte owns the DOM: put it back the way it was, then change the data and let Svelte draw it
      onAdd(evt) { const tile = groups.flatMap(g => g.tiles).find(x => x.id === (evt.item as HTMLElement).dataset.tile)!; evt.item.remove(); addAt(tile, evt.newIndex ?? fields.length); },
      onUpdate(evt) { const { oldIndex, newIndex } = evt; evt.item.remove(); evt.from.insertBefore(evt.item, evt.from.children[oldIndex!] ?? null); reorder(oldIndex!, newIndex!); },
    });
    return () => { pal.destroy(); list.destroy(); };
  });

  // what the content elements need to know about registers: their fields and items
  type RegInfo = { fields: Field[]; items: { id: number; name: string }[] };
  let regs = $state<Record<number, RegInfo>>({});
  $effect(() => {
    const id = field && (field.type === 'definition' || field.type === 'registerlist') ? field.recordForm : null;
    if (!id || regs[id]) return;
    api.get<{ fields: Field[]; records: { id: number; data: string | Record<string, unknown> }[] }>('/registers/' + id).then(r => {
      const first = r.fields.find(x => !isLayout(x) && x.type !== 'calc')?.key;
      regs[id] = { fields: r.fields.filter(x => !isLayout(x) && x.type !== 'calc'), items: r.records.map(x => { const d = typeof x.data === 'string' ? JSON.parse(x.data) : x.data; return { id: x.id, name: String(first ? d[first] ?? '#' + x.id : '#' + x.id) }; }) };
    }).catch(() => {});
  });
  async function pickImage(files: FileList | null) {
    const f = files?.[0]; if (!f || !field) return;
    try { const r = await uploadFile(f, f.name); field.src = r.id; field.url = ''; if (!field.alt) field.alt = f.name.replace(/\.\w+$/, ''); } catch { toast(t('file.failed'), 'danger'); }
  }
  const toggleCol = (k: string, on: boolean) => { const cur = field!.columns || []; field!.columns = on ? [...cur, k] : cur.filter(x => x !== k); };
</script>

<svelte:window onkeydown={keys} />

{#snippet mock(f: Field, i: number)}
  {#if f.type === 'richtext'}
    {#if i === sel}<div class="live"><RichEditor bind:doc={f.doc} /></div>{:else}<ContentBlock field={f} />{#if !f.doc}<div class="input fake tall">{t('fb.richEmpty')}</div>{/if}{/if}
  {:else if f.type === 'image' && !f.src && !f.url}
    <div class="input fake tall"><ImageIcon size={18} />&nbsp;{t('fb.imageEmpty')}</div>
  {:else if f.type === 'definition' && !f.recordForm}
    <div class="input fake"><BookOpen size={16} />&nbsp;{t('fb.defEmpty')}</div>
  {:else if isLayout(f)}
    <ContentBlock field={f} />
  {:else}
    {#if f.type === 'yesno'}
      <label class="check"><input type="checkbox" disabled /><span class="label">{f.label || '—'}</span></label>
    {:else}
      <span class="label">{f.label || '—'}{#if f.required}<span class="req">*</span>{/if}</span>
      {#if f.type === 'textarea'}<div class="input fake tall"></div>
      {:else if f.type === 'choice' && (f.display === 'dropdown' || (f.display !== 'radio' && (f.options || []).length > 4))}<div class="input fake">— <ChevronDown size={14} /></div>
      {:else if f.type === 'choice'}<div class="choices">{#each f.options || [] as o}<span class="choice"><input type="radio" disabled />{o}</span>{/each}</div>
      {:else if f.type === 'multi' && f.display === 'dropdown'}<div class="input fake">— <ChevronDown size={14} /></div>
      {:else if f.type === 'multi'}<div class="choices">{#each f.options || [] as o}<span class="choice"><input type="checkbox" disabled />{o}</span>{/each}</div>
      {:else if (f.type === 'record' || f.type === 'person') && f.multiple}<div class="input fake">{f.display === 'dropdown' ? '— ▾' : '☐ ☐ ☐ …'}</div>
      {:else if f.type === 'calc'}<div class="input fake mono">= {f.formula || '…'}</div>
      {:else if f.type === 'slider'}<div class="input fake">━━━●━━━━</div>
      {:else if f.type === 'rating'}<div class="input fake">{'★'.repeat(f.max ?? 5)}</div>
      {:else if f.type === 'color'}<div class="input fake">■ #000000</div>
      {:else if f.type === 'file'}<div class="input fake"><Paperclip size={15} />&nbsp;{t('file.choose')}</div>
      {:else if f.type === 'photo'}<div class="input fake"><Camera size={15} />&nbsp;{t('file.takePhoto')}</div>
      {:else if f.type === 'signature'}<div class="input fake tall"><PenLine size={15} />&nbsp;{t('file.signHere')}</div>
      {:else}<div class="input fake">{#if f.placeholder}{f.placeholder}{:else if f.type === 'amount'}€ {:else if f.type === 'email'}naam@bedrijf.nl{:else if f.type === 'phone'}+31 6 …{:else if f.type === 'url'}https://{:else if f.type === 'date'}dd-mm-jjjj{:else if f.type === 'time'}uu:mm{:else if f.type === 'datetime'}dd-mm-jjjj uu:mm{:else if f.type === 'person' || f.type === 'record'}—{:else if f.type === 'scan'}▥ scan{/if}</div>{/if}
    {/if}
    {#if f.help}<div class="help">{f.help}</div>{/if}
  {/if}
{/snippet}

<div class="fb" class:fill>
  <aside class="pal" aria-label={t('b.addField')}>
    <span class="eyebrow">{t('b.addField')}</span>
    <div bind:this={palEl} class="tiles">
      {#each groups as g}
        <span class="gtitle">{t(g.title)}</span>
        {#each g.tiles as ty (ty.id)}<button type="button" class="tile" data-tile={ty.id} onclick={() => tap(ty)} title={t('fb.tapHint')}><ty.icon size={16} /><span>{t(ty.label || 'ft.' + ty.type)}</span></button>{/each}
      {/each}
    </div>
    <p class="keys">{t('fb.keys')}</p>
  </aside>

  <div class="mid">
  {#if head}{@render head()}{/if}
  <section class="stage" aria-label={t('b.fields')}>
    <div class="tools"><button class="icon-btn" onclick={() => hist.undo()} disabled={!hist.can.undo} aria-label={t('fb.undo')} title="{t('fb.undo')} (Ctrl+Z)"><Undo2 size={16} /></button><button class="icon-btn" onclick={() => hist.redo()} disabled={!hist.can.redo} aria-label={t('fb.redo')} title="{t('fb.redo')} (Ctrl+Y)"><Redo2 size={16} /></button></div>
    <div bind:this={listEl} class="list">
      {#each fields as f, i}
        <div class="el" class:on={i === sel} class:half={f.half && !(isLayout(f) && f.type !== 'image')} role="button" tabindex="0" aria-label={f.label || t('ft.' + f.type)}
             onclick={() => (sel = i)} onkeydown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) { e.preventDefault(); sel = i; } }}>
          <span class="grip" aria-label={t('fb.move')} title={t('fb.move')}><GripVertical size={16} /></span>
          <div class="body" class:live={f.type === 'richtext' && i === sel}>{@render mock(f, i)}</div>
          {#if f.showWhen || f.editWhen}<span class="rules">{#if f.showWhen}<Eye size={13} />{/if}{#if f.editWhen}<Pencil size={13} />{/if}</span>{/if}
        </div>
      {/each}
    </div>
    {#if !fields.length}<div class="drop">{t('fb.drop')}</div>{/if}
  </section>
  {@render tryIt()}
  </div>

  <aside class="props">
    {#if idle}<div class="seg ptabs"><button class:on={!field} onclick={() => (sel = -1)}>{idleLabel}</button><button class:on={!!field} disabled={!fields.length} onclick={() => { if (sel < 0) sel = 0; }}>{t('fb.fieldTab')}</button></div>{/if}
    {#if field}
      {@const Icon = iconOf(field)}
      <div class="row"><h3 class="spacer"><Icon size={16} /> {nameOf(field)}</h3>
        <button class="icon-btn" onclick={duplicate} aria-label={t('fb.duplicate')} title="{t('fb.duplicate')} (Ctrl+D)"><Copy size={16} /></button>
        <button class="icon-btn" onclick={remove} aria-label={t('b.field.delete')} title="{t('b.field.delete')} (Del)"><Trash2 size={16} /></button></div>

      {#if field.type !== 'richtext'}
        <label class="field"><span class="label">{field.type === 'info' || field.type === 'image' ? t('fb.caption') : field.type === 'link' ? t('fb.linkText') : t('b.field.label')}</span><input class="input" value={field.label} oninput={(e) => onLabel(e.currentTarget.value)} /></label>
      {/if}
      {#if field.type === 'info'}
        <label class="field"><span class="label">{t('fb.infoBody')}</span><textarea class="input" rows="4" bind:value={field.text}></textarea></label>
      {/if}
      {#if field.type === 'link'}
        <label class="field"><span class="label">{t('fb.address')}</span><input class="input" type="url" bind:value={field.url} placeholder="https://" /></label>
      {/if}
      {#if field.type === 'image'}
        <div class="field"><span class="label">{t('fb.picture')}</span>
          {#if field.src}<img class="pv" src={fileUrl(field.src)} alt="" />{:else if field.url}<img class="pv" src={field.url} alt="" />{/if}
          <label class="btn sm pick"><ImageIcon size={14} />{field.src || field.url ? t('fb.replace') : t('fb.upload')}<input type="file" accept="image/png,image/jpeg,image/gif,image/webp" hidden onchange={(e) => { pickImage(e.currentTarget.files); e.currentTarget.value = ''; }} /></label>
          <input class="input" type="url" placeholder={t('fb.orAddress')} value={field.src ? '' : field.url || ''} oninput={(e) => { field!.url = e.currentTarget.value; if (e.currentTarget.value) field!.src = null; }} /></div>
        <label class="field"><span class="label">{t('fb.alt')}</span><input class="input" bind:value={field.alt} /></label>
        <label class="field"><span class="label">{t('fb.width')}</span><select class="input" bind:value={field.width}>{#each [25, 50, 75, 100] as w}<option value={w}>{w}%</option>{/each}</select></label>
      {/if}
      {#if field.type === 'definition' || field.type === 'registerlist'}
        <label class="field"><span class="label">{t('b.field.register')}</span><select class="input" bind:value={field.recordForm} onchange={() => { field!.itemId = null; field!.columns = []; }}><option value={null}>—</option>{#each registers as r}<option value={r.id}>{r.name}</option>{/each}</select></label>
        {#if field.recordForm && regs[field.recordForm]}
          {#if field.type === 'definition'}
            <label class="field"><span class="label">{t('fb.item')}</span><select class="input" bind:value={field.itemId}><option value={null}>—</option>{#each regs[field.recordForm].items as it}<option value={it.id}>{it.name}</option>{/each}</select><span class="help">{t('fb.defHelp')}</span></label>
          {:else}
            <div class="field"><span class="label">{t('fb.columns')}</span><div class="choices">{#each regs[field.recordForm].fields as c}<label class="choice"><input type="checkbox" checked={(field.columns || []).includes(c.key)} onchange={(e) => toggleCol(c.key, e.currentTarget.checked)} />{c.label}</label>{/each}</div><span class="help">{t('fb.allColumns')}</span></div>
          {/if}
        {/if}
      {/if}
      {#if field.type === 'richtext'}<p class="help">{t('fb.richHelp')}</p>{/if}

      {#if !isLayout(field)}
        <div class="row" style="--gap:18px">
          {#if field.type !== 'calc'}<label class="check"><input type="checkbox" bind:checked={field.required} />{t('b.field.required')}</label>{/if}
          <label class="check"><input type="checkbox" bind:checked={field.half} />{t('b.field.half')}</label>
        </div>
        {#if field.type === 'choice' || field.type === 'multi'}
          <label class="field"><span class="label">{t('b.field.options')}</span><textarea class="input" rows="4" value={(field.options || []).join('\n')} oninput={(e) => (field!.options = e.currentTarget.value.split('\n').map(s => s.trim()).filter(Boolean))}></textarea></label>
        {/if}
        {#if field.type === 'choice'}
          <label class="field"><span class="label">{t('fb.show')}</span><select class="input" bind:value={field.display}><option value={undefined}>{t('fb.auto')}</option><option value="radio">{t('fb.asRadio')}</option><option value="dropdown">{t('fb.asDropdown')}</option></select></label>
        {/if}
        {#if field.type === 'multi' || ((field.type === 'record' || field.type === 'person') && field.multiple)}
          <label class="field"><span class="label">{t('fb.show')}</span><select class="input" bind:value={field.display}><option value={undefined}>{t('fb.asChecks')}</option><option value="dropdown">{t('fb.asDropdown')}</option></select></label>
        {/if}
        {#if field.type === 'yesno'}
          <label class="field"><span class="label">{t('fb.show')}</span><select class="input" bind:value={field.display}><option value={undefined}>{t('fb.asCheck')}</option><option value="switch">{t('fb.asSwitch')}</option></select></label>
        {/if}
        {#if field.type === 'record' || field.type === 'person'}
          <label class="check"><input type="checkbox" bind:checked={field.multiple} />{t('fb.multiple')}</label>
        {/if}
        {#if field.type === 'file'}
          <label class="check"><input type="checkbox" bind:checked={field.multiple} />{t('fb.multipleFiles')}</label>
          <label class="field"><span class="label">{t('fb.accept')}</span><input class="input mono" bind:value={field.accept} placeholder=".pdf,image/*" /><span class="help">{t('fb.acceptHelp')}</span></label>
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
        {#if ['number', 'amount', 'text', 'textarea', 'slider'].includes(field.type)}
          <div class="row two"><label class="field"><span class="label">{t('b.field.min')}</span><input class="input" type="number" value={field.min ?? ''} oninput={(e) => (field!.min = e.currentTarget.value === '' ? null : Number(e.currentTarget.value))} /></label>
            <label class="field"><span class="label">{t('b.field.max')}</span><input class="input" type="number" value={field.max ?? ''} oninput={(e) => (field!.max = e.currentTarget.value === '' ? null : Number(e.currentTarget.value))} /></label></div>
        {/if}
        {#if field.type === 'slider' || field.type === 'number'}
          <label class="field"><span class="label">{t('fb.step')}</span><input class="input" type="number" min="0" step="any" value={field.step ?? ''} oninput={(e) => (field!.step = e.currentTarget.value === '' ? null : Number(e.currentTarget.value))} /></label>
        {/if}
        {#if field.type === 'rating'}
          <label class="field"><span class="label">{t('fb.stars')}</span><input class="input" type="number" min="3" max="10" value={field.max ?? 5} oninput={(e) => (field!.max = Number(e.currentTarget.value) || 5)} /></label>
        {/if}
        {#if ['text', 'textarea', 'number', 'email', 'phone', 'url'].includes(field.type)}
          <label class="field"><span class="label">{t('fb.placeholder')}</span><input class="input" bind:value={field.placeholder} /></label>
        {/if}
        <label class="field"><span class="label">{t('b.field.help')}</span><input class="input" bind:value={field.help} /></label>
      {/if}
      <details open={!!field.showWhen}><summary>{t('b.field.showWhen')}</summary><RuleEditor bind:cond={field.showWhen} fields={others} /></details>
      {#if !isLayout(field) && field.type !== 'calc'}
        <details open={!!field.editWhen}><summary>{t('b.field.editWhen')}</summary><p class="help" style="margin:0 0 8px">{t('b.field.editWhenHelp')}</p><RuleEditor bind:cond={field.editWhen} fields={others} /></details>
        <details open={!!field.rule}><summary>{t('b.field.rule')}</summary>
          <RuleEditor bind:cond={field.rule} fields={[{ key: field.key, label: field.label, type: field.type, options: field.options }, ...others]} />
          <label class="field" style="margin-top:8px"><span class="label">{t('b.field.ruleMsg')}</span><input class="input" bind:value={field.ruleMessage} /></label></details>
        <details><summary>{t('b.field.advanced')}</summary>
          <label class="field"><span class="label">{t('b.field.key')}</span><input class="input mono" value={field.key} oninput={(e) => { keyTouched = true; field!.key = e.currentTarget.value; }} /></label></details>
      {/if}
    {:else if idle}
      {@render idle()}
    {:else}
      <div class="empty">{t('fb.pick')}</div>
    {/if}
  </aside>
</div>

{#snippet tryIt()}
<div class="try">
  <button class="btn ghost sm" onclick={() => { tryOpen = !tryOpen; previewKey++; }}>{tryOpen ? t('fb.tryClose') : t('fb.try')}</button>
  {#if tryOpen}
    {#key previewKey + JSON.stringify(fields)}
      <div class="card pad"><FormView {fields} onsubmit={() => toast(t('b.ready'))}>{#snippet actions()}<button class="btn primary">{t('start.submit')}</button>{/snippet}</FormView></div>
    {/key}
  {/if}
</div>
{/snippet}

<style>
  .fb { display: grid; grid-template-columns: 190px minmax(0, 1fr) 320px; gap: 18px; align-items: start; }
  .pal { position: sticky; top: 0; display: flex; flex-direction: column; gap: 8px; max-height: calc(100vh - 80px); overflow-y: auto; }
  .tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 6px; }
  .gtitle { grid-column: 1 / -1; font-size: 11.5px; font-weight: 640; letter-spacing: .06em; text-transform: uppercase; color: var(--muted); margin-top: 8px; }
  .tile { display: flex; align-items: center; gap: 7px; padding: 8px 9px; border: 1px solid var(--line); border-radius: 4px; background: var(--surface); color: var(--ink-2); font: 520 12.5px var(--font); cursor: grab; text-align: left; touch-action: manipulation; }
  .tile:hover { border-color: var(--accent); color: var(--accent-strong); }
  .tile span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .keys { font-size: 11.5px; color: var(--muted); line-height: 1.5; margin: 10px 0 0; }
  .stage { min-height: 320px; background: var(--surface-2); border: 1px dashed var(--line-strong); border-radius: 6px; padding: 18px; position: relative; }
  .tools { position: absolute; right: 8px; top: 6px; display: flex; gap: 2px; z-index: 2; }
  .list { display: grid; grid-template-columns: 1fr 1fr; gap: 14px 14px; align-content: start; min-height: 120px; padding-top: 14px; }
  .el { grid-column: span 2; position: relative; display: flex; gap: 8px; align-items: flex-start; padding: 12px 12px 12px 6px; background: var(--surface); border: 1px solid transparent; border-radius: 6px; cursor: pointer; }
  .el.half { grid-column: span 1; }
  .el:hover { border-color: var(--line-strong); } .el.on { border-color: var(--accent); box-shadow: 0 0 0 2px var(--accent-soft); }
  :global(.sort-ghost) { opacity: .45; }
  .grip { color: var(--faint, var(--muted)); cursor: grab; padding: 2px 0; touch-action: none; flex: none; }
  .body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; pointer-events: none; }
  .body.live { pointer-events: auto; }
  .rules { position: absolute; right: 8px; top: 8px; display: inline-flex; gap: 4px; color: var(--accent-strong); }
  .fake { min-height: 38px; color: var(--muted); display: flex; align-items: center; background: var(--surface-2); } .fake.tall { min-height: 76px; align-items: flex-start; padding-top: 10px; } .mono { font-family: ui-monospace, monospace; font-size: 13px; }
  .drop { position: absolute; inset: 0; display: grid; place-items: center; color: var(--muted); pointer-events: none; text-align: center; padding: 24px; }
  .props { display: flex; flex-direction: column; gap: 14px; position: sticky; top: 0; max-height: calc(100vh - 80px); overflow-y: auto; padding-right: 2px; }
  .props h3 { display: flex; align-items: center; gap: 8px; }
  .pv { max-width: 100%; max-height: 120px; object-fit: contain; border: 1px solid var(--line); border-radius: 4px; background: var(--surface-2); }
  .pick { cursor: pointer; align-self: flex-start; }
  .two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  details summary { cursor: pointer; font-weight: 580; font-size: 13.5px; padding: 4px 0; }
  details[open] summary { margin-bottom: 8px; }
  .empty { color: var(--muted); padding: 16px 0; }
  .mid { min-width: 0; display: flex; flex-direction: column; gap: 14px; }
  .ptabs { align-self: stretch; } .ptabs button { flex: 1; }
  .fb.fill { height: 100%; padding: 14px 16px 0; grid-template-rows: minmax(0, 1fr); }
  .fill .mid > * { flex: none; }
  .fill .pal, .fill .props, .fill .mid { position: static; max-height: none; height: 100%; overflow-y: auto; padding-bottom: 24px; }
  .try { margin-top: 4px; display: flex; flex-direction: column; gap: 12px; }
  @media (max-width: 1000px) { .fb { grid-template-columns: 1fr; } .fb.fill { height: auto; } .fill .mid { order: 1; } .fill .props { order: 2; } .fill .pal { order: 3; } .fill .pal, .fill .props, .fill .mid { height: auto; overflow: visible; } .pal, .props { position: static; max-height: none; } .tiles { grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); } }
</style>
