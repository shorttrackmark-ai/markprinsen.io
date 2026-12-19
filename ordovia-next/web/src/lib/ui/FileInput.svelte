<script lang="ts">
  // File, photo and signature inputs. The file goes up as soon as it is chosen; the form keeps only a small reference to it.
  import { Paperclip, Camera, X, Eraser, Download } from 'lucide-svelte';
  import type { Field, FileRef } from '$shared/model';
  import { uploadFile, fileUrl, ApiError } from '../api';
  import { t } from '../i18n.svelte';

  let { field, value = $bindable(), disabled = false, id }: { field: Field; value: FileRef[] | null; disabled?: boolean; id?: string } = $props();
  const files = $derived((Array.isArray(value) ? value : []) as FileRef[]);
  const multiple = $derived(field.type === 'file' && !!field.multiple);
  let busy = $state(false), error = $state(''), pad = $state<HTMLCanvasElement>(), drawing = false, dirtyPad = $state(false);
  const isImage = (m: string) => /^image\/(png|jpeg|gif|webp)$/.test(m);
  const size = (n: number) => (n < 1024 ? n + ' B' : n < 1048576 ? Math.round(n / 1024) + ' KB' : (n / 1048576).toFixed(1) + ' MB');

  /** a phone photo is 4 to 10 MB; scale it down to 1600 px so it uploads quickly and stays readable */
  async function shrink(file: File): Promise<Blob> {
    if (!file.type.startsWith('image/') || file.type === 'image/gif') return file;
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
      const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
      const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
      c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
      return await new Promise<Blob>(r => c.toBlob(b => r(b || file), 'image/jpeg', 0.85));
    } catch { return file; }
  }
  async function add(list: FileList | null) {
    if (!list?.length) return;
    error = ''; busy = true;
    try {
      const next = multiple ? [...files] : [];
      for (const f of [...list].slice(0, multiple ? 20 : 1)) {
        if (f.size > 40 * 1024 * 1024) { error = t('file.big'); continue; }
        const blob = field.type === 'photo' ? await shrink(f) : f;
        if (blob.size > 15 * 1024 * 1024) { error = t('file.big'); continue; }
        const name = field.type === 'photo' && blob !== f ? f.name.replace(/\.\w+$/, '') + '.jpg' : f.name;
        next.push(await uploadFile(blob, name));
      }
      value = next.length ? next : null;
    } catch (e) { error = (e as ApiError).code === 'file_too_big' ? t('file.big') : t('file.failed'); }
    finally { busy = false; }
  }
  const remove = (i: number) => { const n = files.filter((_, j) => j !== i); value = n.length ? n : null; };

  // signature: draw with finger or mouse; it is saved as a picture when the stroke ends
  function pos(e: PointerEvent) { const r = pad!.getBoundingClientRect(); return { x: (e.clientX - r.left) * (pad!.width / r.width), y: (e.clientY - r.top) * (pad!.height / r.height) }; }
  function down(e: PointerEvent) { if (disabled) return; pad!.setPointerCapture(e.pointerId); drawing = true; const c = pad!.getContext('2d')!, p = pos(e); c.lineWidth = 3; c.lineCap = 'round'; c.strokeStyle = '#111'; c.beginPath(); c.moveTo(p.x, p.y); }
  function move(e: PointerEvent) { if (!drawing) return; const c = pad!.getContext('2d')!, p = pos(e); c.lineTo(p.x, p.y); c.stroke(); dirtyPad = true; }
  async function up() {
    if (!drawing) return; drawing = false;
    const c = document.createElement('canvas'); c.width = pad!.width; c.height = pad!.height; const x = c.getContext('2d')!; x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(pad!, 0, 0);
    busy = true; error = '';
    try { const blob = await new Promise<Blob>(r => c.toBlob(b => r(b!), 'image/png')); value = [await uploadFile(blob, 'handtekening.png')]; }
    catch { error = t('file.failed'); } finally { busy = false; }
  }
  function clearPad() { pad?.getContext('2d')?.clearRect(0, 0, pad.width, pad.height); dirtyPad = false; value = null; }
</script>

<div class="fi">
  {#if field.type === 'signature'}
    {#if disabled}
      {#each files as f}<img class="sig" src={fileUrl(f.id)} alt={t('ft.signature')} />{/each}{#if !files.length}<span class="muted">–</span>{/if}
    {:else}
      <div class="padwrap"><canvas bind:this={pad} width="600" height="200" class="pad" {id} onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up}></canvas>
        {#if !dirtyPad && !files.length}<span class="hint">{t('file.signHere')}</span>{/if}</div>
      {#if files.length && !dirtyPad}<div class="small muted">{t('file.signed')}</div>{/if}
      <button type="button" class="btn ghost sm" onclick={clearPad}><Eraser size={14} />{t('file.clear')}</button>
    {/if}
  {:else}
    {#if files.length}
      <ul class="files">
        {#each files as f, i}
          <li>{#if isImage(f.mime)}<a href={fileUrl(f.id)} target="_blank" rel="noopener"><img class="thumb" src={fileUrl(f.id)} alt={f.name} loading="lazy" /></a>{:else}<Paperclip size={15} />{/if}
            <a class="name" href={fileUrl(f.id)} target="_blank" rel="noopener">{f.name}</a><span class="muted small">{size(f.size)}</span>
            {#if !disabled}<button type="button" class="icon-btn" onclick={() => remove(i)} aria-label={t('file.remove')}><X size={15} /></button>{/if}</li>
        {/each}
      </ul>
    {:else if disabled}<span class="muted">–</span>{/if}
    {#if !disabled && (multiple || !files.length)}
      <label class="btn pick">{#if field.type === 'photo'}<Camera size={16} />{t('file.takePhoto')}{:else}<Paperclip size={16} />{multiple ? t('file.chooseMany') : t('file.choose')}{/if}
        <input {id} type="file" class="hidden" {multiple} accept={field.type === 'photo' ? 'image/*' : field.accept || undefined} capture={field.type === 'photo' ? 'environment' : undefined} onchange={(e) => { add(e.currentTarget.files); e.currentTarget.value = ''; }} /></label>
    {/if}
  {/if}
  {#if busy}<div class="small muted" aria-live="polite">{t('file.uploading')}</div>{/if}
  {#if error}<div class="error" role="alert">{error}</div>{/if}
</div>

<style>
  .fi { display: flex; flex-direction: column; gap: 8px; align-items: flex-start; }
  .hidden { position: absolute; width: 1px; height: 1px; opacity: 0; pointer-events: none; }
  .pick { position: relative; cursor: pointer; }
  .files { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; width: 100%; }
  .files li { display: flex; align-items: center; gap: 10px; padding: 6px 8px; border: 1px solid var(--line); border-radius: 4px; background: var(--surface); }
  .files .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .thumb { width: 44px; height: 44px; object-fit: cover; border-radius: 3px; display: block; }
  .padwrap { position: relative; width: 100%; max-width: 420px; }
  .pad { width: 100%; aspect-ratio: 3 / 1; background: #fff; border: 1px solid var(--line-strong); border-radius: 4px; touch-action: none; cursor: crosshair; display: block; }
  .hint { position: absolute; inset: 0; display: grid; place-items: center; color: #999; pointer-events: none; font-size: 14px; }
  .sig { max-width: 320px; background: #fff; border: 1px solid var(--line); border-radius: 4px; }
</style>
