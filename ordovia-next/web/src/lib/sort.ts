// Click a column heading to sort; click again to reverse. Dates (ISO text) and numbers sort naturally.
export type Sort = { key: string; dir: 1 | -1 };
export function sorted<T extends Record<string, any>>(rows: T[], s: Sort): T[] {
  const v = (r: T) => { const x = r[s.key]; return x == null ? '' : typeof x === 'string' ? x.toLowerCase() : x; };
  return [...rows].sort((a, b) => { const x = v(a), y = v(b); return (x < y ? -1 : x > y ? 1 : 0) * s.dir; });
}
export const toggle = (s: Sort, key: string): Sort => (s.key === key ? { key, dir: (s.dir * -1) as 1 | -1 } : { key, dir: 1 });
export const mark = (s: Sort, key: string) => (s.key === key ? (s.dir === 1 ? ' ▲' : ' ▼') : '');
