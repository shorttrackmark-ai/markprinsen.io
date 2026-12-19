// App-wide reactive state: session, route and toasts.
import { api, setSignedOutHandler } from './api';
import { setLang, type Lang } from './i18n.svelte';

export interface Me { id: number; name: string; email: string; department: string | null; roles: string[]; admin: boolean; builder?: boolean }
export const session = $state<{ ready: boolean; user: Me | null; company: string; openTasks: number; microsoft: { linkedOrg: boolean; autojoin: boolean; me: boolean }; msEnabled: boolean }>({
  ready: false, user: null, company: 'Ordovia', openTasks: 0, microsoft: { linkedOrg: false, autojoin: false, me: false }, msEnabled: false,
});

export async function loadSession() {
  const [me, cfg] = await Promise.all([api.get('/me').catch(() => null), api.get('/auth/config').catch(() => ({ microsoft: false }))]);
  session.msEnabled = !!cfg.microsoft;
  if (me) {
    session.user = me.user; session.company = me.company; session.openTasks = me.openTasks; session.microsoft = me.microsoft;
    const saved = (() => { try { return localStorage.getItem('ordovia.lang'); } catch { return null; } })();
    setLang((saved || me.lang || 'nl') as Lang);
  } else session.user = null;
  session.ready = true;
}
export async function refreshCounts() { try { const me = await api.get('/me'); session.openTasks = me.openTasks; } catch { /* ignore */ } }
setSignedOutHandler(() => { session.user = null; });

// ---------------------------------------------------------------- routing (hash based: works on any static host)
function parseHash() {
  const raw = location.hash.replace(/^#/, '') || '/';
  const [path, query = ''] = raw.split('?');
  return { path: path || '/', query: new URLSearchParams(query) };
}
export const route = $state(parseHash());
addEventListener('hashchange', () => { const r = parseHash(); route.path = r.path; route.query = r.query; window.scrollTo(0, 0); });
export const go = (to: string) => { location.hash = to.startsWith('#') ? to : '#' + to; };
export function match(pattern: string, path: string): Record<string, string> | null {
  const keys: string[] = [];
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  const m = re.exec(path);
  return m ? Object.fromEntries(keys.map((k, i) => [k, decodeURIComponent(m[i + 1])])) : null;
}

/** bumped when a process or class is published or archived, so menus and tabs refresh */
export const rev = $state({ n: 0 });

// ---------------------------------------------------------------- toasts
export const toasts = $state<{ id: number; text: string; tone: 'ok' | 'danger' | 'info' }[]>([]);
let seq = 0;
export function toast(text: string, tone: 'ok' | 'danger' | 'info' = 'ok') {
  const id = ++seq;
  toasts.push({ id, text, tone });
  setTimeout(() => { const i = toasts.findIndex(t => t.id === id); if (i >= 0) toasts.splice(i, 1); }, 3600);
}

/** The organisation tree, loaded once: used for the department colours and paths everywhere. */
import type { UnitRow } from './units';
export const org = $state<{ units: UnitRow[]; loaded: boolean }>({ units: [], loaded: false });
export async function loadUnits(force = false) {
  if (org.loaded && !force) return;
  try { org.units = await api.get<UnitRow[]>('/units'); org.loaded = true; } catch { /* the colours fall back to grey */ }
}
