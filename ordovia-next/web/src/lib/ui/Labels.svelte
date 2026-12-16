<script lang="ts">
  // A sheet of labels (QR code + barcode + readable code) that prints cleanly; everything else is hidden while printing.
  import { Printer, X } from 'lucide-svelte';
  import { t } from '../i18n.svelte';
  import { qrSvg } from '../qr';
  import { code128Svg, printable } from '../code128';
  export type Label = { title: string; code: string; link: string };
  let { labels, onclose }: { labels: Label[]; onclose: () => void } = $props();
  let size = $state<'small' | 'large'>('small');
  function portal(node: HTMLElement) { document.body.appendChild(node); document.body.classList.add('labels-open'); return { destroy() { node.remove(); document.body.classList.remove('labels-open'); } }; }
</script>

<div class="sheet-root" use:portal>
  <div class="bar">
    <b>{t('lbl.title', { n: labels.length })}</b>
    <span class="spacer"></span>
    <label class="seg"><input type="radio" bind:group={size} value="small" />{t('lbl.small')}</label>
    <label class="seg"><input type="radio" bind:group={size} value="large" />{t('lbl.large')}</label>
    <button class="btn primary" onclick={() => window.print()}><Printer size={16} />{t('lbl.print')}</button>
    <button class="btn ghost" onclick={onclose}><X size={16} />{t('close')}</button>
  </div>
  <p class="hint">{t('lbl.hint')}</p>
  <div class="sheet {size}">
    {#each labels as l}
      <div class="label-card">
        <div class="qr">{@html qrSvg(l.link)}</div>
        <div class="txt">
          <div class="name">{l.title}</div>
          {#if l.code && printable(l.code)}<div class="bc">{@html code128Svg(l.code)}</div>{/if}
          {#if l.code}<div class="code">{l.code}</div>{/if}
        </div>
      </div>
    {/each}
  </div>
</div>

<style>
  .sheet-root { position: fixed; inset: 0; z-index: 200; background: var(--surface, #fff); color: #111; overflow: auto; padding: 16px max(16px, env(safe-area-inset-left)); }
  .bar { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; position: sticky; top: 0; background: var(--surface, #fff); padding-bottom: 10px; z-index: 1; }
  .spacer { flex: 1; }
  .seg { display: inline-flex; gap: 6px; align-items: center; font-size: 14px; }
  .hint { color: #5b6b69; font-size: 13px; margin: 0 0 14px; }
  .sheet { display: grid; gap: 8px; grid-template-columns: repeat(auto-fill, minmax(var(--w), 1fr)); }
  .sheet.small { --w: 62mm; } .sheet.large { --w: 95mm; }
  .label-card { display: flex; gap: 3mm; align-items: center; border: 1px dashed #b9c4c2; border-radius: 2mm; padding: 3mm; background: #fff; break-inside: avoid; color: #000; }
  .qr { flex: none; width: 22mm; } .large .qr { width: 32mm; }
  .qr :global(svg) { width: 100%; height: auto; display: block; }
  .txt { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 1mm; }
  .name { font: 700 10pt/1.15 system-ui, sans-serif; overflow-wrap: anywhere; } .large .name { font-size: 13pt; }
  .bc { height: 9mm; } .large .bc { height: 12mm; }
  .bc :global(svg) { width: 100%; height: 100%; display: block; }
  .code { font: 8pt ui-monospace, monospace; overflow-wrap: anywhere; } .large .code { font-size: 10pt; }
</style>
