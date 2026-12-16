<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { Field } from '$shared/model';
  import { compute, validate } from '$shared/logic';
  import { t, errText, fmtValue } from '../i18n.svelte';

  type Opt = { id: number; name: string; data: Record<string, unknown> };
  let { fields, options = {}, context = {}, values = $bindable({}), errors = $bindable({}), readonly = false, onsubmit, actions }: {
    fields: Field[]; options?: Record<string, Opt[]>; context?: Record<string, unknown>; values?: Record<string, unknown>;
    errors?: Record<string, string>; readonly?: boolean; onsubmit?: (input: Record<string, unknown>) => void | Promise<void>; actions?: Snippet<[{ busy: boolean }]>;
  } = $props();

  // defaults once
  for (const f of fields) if (values[f.key] === undefined) values[f.key] = f.type === 'multi' ? [] : f.type === 'yesno' ? false : null;

  const linked = $derived.by(() => {
    const out: Record<string, unknown> = {};
    for (const f of fields) if ((f.type === 'person' || f.type === 'record') && values[f.key] != null) {
      const o = (options[f.key] || []).find(x => x.id === Number(values[f.key]));
      if (o) for (const [k, v] of Object.entries(o.data)) out[f.key + '.' + k] = v;
    }
    return out;
  });
  const calc = $derived(compute({ kind: 'step', fields }, values, { ...context, ...linked }));
  let busy = $state(false);

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    const errs = validate({ kind: 'step', fields }, calc.values, calc.visible, calc.ctx);
    errors = errs;
    if (Object.keys(errs).length) { document.querySelector('.field.invalid')?.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
    const input: Record<string, unknown> = {};
    for (const f of fields) if (f.type !== 'calc' && f.type !== 'section') input[f.key] = values[f.key];
    busy = true;
    try { await onsubmit?.(input); } finally { busy = false; }
  }
  const setNum = (k: string, v: string) => { values[k] = v === '' ? null : Number(v); };
  const toggleMulti = (k: string, o: string, on: boolean) => { const cur = (values[k] as string[]) || []; values[k] = on ? [...cur, o] : cur.filter(x => x !== o); };
</script>

<form class="fv" onsubmit={submit} novalidate>
  <div class="grid">
    {#each fields as f (f.key)}
      {#if calc.visible[f.key]}
        {#if f.type === 'section'}
          <h3 class="section-title">{f.label}</h3>
        {:else}
          <div class="field" class:half={f.half} class:invalid={!!errors[f.key]}>
            {#if f.type === 'yesno'}
              <label class="check"><input type="checkbox" bind:checked={values[f.key] as boolean} disabled={readonly} /><span class="label">{f.label}</span></label>
            {:else}
              <label class="label" for={'f-' + f.key}>{f.label}{#if f.required}<span class="req" aria-hidden="true">*</span>{/if}</label>
              {#if f.type === 'textarea'}
                <textarea id={'f-' + f.key} class="input" bind:value={values[f.key] as string} disabled={readonly} required={f.required}></textarea>
              {:else if f.type === 'number'}
                <input id={'f-' + f.key} class="input tnum" type="number" step="any" value={values[f.key] ?? ''} oninput={(e) => setNum(f.key, e.currentTarget.value)} disabled={readonly} />
              {:else if f.type === 'date'}
                <input id={'f-' + f.key} class="input" type="date" bind:value={values[f.key] as string} disabled={readonly} />
              {:else if f.type === 'choice'}
                {#if (f.options || []).length <= 4}
                  <div class="choices" role="radiogroup" aria-labelledby={'f-' + f.key}>
                    {#each f.options || [] as o}<label class="choice"><input type="radio" name={f.key} value={o} bind:group={values[f.key]} disabled={readonly} />{o}</label>{/each}
                  </div>
                {:else}
                  <select id={'f-' + f.key} class="input" bind:value={values[f.key]} disabled={readonly}><option value={null}>—</option>{#each f.options || [] as o}<option value={o}>{o}</option>{/each}</select>
                {/if}
              {:else if f.type === 'multi'}
                <div class="choices">{#each f.options || [] as o}<label class="choice"><input type="checkbox" checked={((values[f.key] as string[]) || []).includes(o)} onchange={(e) => toggleMulti(f.key, o, e.currentTarget.checked)} disabled={readonly} />{o}</label>{/each}</div>
              {:else if f.type === 'person' || f.type === 'record'}
                <select id={'f-' + f.key} class="input" value={values[f.key] ?? ''} onchange={(e) => (values[f.key] = e.currentTarget.value ? Number(e.currentTarget.value) : null)} disabled={readonly}>
                  <option value="">—</option>{#each options[f.key] || [] as o}<option value={o.id}>{o.name}</option>{/each}
                </select>
              {:else if f.type === 'calc'}
                <div class="input calc" id={'f-' + f.key} aria-live="polite">{fmtValue(calc.values[f.key])}</div>
              {:else}
                <input id={'f-' + f.key} class="input" type="text" bind:value={values[f.key] as string} disabled={readonly} maxlength={f.max ?? undefined} />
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

<style>
  .fv { display: flex; flex-direction: column; gap: 20px; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 18px 16px; }
  .grid > * { grid-column: span 2; }
  .grid > .half { grid-column: span 1; }
  .section-title { margin-top: 8px; padding-bottom: 6px; border-bottom: 1px solid var(--line); }
  .actions { display: flex; gap: 10px; flex-wrap: wrap; }
  @media (max-width: 560px) { .grid > .half { grid-column: span 2; } }
</style>
