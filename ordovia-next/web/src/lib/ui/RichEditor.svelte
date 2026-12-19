<script lang="ts">
  // Formatted text, edited in place: headings, bold, lists, links, pictures and tables, like a small word processor.
  import { onMount, onDestroy } from 'svelte';
  import { Bold, Italic, Underline, Heading2, List, ListOrdered, Link as LinkIcon, Image as ImageIcon, Table as TableIcon, Undo2, Redo2, Quote, Trash2 } from 'lucide-svelte';
  import type { Editor } from '@tiptap/core';
  import { uploadFile, fileUrl } from '../api';
  import { t } from '../i18n.svelte';

  let { doc = $bindable() }: { doc: unknown } = $props();
  let host = $state<HTMLDivElement>(), editor = $state<Editor | null>(null), tick = $state(0), picker = $state<HTMLInputElement>();
  const on = (name: string, attrs?: object) => (void tick, editor?.isActive(name, attrs) ?? false);

  const bump = () => queueMicrotask(() => { tick++; });

  onMount(async () => {
    const [{ Editor }, { extensions }] = await Promise.all([import('@tiptap/core'), import('../richtext')]);
    editor = new Editor({
      element: host!, extensions, content: (doc as never) || undefined, autofocus: 'end',
      editorProps: { attributes: { class: 'rich-edit', 'aria-label': t('re.label') } },
      onUpdate: ({ editor: e }) => { doc = e.getJSON(); bump(); }, onSelectionUpdate: bump, onTransaction: bump,
    });
  });
  onDestroy(() => editor?.destroy());

  const run = (fn: (c: ReturnType<Editor['chain']>) => { run(): boolean }) => fn(editor!.chain().focus()).run();
  function link() {
    const prev = editor!.getAttributes('link').href as string | undefined;
    const url = prompt(t('re.linkAsk'), prev || 'https://');
    if (url === null) return;
    if (url === '') return void run(c => c.unsetLink());
    run(c => c.setLink({ href: /^(https?:|mailto:|tel:)/i.test(url) ? url : 'https://' + url }));
  }
  async function pic(files: FileList | null) {
    const f = files?.[0]; if (!f) return;
    try { const r = await uploadFile(f, f.name); run(c => c.setImage({ src: fileUrl(r.id), alt: f.name })); } catch { /* shown by the upload helper's caller in forms; here the picture simply is not added */ }
  }
  const inTable = $derived((void tick, editor?.isActive('table') ?? false));
</script>

<div class="re">
  <div class="bar" role="toolbar" aria-label={t('re.label')}>
    <button type="button" class:on={on('bold')} onclick={() => run(c => c.toggleBold())} title="{t('re.bold')} (Ctrl+B)" aria-label={t('re.bold')}><Bold size={15} /></button>
    <button type="button" class:on={on('italic')} onclick={() => run(c => c.toggleItalic())} title="{t('re.italic')} (Ctrl+I)" aria-label={t('re.italic')}><Italic size={15} /></button>
    <button type="button" class:on={on('underline')} onclick={() => run(c => c.toggleUnderline())} title="{t('re.underline')} (Ctrl+U)" aria-label={t('re.underline')}><Underline size={15} /></button>
    <button type="button" class:on={on('heading', { level: 2 })} onclick={() => run(c => c.toggleHeading({ level: 2 }))} title={t('re.heading')} aria-label={t('re.heading')}><Heading2 size={15} /></button>
    <button type="button" class:on={on('bulletList')} onclick={() => run(c => c.toggleBulletList())} title={t('re.bullets')} aria-label={t('re.bullets')}><List size={15} /></button>
    <button type="button" class:on={on('orderedList')} onclick={() => run(c => c.toggleOrderedList())} title={t('re.numbers')} aria-label={t('re.numbers')}><ListOrdered size={15} /></button>
    <button type="button" class:on={on('blockquote')} onclick={() => run(c => c.toggleBlockquote())} title={t('re.quote')} aria-label={t('re.quote')}><Quote size={15} /></button>
    <button type="button" class:on={on('link')} onclick={link} title="{t('re.link')} (Ctrl+K)" aria-label={t('re.link')}><LinkIcon size={15} /></button>
    <button type="button" onclick={() => picker?.click()} title={t('re.image')} aria-label={t('re.image')}><ImageIcon size={15} /></button>
    <button type="button" onclick={() => run(c => c.insertTable({ rows: 3, cols: 3, withHeaderRow: true }))} title={t('re.table')} aria-label={t('re.table')}><TableIcon size={15} /></button>
    {#if inTable}
      <button type="button" class="txt" onclick={() => run(c => c.addRowAfter())}>+ {t('re.row')}</button>
      <button type="button" class="txt" onclick={() => run(c => c.addColumnAfter())}>+ {t('re.col')}</button>
      <button type="button" class="txt" onclick={() => run(c => c.deleteRow())}>− {t('re.row')}</button>
      <button type="button" class="txt" onclick={() => run(c => c.deleteColumn())}>− {t('re.col')}</button>
      <button type="button" onclick={() => run(c => c.deleteTable())} title={t('re.delTable')} aria-label={t('re.delTable')}><Trash2 size={15} /></button>
    {/if}
    <span class="sp"></span>
    <button type="button" onclick={() => run(c => c.undo())} title="{t('re.undo')} (Ctrl+Z)" aria-label={t('re.undo')}><Undo2 size={15} /></button>
    <button type="button" onclick={() => run(c => c.redo())} title="{t('re.redo')} (Ctrl+Y)" aria-label={t('re.redo')}><Redo2 size={15} /></button>
    <input bind:this={picker} type="file" accept="image/png,image/jpeg,image/gif,image/webp" hidden onchange={(e) => { pic(e.currentTarget.files); e.currentTarget.value = ''; }} />
  </div>
  <div bind:this={host} class="host"></div>
</div>

<style>
  .re { border: 1px solid var(--line-strong); border-radius: 6px; background: var(--surface); width: 100%; }
  .bar { display: flex; flex-wrap: wrap; gap: 2px; padding: 4px; border-bottom: 1px solid var(--line); background: var(--surface-2); border-radius: 6px 6px 0 0; }
  .bar button { border: 0; background: none; color: var(--ink-2); min-width: 30px; height: 30px; border-radius: 4px; cursor: pointer; display: inline-grid; place-items: center; padding: 0 6px; font: 560 12.5px var(--font); }
  .bar button:hover { background: var(--line); } .bar button.on { background: var(--accent-soft); color: var(--accent-strong); } .bar .txt { min-width: 0; }
  .sp { flex: 1; }
  .host { padding: 8px 12px; min-height: 90px; }
  .host :global(.rich-edit) { outline: none; min-height: 70px; }
  .host :global(h1), .host :global(h2), .host :global(h3) { margin: .6em 0 .3em; } .host :global(p) { margin: .4em 0; } .host :global(ul), .host :global(ol) { padding-left: 1.4em; }
  .host :global(table) { border-collapse: collapse; width: 100%; } .host :global(td), .host :global(th) { border: 1px solid var(--line-strong); padding: 6px 8px; min-width: 40px; vertical-align: top; } .host :global(th) { background: var(--surface-2); text-align: left; }
  .host :global(img) { max-width: 100%; height: auto; } .host :global(blockquote) { margin: .5em 0; padding-left: 12px; border-left: 3px solid var(--line-strong); }
  .host :global(a) { color: var(--accent-strong); text-decoration: underline; }
  .host :global(.selectedCell) { background: var(--accent-soft); }
</style>
