// Ordovia Next – reading coded information (QR / barcode contents) into the right form fields.
// A plain code goes into the scan field. A structured code fills several fields at once:
//   JSON            {"artikel":"Pomp","partij":"A12","datum":"2027-03-01"}
//   key=value       artikel=Pomp;partij=A12   (also a URL query string, or one pair per line)
//   GS1             (01)08712345678906(10)A12(17)270301   – article number, batch, best-before date …
import type { Field } from './model';

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '');

/** What a GS1 application identifier is called, and the words a form designer might use for it. */
const GS1: Record<string, { name: string; aka: string[]; date?: boolean; num?: boolean }> = {
  '01': { name: 'gtin', aka: ['gtin', 'ean', 'artikelnummer', 'artikelcode', 'productcode', 'barcode', 'code'] },
  '10': { name: 'lot', aka: ['lot', 'batch', 'partij', 'partijnummer', 'batchnummer', 'lotnummer', 'charge'] },
  '11': { name: 'productiedatum', aka: ['productiedatum', 'productiondate', 'geproduceerd'], date: true },
  '15': { name: 'besteVoor', aka: ['bestbefore', 'besteVoor', 'houdbaarheid', 'houdbaar', 'tht'], date: true },
  '17': { name: 'vervaldatum', aka: ['vervaldatum', 'expiry', 'expirydate', 'expires', 'houdbaarTot', 'houdbaarheidsdatum', 'uiterstehoudbaarheid', 'ongeveer'], date: true },
  '21': { name: 'serienummer', aka: ['serie', 'serial', 'serienummer', 'serialnumber', 'sn'] },
  '30': { name: 'aantal', aka: ['aantal', 'qty', 'quantity', 'hoeveelheid'], num: true },
  '37': { name: 'aantal', aka: ['aantal', 'qty', 'quantity', 'hoeveelheid'], num: true },
};

export interface Parsed { pairs: Record<string, string>; structured: boolean }

function gs1(raw: string): Record<string, string> | null {
  const re = /\((\d{2,4})\)([^(]+)/g; const out: Record<string, string> = {}; let m: RegExpExecArray | null, n = 0;
  while ((m = re.exec(raw))) { out['ai' + m[1]] = m[2].trim(); n++; }
  return n && raw.trim().startsWith('(') ? out : null;
}

export function parseCode(raw: string): Parsed {
  const text = raw.trim();
  const g = gs1(text);
  if (g) return { pairs: g, structured: true };
  if (text.startsWith('{')) {
    try { const o = JSON.parse(text); if (o && typeof o === 'object' && !Array.isArray(o)) return { pairs: Object.fromEntries(Object.entries(o).filter(([, v]) => v != null && typeof v !== 'object').map(([k, v]) => [k, String(v)])), structured: true }; } catch { /* not JSON */ }
  }
  const q = text.includes('?') && /^[a-z]+:\/\//i.test(text) ? text.split('?')[1].split('#')[0] : text;
  const parts = q.split(/[;&\n]+/).map(x => x.trim()).filter(Boolean);
  if (parts.length && parts.every(p => /^[^=:]{1,40}[=:][^=]*$/.test(p)) && parts.some(p => p.includes('='))) {
    const pairs: Record<string, string> = {};
    for (const p of parts) { const i = p.search(/[=:]/); try { pairs[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim().replace(/\+/g, ' ')); } catch { pairs[p.slice(0, i).trim()] = p.slice(i + 1).trim(); } }
    return { pairs, structured: true };
  }
  return { pairs: {}, structured: false };
}

/** 270301 / 20270301 / 2027-03-01 / 01-03-2027 → 2027-03-01, or null. GS1 dates are YYMMDD (DD = 00 means "end of month"). */
export function toIsoDate(s: string): string | null {
  const t = s.trim();
  let y: number, m: number, d: number, x: RegExpExecArray | null;
  if ((x = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t))) [y, m, d] = [+x[1], +x[2], +x[3]];
  else if ((x = /^(\d{2})[-/.](\d{2})[-/.](\d{4})$/.exec(t))) [d, m, y] = [+x[1], +x[2], +x[3]];
  else if ((x = /^(\d{4})(\d{2})(\d{2})$/.exec(t))) [y, m, d] = [+x[1], +x[2], +x[3]];
  else if ((x = /^(\d{2})(\d{2})(\d{2})$/.exec(t))) [y, m, d] = [2000 + +x[1], +x[2], +x[3]];
  else return null;
  if (m < 1 || m > 12) return null;
  if (d === 0) d = new Date(Date.UTC(y, m, 0)).getUTCDate();
  if (d < 1 || d > 31) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function coerceFor(f: Field, v: string): unknown | undefined {
  switch (f.type) {
    case 'number': { const n = Number(v.replace(',', '.')); return v.trim() !== '' && isFinite(n) ? n : undefined; }
    case 'date': return toIsoDate(v) ?? undefined;
    case 'choice': return (f.options || []).find(o => norm(o) === norm(v));
    case 'yesno': return /^(1|true|ja|yes|j|y)$/i.test(v) ? true : /^(0|false|nee|no|n)$/i.test(v) ? false : undefined;
    case 'text': case 'textarea': case 'scan': return v;
    default: return undefined; // person, record, multi, calc, section: never filled from a code
  }
}

/**
 * Which values a scanned code puts in which fields. `into` is the scan field that was used (or the first one):
 * a plain code goes there. Structured codes match their keys to field keys and labels (and, for GS1, to well-known names).
 */
export function fillFromCode(raw: string, fields: Field[], into?: string | null): { values: Record<string, unknown>; matched: number } {
  const values: Record<string, unknown> = {};
  const p = parseCode(raw);
  if (!p.structured) {
    const target = into || fields.find(f => f.type === 'scan')?.key;
    if (target) values[target] = raw.trim();
    return { values, matched: target ? 1 : 0 };
  }
  const fillable = fields.filter(f => ['text', 'textarea', 'scan', 'number', 'date', 'choice', 'yesno'].includes(f.type));
  const names = (f: Field) => new Set([norm(f.key), norm(f.label)]);
  for (const [k, v] of Object.entries(p.pairs)) {
    const ai = /^ai(\d+)$/.exec(k)?.[1];
    const g = ai ? GS1[ai] : undefined;
    const wanted = g ? new Set([norm(g.name), ...g.aka.map(norm)]) : new Set([norm(k)]);
    const hit = fillable.find(f => !(f.key in values) && [...names(f)].some(n => wanted.has(n)))
      // a GS1 article number with no better field: the scan field the user pressed
      ?? (ai === '01' ? fillable.find(f => f.type === 'scan' && !(f.key in values)) : undefined);
    if (!hit) continue;
    const c = coerceFor(hit, g?.date ? (toIsoDate(v) ?? v) : v);
    if (c !== undefined) values[hit.key] = c;
  }
  return { values, matched: Object.keys(values).length };
}
