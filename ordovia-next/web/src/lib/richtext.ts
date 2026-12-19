// The formatted text used in forms (headings, bold, lists, links, tables, pictures). One list of building blocks for the editor and the viewer.
// Loaded only when a form has formatted text, so it does not weigh on every page.
import StarterKit from '@tiptap/starter-kit';
import Image from '@tiptap/extension-image';
import { Table, TableRow, TableHeader, TableCell } from '@tiptap/extension-table';
import { generateHTML } from '@tiptap/html';

export const extensions = [
  StarterKit.configure({ link: { openOnClick: false, autolink: true, HTMLAttributes: { target: '_blank', rel: 'noopener noreferrer' } } }),
  Image.configure({ inline: false }),
  Table.configure({ resizable: false }), TableRow, TableHeader, TableCell,
];
/** The editor document to HTML. Only the building blocks above can appear in it, so it cannot carry a script. */
export function toHtml(doc: unknown): string {
  try { return doc && typeof doc === 'object' ? generateHTML(doc as never, extensions) : ''; } catch { return ''; }
}
