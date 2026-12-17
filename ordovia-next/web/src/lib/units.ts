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
