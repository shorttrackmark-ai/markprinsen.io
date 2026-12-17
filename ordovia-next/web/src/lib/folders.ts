// Folders are plain paths ("Inkoop/Leveranciers"); tags are free labels. Both live on the class (process, form, register).
export type Foldered = { folder?: string | null; tags?: string[] | null };
export const folderOf = (x: Foldered) => (x.folder || '').trim();
export const inFolder = (x: Foldered, path: string) => !path || (path === NONE ? !folderOf(x) : folderOf(x) === path || folderOf(x).startsWith(path + '/'));
export const NONE = '\u0000';
export const parentOf = (p: string) => p.split('/').slice(0, -1).join('/');

export type Row = { kind: 'folder'; path: string; name: string; depth: number; count: number; open: boolean; hasKids: boolean } | { kind: 'leaf'; item: any; depth: number };

/** The visible rows of the folder tree. With `leaves`, the items themselves are listed inside their folder. */
export function rowsOf(items: Foldered[], open: Set<string>, leaves: boolean): Row[] {
  const count = new Map<string, number>(), kids = new Map<string, Set<string>>();
  for (const it of items) {
    const parts = folderOf(it).split('/').filter(Boolean);
    for (let i = 1; i <= parts.length; i++) {
      const p = parts.slice(0, i).join('/'); count.set(p, (count.get(p) || 0) + 1);
      const par = parts.slice(0, i - 1).join('/'); if (!kids.has(par)) kids.set(par, new Set()); kids.get(par)!.add(p);
    }
  }
  const out: Row[] = [];
  const walk = (par: string, depth: number) => {
    for (const p of [...(kids.get(par) || [])].sort((a, b) => a.localeCompare(b, 'nl'))) {
      const isOpen = open.has(p), sub = kids.has(p), own = leaves ? items.some(i => folderOf(i) === p) : false;
      out.push({ kind: 'folder', path: p, name: p.split('/').pop()!, depth, count: count.get(p)!, open: isOpen, hasKids: sub || own });
      if (isOpen) { walk(p, depth + 1); if (leaves) for (const it of items.filter(i => folderOf(i) === p).sort((a: any, b: any) => (a.name || '').localeCompare(b.name || '', 'nl'))) out.push({ kind: 'leaf', item: it, depth: depth + 1 }); }
    }
  };
  walk('', 0);
  if (leaves) for (const it of items.filter(i => !folderOf(i)).sort((a: any, b: any) => (a.name || '').localeCompare(b.name || '', 'nl'))) out.push({ kind: 'leaf', item: it, depth: 0 });
  return out;
}
export const allFolders = (items: Foldered[]) => [...new Set(items.map(folderOf).filter(Boolean).flatMap(f => f.split('/').map((_, i, a) => a.slice(0, i + 1).join('/'))))].sort((a, b) => a.localeCompare(b, 'nl'));
export const allTags = (items: Foldered[]) => { const m = new Map<string, number>(); for (const it of items) for (const tg of it.tags || []) m.set(tg, (m.get(tg) || 0) + 1); return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'nl')); };
