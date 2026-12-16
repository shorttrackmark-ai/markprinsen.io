<script lang="ts">
  // Scan a QR code or barcode with the camera. Uses the browser's own detector when it has one (Android, Chrome),
  // otherwise a small reader that loads only when needed (iPhone, Safari, Firefox). Typing or a scanner gun works too.
  import { Camera } from 'lucide-svelte';
  import { t } from '../i18n.svelte';
  import Dialog from './Dialog.svelte';
  let { open = $bindable(false), title = '', onresult }: { open: boolean; title?: string; onresult: (code: string) => void } = $props();
  let video = $state<HTMLVideoElement>(), typed = $state(''), problem = $state(''), live = $state(false);

  $effect(() => {
    if (!open || !video) return;
    let stop = false, stream: MediaStream | null = null, timer = 0;
    problem = ''; live = false; typed = '';
    const done = (code: string) => { if (stop || !code) return; stop = true; navigator.vibrate?.(60); open = false; onresult(code.trim()); };
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) { problem = t('scan.nocam'); return; }
      try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false }); }
      catch (e) { problem = (e as DOMException).name === 'NotAllowedError' ? t('scan.denied') : t('scan.nocam'); return; }
      if (stop) { stream.getTracks().forEach(x => x.stop()); return; }
      video!.srcObject = stream; await video!.play().catch(() => {}); live = true;
      const BD = (window as any).BarcodeDetector;
      if (BD) {
        const det = new BD({ formats: ['qr_code', 'code_128', 'code_39', 'ean_13', 'ean_8', 'upc_a', 'upc_e', 'itf', 'codabar', 'data_matrix'] });
        const loop = async () => { if (stop) return; try { const r = await det.detect(video); if (r[0]?.rawValue) return done(r[0].rawValue); } catch { /* frame not ready */ } timer = window.setTimeout(loop, 120); };
        loop();
      } else {
        const z = await import('@zxing/library');
        const reader = new z.MultiFormatReader();
        reader.setHints(new Map<any, any>([[z.DecodeHintType.TRY_HARDER, true]]));
        const cv = document.createElement('canvas'), cx = cv.getContext('2d', { willReadFrequently: true })!;
        const loop = () => {
          if (stop) return;
          if (video!.videoWidth) {
            const w = Math.min(960, video!.videoWidth), h = Math.round(w * video!.videoHeight / video!.videoWidth);
            cv.width = w; cv.height = h; cx.drawImage(video!, 0, 0, w, h);
            const im = cx.getImageData(0, 0, w, h);
            try { done(reader.decode(new z.BinaryBitmap(new z.HybridBinarizer(new z.RGBLuminanceSource(toGray(im), w, h)))).getText()); return; } catch { /* nothing readable yet */ }
          }
          timer = window.setTimeout(loop, 160);
        };
        loop();
      }
    })();
    return () => { stop = true; clearTimeout(timer); stream?.getTracks().forEach(x => x.stop()); if (video) video.srcObject = null; };
  });
  function toGray(im: ImageData): Uint8ClampedArray {
    const g = new Uint8ClampedArray(im.width * im.height);
    for (let i = 0, j = 0; i < im.data.length; i += 4, j++) g[j] = (im.data[i] * 77 + im.data[i + 1] * 150 + im.data[i + 2] * 29) >> 8;
    return g;
  }
  const useTyped = (e: SubmitEvent) => { e.preventDefault(); if (typed.trim()) { const c = typed.trim(); open = false; onresult(c); } };
</script>

<Dialog bind:open title={title || t('scan.title')}>
  <div class="scan">
    <div class="cam" class:off={!live}>
      <!-- svelte-ignore a11y_media_has_caption -->
      <video bind:this={video} playsinline muted></video>
      {#if live}<span class="frame" aria-hidden="true"></span>{:else if !problem}<span class="wait"><Camera size={22} />{t('scan.starting')}</span>{/if}
    </div>
    {#if problem}<div class="notice danger" role="alert">{problem}</div>{:else}<p class="muted small">{t('scan.hint')}</p>{/if}
    <form class="row" onsubmit={useTyped}>
      <input class="input" bind:value={typed} placeholder={t('scan.type')} aria-label={t('scan.type')} autocapitalize="off" autocomplete="off" inputmode="text" />
      <button class="btn" disabled={!typed.trim()}>{t('scan.use')}</button>
    </form>
  </div>
</Dialog>

<style>
  .scan { display: flex; flex-direction: column; gap: 14px; }
  .cam { position: relative; background: #0b1514; border-radius: var(--r-lg); overflow: hidden; aspect-ratio: 4 / 3; max-height: 55vh; width: 100%; display: grid; place-items: center; }
  video { width: 100%; height: 100%; object-fit: cover; }
  .cam.off video { visibility: hidden; position: absolute; }
  .frame { position: absolute; inset: 18% 12%; border: 3px solid #fff; border-radius: 4px; box-shadow: 0 0 0 100vmax rgb(0 0 0 / .28); pointer-events: none; }
  .wait { color: #cfe6e2; display: flex; gap: 8px; align-items: center; }
  .row { display: flex; gap: 8px; }
  .row .input { flex: 1; min-width: 0; }
</style>
