// The organisation tree on the screen: one list in tree order, with the depth to indent by.
export interface UnitRow { id: number; kind: 'department' | 'job' | 'group'; name: string; parents: number[]; people: number[]; builders: number[]; manager: number | null; abbreviation?: string; description?: string; active?: boolean; path?: string }
export type Ordered = UnitRow & { depth: number };

export function ordered(units: UnitRow[]): Ordered[] {
  const byParent = new Map<number | null, UnitRow[]>();
  const ids = new Set(units.map(u => u.id));
  for (const u of units) {
    const ps = u.parents.filter(p => ids.has(p));
    for (const p of ps.length ? ps : [null]) { if (!byParent.has(p)) byParent.set(p, []); byParent.get(p)!.push(u); }
  }
  const out: Ordered[] = [], seen = new Set<number>();
  const walk = (p: number | null, depth: number) => {
    for (const u of (byParent.get(p) || []).sort((a, b) => a.name.localeCompare(b.name, 'nl'))) {
      out.push({ ...u, depth });
      if (!seen.has(u.id)) { seen.add(u.id); walk(u.id, depth + 1); }
    }
  };
  walk(null, 0);
  return out;
}
export const rootName = (units: UnitRow[], id: number | null | undefined): string | null => {
  let u = units.find(x => x.id === id);
  for (let i = 0; u && u.parents.length && i < 8; i++) u = units.find(x => x.id === u!.parents[0]) || u;
  return u?.name ?? null;
};
export const pad = (n: number) => '  '.repeat(n) + (n ? '› ' : '');

/** The top department a unit sits under (a sub-department shares its colour). */
export const rootOf = (units: UnitRow[], id: number | null | undefined): UnitRow | undefined => {
  let u = units.find(x => x.id === id);
  for (let i = 0; u && u.parents.length && i < 8; i++) u = units.find(x => x.id === u!.parents[0]) || u;
  return u;
};
const PALETTE = ['#D9531E', '#2F6FB3', '#2E8B57', '#7A4FC9', '#B07A0B', '#C2185B', '#00838F', '#5D6D7E'];
/** Each top department gets its own colour, the same everywhere: menu, cards, tasks. Nothing chosen: neutral grey. */
export function unitColor(units: UnitRow[], id: number | null | undefined): string {
  const root = rootOf(units, id); if (!root) return '#8893A1';
  const tops = units.filter(u => u.kind === 'department' && !u.parents.length).map(u => u.id).sort((a, b) => a - b);
  const i = tops.indexOf(root.id); return PALETTE[(i < 0 ? root.id : i) % PALETTE.length];
}
/** The units above this one, top first (for the path "Bedrijf › Inkoop › Leveranciersbeheer"). */
export function trail(units: UnitRow[], id: number): UnitRow[] {
  const out: UnitRow[] = []; let u = units.find(x => x.id === id);
  for (let i = 0; u && i < 12; i++) { out.unshift(u); u = u.parents.length ? units.find(x => x.id === u!.parents[0]) : undefined; }
  return out;
}
