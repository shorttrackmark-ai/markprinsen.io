// Folders and tags on classes (processes, forms, registers).
const squash = (s: string) => s.trim().replace(/\s+/g, ' ');

/** "Inkoop / Leveranciers/" → "Inkoop/Leveranciers": at most 4 levels of 40 characters. */
export function cleanFolder(v: unknown): string {
  return String(v ?? '').split('/').map(s => squash(s).slice(0, 40)).filter(Boolean).slice(0, 4).join('/');
}
export function cleanTags(v: unknown): string[] {
  const out: string[] = [];
  for (const x of Array.isArray(v) ? v : []) { const s = squash(String(x)).slice(0, 30); if (s && !out.some(o => o.toLowerCase() === s.toLowerCase())) out.push(s); }
  return out.slice(0, 12);
}
