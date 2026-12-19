<script lang="ts">
  import type { Snippet } from 'svelte';
  import { isLayout, isFile, type Field } from '$shared/model';
  import { compute, validate } from '$shared/logic';
  import { fillFromCode } from '$shared/codes';
  import { toast } from '../state.svelte';
  import { ScanLine, Star } from 'lucide-svelte';
  import { t, errText, fmtValue } from '../i18n.svelte';
  import ScanDialog from './ScanDialog.svelte';
  import FileInput from './FileInput.svelte';
  import ContentBlock from './ContentBlock.svelte';

  type Opt = { id: number; name: string; data: Record<string, unknown> };
  let { fields, options = {}, context = {}, values = $bindable({}), errors = $bindable({}), readonly = false, onsubmit, actions }: {
    fields: Field[]; options?: Record<string, Opt[]>; context?: Record<string, unknown>; values?: Record<string, unknown>;
    errors?: Record<string, string>; readonly?: boolean; onsubmit?: (input: Record<string, unknown>) => void | Promise<void>; actions?: Snippet<[{ busy: boolean }]>;
  } = $props();

  // defaults once
  const empty = (f: Field) => f.type === 'multi' || ((f.type === 'person' || f.type === 'record') && f.multiple) ? [] : f.type === 'yesno' ? false : f.type === 'slider' ? (f.min ?? 0) : null;
  for (const f of fields) if (!isLayout(f) && values[f.key] === undefined) values[f.key] = empty(f);

  const linked = $derived.by(() => {
    const out: Record<string, unknown> = {};
    for (const f of fields) if ((f.type === 'person' || f.type === 'record') && !f.multiple && values[f.key] != null) {
      const o = (options[f.key] || []).find(x => x.id === Number(values[f.key]));
      if (o) for (const [k, v] of Object.entries(o.data)) out[f.key + '.' + k] = v;
    }
    return out;
  });
  const calc = $derived(compute({ kind: 'step', fields }, values, { ...context, ...linked }));
  let busy = $state(false), scanFor = $state<string | null>(null), scanOpen = $state(false);
  // one scan can fill several fields: a plain code goes in the field you pressed, a structured code (QR with data, GS1 barcode) in the fields it belongs to
  const hasScan = $derived(fields.some(f => f.type === 'scan') && !readonly);
  function scanned(code: string) {
    const r = fillFromCode(code, fields, scanFor);
    Object.assign(values, r.values); scanFor = null;
    toast(r.matched > 1 ? t('scan.filled', { n: r.matched }) : r.matched === 1 ? t('scan.filled1') : t('scan.nomatch'), r.matched ? 'ok' : 'info');
  }

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    const errs = validate({ kind: 'step', fields }, calc.values, calc.visible, calc.ctx);
    errors = errs;
    if (Object.keys(errs).length) { document.querySelector('.field.invalid')?.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
    const input: Record<string, unknown> = {};
    for (const f of fields) if (f.type !== 'calc' && !isLayout(f)) input[f.key] = values[f.key];
    busy = true;
    try { await onsubmit?.(input); } finally { busy = false; }
  }
  const locked = (f: Field) => readonly || calc.editable[f.key] === false;
  const setNum = (k: string, v: string) => { values[k] = v === '' ? null : Number(v); };
  const toggleMulti = (k: string, o: string | number, on: boolean) => { const cur = (values[k] as (string | number)[]) || []; values[k] = on ? [...cur, o] : cur.filter(x => x !== o); };
  const picked = (k: string) => ((values[k] as (string | number)[]) || []);
  const dropdown = (f: Field) => f.display === 'dropdown';
  const asRadios = (f: Field) => f.display === 'radio' || (f.display !== 'dropdown' && (f.options || []).length <= 4);
  const summary = (f: Field) => { const p = picked(f.key); if (!p.length) return '—'; return f.type === 'multi' ? p.join(', ') : (options[f.key] || []).filter(o => p.includes(o.id)).map(o => o.name).join(', '); };
</script>

{#snippet multiPick(f: Field, list: { v: string | number; label: string }[])}
  {#if dropdown(f)}
    <details class="dd"><summary class="input">{summary(f)}</summary>
      <div class="menu">{#each list as o}<label class="choice"><input type="checkbox" checked={picked(f.key).includes(o.v)} onchange={(e) => toggleMulti(f.key, o.v, e.currentTarget.checked)} disabled={locked(f)} />{o.label}</label>{/each}{#if !list.length}<span class="muted small">—</span>{/if}</div></details>
  {:else}
    <div class="choices">{#each list as o}<label class="choice"><input type="checkbox" checked={picked(f.key).includes(o.v)} onchange={(e) => toggleMulti(f.key, o.v, e.currentTarget.checked)} disabled={locked(f)} />{o.label}</label>{/each}</div>
  {/if}
{/snippet}

<form class="fv" onsubmit={submit} novalidate>
  {#if hasScan}<button type="button" class="btn scanall" onclick={() => { scanFor = null; scanOpen = true; }}><ScanLine size={18} />{t('scan.fill')}</button>{/if}
  <div class="grid">
    {#each fields as f (f.key)}
      {#if calc.visible[f.key]}
        {#if isLayout(f)}
          <div class="content" class:half={f.half}><ContentBlock field={f} /></div>
        {:else}
          <div class="field" class:half={f.half} class:invalid={!!errors[f.key]}>
            {#if f.type === 'yesno'}
              <label class="check" class:sw={f.display === 'switch'}><input type="checkbox" role={f.display === 'switch' ? 'switch' : undefined} bind:checked={values[f.key] as boolean} disabled={locked(f)} /><span class="label">{f.label}</span></label>
            {:else}
              <label class="label" for={'f-' + f.key}>{f.label}{#if f.required}<span class="req" aria-hidden="true">*</span>{/if}</label>
              {#if f.type === 'textarea'}
                <textarea id={'f-' + f.key} class="input" bind:value={values[f.key] as string} disabled={locked(f)} required={f.required} placeholder={f.placeholder}></textarea>
              {:else if f.type === 'number'}
                <input id={'f-' + f.key} class="input tnum" type="number" inputmode="decimal" step={f.step ?? 'any'} value={values[f.key] ?? ''} oninput={(e) => setNum(f.key, e.currentTarget.value)} disabled={locked(f)} placeholder={f.placeholder} />
              {:else if f.type === 'amount'}
                <div class="money"><span aria-hidden="true">€</span><input id={'f-' + f.key} class="input tnum" type="number" step="0.01" inputmode="decimal" value={values[f.key] ?? ''} oninput={(e) => setNum(f.key, e.currentTarget.value)} disabled={locked(f)} /></div>
              {:else if f.type === 'slider'}
                <div class="slider"><input id={'f-' + f.key} type="range" min={f.min ?? 0} max={f.max ?? 100} step={f.step ?? 1} value={values[f.key] ?? f.min ?? 0} oninput={(e) => setNum(f.key, e.currentTarget.value)} disabled={locked(f)} /><output class="tnum">{values[f.key] ?? f.min ?? 0}</output></div>
              {:else if f.type === 'rating'}
                <div class="stars" role="radiogroup" aria-labelledby={'f-' + f.key}>{#each Array.from({ length: f.max ?? 5 }, (_, i) => i + 1) as n}<button type="button" class="star" class:on={Number(values[f.key] ?? 0) >= n} aria-label={String(n)} aria-checked={values[f.key] === n} role="radio" onclick={() => (values[f.key] = values[f.key] === n ? null : n)} disabled={locked(f)}><Star size={26} /></button>{/each}</div>
              {:else if f.type === 'email'}
                <input id={'f-' + f.key} class="input" type="email" inputmode="email" autocomplete="email" autocapitalize="off" bind:value={values[f.key] as string} disabled={locked(f)} placeholder={f.placeholder} />
              {:else if f.type === 'phone'}
                <input id={'f-' + f.key} class="input" type="tel" inputmode="tel" autocomplete="tel" bind:value={values[f.key] as string} disabled={locked(f)} placeholder={f.placeholder} />
              {:else if f.type === 'url'}
                <input id={'f-' + f.key} class="input" type="url" inputmode="url" autocapitalize="off" placeholder={f.placeholder || 'https://'} bind:value={values[f.key] as string} disabled={locked(f)} />
              {:else if f.type === 'color'}
                <input id={'f-' + f.key} class="color" type="color" value={(values[f.key] as string) || '#000000'} oninput={(e) => (values[f.key] = e.currentTarget.value)} disabled={locked(f)} />
              {:else if f.type === 'date'}
                <input id={'f-' + f.key} class="input" type="date" bind:value={values[f.key] as string} disabled={locked(f)} />
              {:else if f.type === 'time'}
                <input id={'f-' + f.key} class="input" type="time" bind:value={values[f.key] as string} disabled={locked(f)} />
              {:else if f.type === 'datetime'}
                <input id={'f-' + f.key} class="input" type="datetime-local" bind:value={values[f.key] as string} disabled={locked(f)} />
              {:else if f.type === 'choice'}
                {#if asRadios(f)}
                  <div class="choices" role="radiogroup" aria-labelledby={'f-' + f.key}>
                    {#each f.options || [] as o}<label class="choice"><input type="radio" name={f.key} value={o} bind:group={values[f.key]} disabled={locked(f)} />{o}</label>{/each}
                  </div>
                {:else}
                  <select id={'f-' + f.key} class="input" bind:value={values[f.key]} disabled={locked(f)}><option value={null}>—</option>{#each f.options || [] as o}<option value={o}>{o}</option>{/each}</select>
                {/if}
              {:else if f.type === 'multi'}
                {@render multiPick(f, (f.options || []).map(o => ({ v: o, label: o })))}
              {:else if (f.type === 'person' || f.type === 'record') && f.multiple}
                {@render multiPick(f, (options[f.key] || []).map(o => ({ v: o.id, label: o.name })))}
              {:else if f.type === 'person' || f.type === 'record'}
                <select id={'f-' + f.key} class="input" value={values[f.key] ?? ''} onchange={(e) => (values[f.key] = e.currentTarget.value ? Number(e.currentTarget.value) : null)} disabled={locked(f)}>
                  <option value="">—</option>{#each options[f.key] || [] as o}<option value={o.id}>{o.name}</option>{/each}
                </select>
              {:else if isFile(f)}
                <FileInput field={f} bind:value={values[f.key] as never} disabled={locked(f)} id={'f-' + f.key} />
              {:else if f.type === 'scan'}
                <div class="scanrow">
                  <input id={'f-' + f.key} class="input mono" type="text" bind:value={values[f.key] as string} disabled={locked(f)} maxlength={f.max ?? 200} autocapitalize="off" autocomplete="off" enterkeyhint="next" />
                  {#if !readonly}<button type="button" class="btn" onclick={() => { scanFor = f.key; scanOpen = true; }} aria-label={t('scan.title')}><ScanLine size={18} /><span class="lbl">{t('scan.btn')}</span></button>{/if}
                </div>
              {:else if f.type === 'calc'}
                <div class="input calc" id={'f-' + f.key} aria-live="polite">{fmtValue(calc.values[f.key])}</div>
              {:else}
                <input id={'f-' + f.key} class="input" type="text" bind:value={values[f.key] as string} disabled={locked(f)} maxlength={f.max ?? undefined} placeholder={f.placeholder} />
              {/if}
            {/if}
            {#if errors[f.key]}<div class="error" role="alert">{errText(errors[f.key])}</div>{:else if f.help}<div class="help">{f.help}</div>{/if}
          </div>
        {/if}
      {/if}
    {/each}
  </div>
  {#if !readonly && actions}<div class="actions">{@render actions({ busy })}</div>{/if}
</form>
<ScanDialog bind:open={scanOpen} onresult={scanned} />

<style>
  .fv { display: flex; flex-direction: column; gap: 20px; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 18px 16px; }
  .grid > * { grid-column: span 2; }
  .grid > .half { grid-column: span 1; }
  .money { display: flex; align-items: center; gap: 8px; } .money .input { flex: 1; min-width: 0; }
  .slider { display: flex; align-items: center; gap: 12px; } .slider input { flex: 1; min-height: 32px; accent-color: var(--accent); } .slider output { min-width: 3ch; font-weight: 620; }
  .stars { display: flex; gap: 2px; } .star { border: 0; background: none; padding: 4px; color: var(--line-strong); cursor: pointer; line-height: 0; } .star.on { color: #e0a100; } .star.on :global(svg) { fill: currentColor; } .star:disabled { cursor: default; }
  .color { width: 64px; height: 40px; padding: 2px; border: 1px solid var(--line-strong); border-radius: 4px; background: var(--surface); }
  .check.sw input { appearance: none; width: 42px; height: 24px; border-radius: 99px; background: var(--line-strong); position: relative; cursor: pointer; flex: none; transition: background .15s; }
  .check.sw input::after { content: ''; position: absolute; top: 3px; left: 3px; width: 18px; height: 18px; border-radius: 50%; background: #fff; transition: transform .15s; }
  .check.sw input:checked { background: var(--accent); } .check.sw input:checked::after { transform: translateX(18px); }
  .dd { position: relative; } .dd summary { cursor: pointer; list-style: none; display: flex; align-items: center; min-height: 40px; }
  .dd .menu { position: absolute; z-index: 5; left: 0; right: 0; top: 100%; margin-top: 4px; background: var(--surface); border: 1px solid var(--line-strong); border-radius: 6px; box-shadow: var(--shadow-lg); padding: 8px; display: flex; flex-direction: column; gap: 4px; max-height: 260px; overflow: auto; }
  .scanrow { display: flex; gap: 8px; } .scanrow .input { flex: 1; min-width: 0; } .mono { font-family: ui-monospace, monospace; }
  .scanall { align-self: flex-start; }
  .actions { display: flex; gap: 10px; flex-wrap: wrap; }
  @media (max-width: 560px) { .grid > .half { grid-column: span 2; } }
</style>
