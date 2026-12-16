// Code 128 (set B) as SVG. Set B covers every printable ASCII character: letters, digits, dashes – what a label needs.
const P = ('212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112').split(' ');
export const START_B = 104, STOP = 106;

/** The symbol values (start, data, checksum, stop). Throws for characters outside ASCII 32–126. */
export function code128Values(text: string): number[] {
  const v = [START_B];
  for (const ch of text) { const c = ch.charCodeAt(0); if (c < 32 || c > 126) throw new Error('unsupported character'); v.push(c - 32); }
  let sum = START_B;
  for (let i = 1; i < v.length; i++) sum += v[i] * i;
  v.push(sum % 103, STOP);
  return v;
}
/** Module widths for the whole symbol, bar first, alternating bar/space. */
export function code128Modules(text: string): number[] { return code128Values(text).flatMap(x => [...P[x]].map(Number)); }
export const printable = (s: string) => /^[\x20-\x7e]+$/.test(s);

export function code128Svg(text: string, o: { height?: number } = {}): string {
  const mods = code128Modules(text), quiet = 10, h = o.height ?? 60;
  const w = mods.reduce((a, b) => a + b, 0) + quiet * 2;
  let x = quiet, bar = true, d = '';
  for (const m of mods) { if (bar) d += `M${x} 0h${m}v${h}h-${m}z`; x += m; bar = !bar; }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" shape-rendering="crispEdges" role="img" aria-label="${text.replace(/[&<>"]/g, '')}"><rect width="${w}" height="${h}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}
