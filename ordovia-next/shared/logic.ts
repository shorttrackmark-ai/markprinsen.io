// Ordovia Next – pure logic shared by the Worker (enforced) and the browser (instant feedback).
import { expr } from './expr';
import type { Cond, Clause, Field, FormBody, ProcessBody, Step, Assignee } from './model';
import { KEY_RE, isLayout, isFile, isGroup, type FileRef } from './model';

type Ctx = Record<string, unknown>;

// ---------------------------------------------------------------- values & conditions
export function get(ctx: Ctx, path: string): unknown {
  if (path in ctx) return ctx[path];
  let v: unknown = ctx;
  for (const p of path.split('.')) { if (v == null || typeof v !== 'object') return null; v = (v as Ctx)[p]; }
  return v ?? null;
}
const isEmpty = (v: unknown) => v == null || v === '' || v === false || (Array.isArray(v) && v.length === 0);
const num = (v: unknown) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' && !isNaN(Number(v)) ? Number(v) : null);

function cmp(a: unknown, b: unknown): number | null {
  const x = num(a), y = num(b);
  if (x != null && y != null) return x - y;
  if (a == null || b == null) return null;
  return String(a).localeCompare(String(b), 'nl', { sensitivity: 'base' });
}

export function clause(c: Clause, ctx: Ctx): boolean {
  const v = get(ctx, c.field);
  switch (c.op) {
    case 'filled': return !isEmpty(v);
    case 'empty': return isEmpty(v);
    case 'eq': return Array.isArray(v) ? v.map(String).includes(String(c.value)) : cmp(v, c.value) === 0 || (typeof v === 'boolean' && String(v) === String(c.value));
    case 'ne': return !clause({ ...c, op: 'eq' }, ctx);
    case 'contains': return Array.isArray(v) ? v.map(String).includes(String(c.value)) : String(v ?? '').toLowerCase().includes(String(c.value ?? '').toLowerCase());
    default: {
      const d = cmp(v, c.value);
      if (d == null) return false;
      return c.op === 'gt' ? d > 0 : c.op === 'gte' ? d >= 0 : c.op === 'lt' ? d < 0 : d <= 0;
    }
  }
}

/** A condition holds when all (or with `any`, one of) its clauses hold. An empty condition always holds. */
export function holds(cond: Cond | null | undefined, ctx: Ctx): boolean {
  if (!cond) return true;
  if (cond.formula && cond.formula.trim()) return expr.truthy(expr.safe(cond.formula, ctx, false as never));
  const cs = cond.clauses || [];
  if (!cs.length) return true;
  const one = (c: Clause | Cond): boolean => (isGroup(c) ? holds(c, ctx) : clause(c, ctx));
  return cond.any ? cs.some(one) : cs.every(one);
}

export function condProblems(cond: Cond | null | undefined, known: Set<string>): string[] {
  if (!cond) return [];
  if (cond.formula) { const e = expr.check(cond.formula); return e ? [`formula: ${e}`] : []; }
  return (cond.clauses || []).flatMap(c => isGroup(c) ? condProblems(c, known) : c.field && !known.has(c.field.split('.')[0]) ? [`“${c.field}” does not exist (any more)`] : []);
}

// ---------------------------------------------------------------- forms
export interface Lookup { label: string; data: Ctx }
export interface Finalized { data: Ctx; errors: Record<string, string>; ok: boolean }

function coerce(f: Field, v: unknown): { value: unknown; error?: string } {
  if (v === undefined || v === null || v === '') return { value: f.type === 'yesno' ? false : f.type === 'multi' ? [] : null };
  switch (f.type) {
    case 'number': { const n = num(v); return n == null ? { value: null, error: 'number' } : { value: n }; }
    case 'amount': { const n = num(v); return n == null ? { value: null, error: 'number' } : { value: Math.round(n * 100) / 100 }; }
    case 'email': { const s = String(v).trim(); return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s) ? { value: s } : { value: null, error: 'email' }; }
    case 'phone': { const s = String(v).trim(); return /^\+?[0-9 ()\-./]{6,20}$/.test(s) ? { value: s } : { value: null, error: 'phone' }; }
    case 'time': return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(v)) ? { value: String(v) } : { value: null, error: 'time' };
    case 'datetime': return /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d/.test(String(v)) ? { value: String(v).slice(0, 16) } : { value: null, error: 'date' };
    case 'url': { try { const u = new URL(String(v).trim()); return u.protocol === 'http:' || u.protocol === 'https:' ? { value: u.toString() } : { value: null, error: 'url' }; } catch { return { value: null, error: 'url' }; } }
    case 'color': return /^#[0-9a-fA-F]{6}$/.test(String(v)) ? { value: String(v).toLowerCase() } : { value: null, error: 'color' };
    case 'slider': { const n = num(v); if (n == null) return { value: null, error: 'number' }; return { value: Math.min(f.max ?? 100, Math.max(f.min ?? 0, n)) }; }
    case 'rating': { const n = num(v); const top = f.max ?? 5; return n != null && Number.isInteger(n) && n >= 1 && n <= top ? { value: n } : { value: null, error: 'number' }; }
    case 'file': case 'photo': case 'signature': {
      const a = (Array.isArray(v) ? v : [v]) as Partial<FileRef>[];
      if (!a.every(x => x && typeof x === 'object' && Number.isInteger(x.id) && (x.id as number) > 0)) return { value: null, error: 'file' };
      const max = f.type === 'file' && f.multiple ? 20 : 1;
      return a.length > max ? { value: null, error: 'file' } : { value: a.map(x => ({ id: x.id as number, name: '', mime: '', size: 0 })) };
    }
    case 'yesno': return { value: v === true || v === 'true' || v === 1 || v === 'yes' };
    case 'date': return /^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? { value: String(v) } : { value: null, error: 'date' };
    case 'choice': return (f.options || []).includes(String(v)) ? { value: String(v) } : { value: null, error: 'option' };
    case 'multi': { const a = (Array.isArray(v) ? v : [v]).map(String); return a.every(x => (f.options || []).includes(x)) ? { value: a } : { value: [], error: 'option' }; }
    case 'person': case 'record': {
      if (f.multiple) { const a = (Array.isArray(v) ? v : [v]).map(Number); return a.every(n => Number.isInteger(n) && n > 0) ? { value: [...new Set(a)] } : { value: [], error: 'option' }; }
      const n = Number(v); return Number.isInteger(n) && n > 0 ? { value: n } : { value: null, error: 'option' };
    }
    default: return { value: String(v).slice(0, 20000) };
  }
}

/** Calculations and visibility, given raw input and context (process data, linked records). */
export function compute(form: FormBody, input: Ctx, context: Ctx = {}) {
  const values: Ctx = { ...input };
  const ctx = () => ({ ...context, ...values });
  for (let pass = 0; pass < 3; pass++) for (const f of form.fields) if (f.type === 'calc') values[f.key] = expr.safe(f.formula || '', ctx(), null);
  const visible: Record<string, boolean> = {}, editable: Record<string, boolean> = {};
  for (const f of form.fields) { visible[f.key] = holds(f.showWhen, ctx()); editable[f.key] = !f.editWhen || holds(f.editWhen, ctx()); }
  return { values, visible, editable, ctx: ctx() };
}

/** Error codes; the UI translates them. */
export function validate(form: FormBody, values: Ctx, visible: Record<string, boolean>, ctx: Ctx): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const f of form.fields) {
    if (isLayout(f) || f.type === 'calc' || !visible[f.key]) continue;
    const v = values[f.key];
    if (f.required && isEmpty(v)) { errors[f.key] = 'required'; continue; }
    if (isEmpty(v)) continue;
    if (f.type === 'number') {
      if (f.min != null && (v as number) < f.min) errors[f.key] = `min:${f.min}`;
      else if (f.max != null && (v as number) > f.max) errors[f.key] = `max:${f.max}`;
    } else if (f.type === 'amount' || f.type === 'slider') {
      if (f.min != null && (v as number) < f.min) errors[f.key] = `min:${f.min}`;
      else if (f.max != null && (v as number) > f.max) errors[f.key] = `max:${f.max}`;
    } else if (f.type === 'text' || f.type === 'textarea' || f.type === 'scan') {
      const n = String(v).length;
      if (f.min != null && n < f.min) errors[f.key] = `minlen:${f.min}`;
      else if (f.max != null && n > f.max) errors[f.key] = `maxlen:${f.max}`;
    }
    if (!errors[f.key] && f.rule && !holds(f.rule, ctx)) errors[f.key] = 'rule:' + (f.ruleMessage || '');
  }
  return errors;
}

/** The server-side pipeline: coerce → resolve links → compute → validate → drop hidden values. */
/** The reference of a run: the process code and the run's own number, e.g. INK-0007 (without a code: #0007). */
export const runRef = (code: string | null | undefined, seq: number | null | undefined) => (code?.trim() ? code.trim() + '-' : '#') + String(seq ?? 0).padStart(4, '0');

/** `before` is what is stored now: fields that are not editable (editWhen) keep that value, whatever the client sends. */
export function finalize(form: FormBody, input: Ctx, context: Ctx, lookup: (f: Field, id: number) => Lookup | null, before?: Ctx): Finalized {
  const res = finalizeOnce(form, input, context, lookup);
  if (!before) return res;
  const { editable } = compute(form, res.data, context);
  const locked = form.fields.filter(f => !isLayout(f) && f.type !== 'calc' && !editable[f.key] && JSON.stringify(res.data[f.key] ?? null) !== JSON.stringify(before[f.key] ?? null));
  if (!locked.length) return res;
  const next: Ctx = { ...input };
  for (const f of locked) next[f.key] = before[f.key] ?? null;
  return finalizeOnce(form, next, context, lookup);
}
function finalizeOnce(form: FormBody, input: Ctx, context: Ctx, lookup: (f: Field, id: number) => Lookup | null): Finalized {
  const raw: Ctx = {}, errors: Record<string, string> = {}, linked: Ctx = {};
  for (const f of form.fields) {
    if (isLayout(f) || f.type === 'calc') continue;
    const c = coerce(f, input?.[f.key]);
    raw[f.key] = c.value;
    if (c.error) errors[f.key] = c.error;
    if (isFile(f) && Array.isArray(c.value)) {
      // the stored file is the truth: its name, type and size come from the lookup, not from the client
      const refs: unknown[] = [];
      for (const r of c.value as FileRef[]) { const hit = lookup(f, r.id); if (hit) refs.push(hit.data); else errors[f.key] = 'file'; }
      raw[f.key] = errors[f.key] ? null : refs;
    }
    if ((f.type === 'person' || f.type === 'record') && f.multiple) {
      const ids = (Array.isArray(c.value) ? c.value : []) as number[], labels: string[] = [];
      for (const id of ids) { const hit = lookup(f, id); if (hit) labels.push(hit.label); else errors[f.key] = 'option'; }
      raw[f.key + '_label'] = labels;
      continue;
    }
    if ((f.type === 'person' || f.type === 'record') && c.value != null) {
      const hit = lookup(f, c.value as number);
      if (!hit) { errors[f.key] = 'option'; raw[f.key] = null; continue; }
      raw[f.key + '_label'] = hit.label;
      // flattened (supplier.country) so the field's own value (the id) does not shadow the linked data
      for (const [k, val] of Object.entries(hit.data)) linked[f.key + '.' + k] = val;
    }
  }
  const { values, visible, ctx } = compute(form, raw, { ...context, ...linked });
  const v = validate(form, values, visible, ctx);
  for (const k in v) if (!errors[k]) errors[k] = v[k];
  const data: Ctx = {};
  for (const f of form.fields) {
    if (isLayout(f)) continue;
    data[f.key] = visible[f.key] ? values[f.key] ?? null : null;
    if (f.type === 'person' || f.type === 'record') data[f.key + '_label'] = visible[f.key] ? values[f.key + '_label'] ?? null : null;
  }
  return { data, errors, ok: Object.keys(errors).length === 0 };
}

export function formProblems(form: FormBody): string[] {
  const out: string[] = [], keys = new Set<string>();
  for (const f of form.fields) {
    if (!KEY_RE.test(f.key)) out.push(`Field “${f.label}”: the key may only contain lower-case letters, digits and _`);
    if (keys.has(f.key)) out.push(`Field key “${f.key}” is used twice`);
    keys.add(f.key);
  }
  for (const f of form.fields) {
    if ((f.type === 'choice' || f.type === 'multi') && !(f.options || []).length) out.push(`“${f.label}” needs at least one option`);
    if (f.type === 'calc') { const e = expr.check(f.formula || ''); if (e) out.push(`“${f.label}”: ${e}`); }
    if (f.type === 'record' && !f.recordForm) out.push(`“${f.label}”: choose the register it links to`);
    for (const p of condProblems(f.showWhen, keys)) out.push(`“${f.label}” show when: ${p}`);
    for (const p of condProblems(f.editWhen, keys)) out.push(`“${f.label}” editable when: ${p}`);
    for (const p of condProblems(f.rule, keys)) out.push(`“${f.label}” rule: ${p}`);
  }
  return out;
}

// ---------------------------------------------------------------- processes
/** The step that follows `step` when no route matches. */
export function fallthrough(p: ProcessBody, step: Step): Step | null {
  if (step.type === 'end' || step.next === '') return null;
  if (step.next) return p.steps.find(s => s.id === step.next) || null;
  const i = p.steps.indexOf(step);
  return p.steps[i + 1] || null;
}
export function nextStep(p: ProcessBody, step: Step, data: Ctx): Step | null {
  for (const r of step.routes || []) if (holds(r.when, data)) return p.steps.find(s => s.id === r.goto) || null;
  return fallthrough(p, step);
}
export function successors(p: ProcessBody, step: Step): string[] {
  const out = new Set<string>((step.routes || []).map(r => r.goto));
  const f = fallthrough(p, step);
  if (f) out.add(f.id);
  return [...out];
}

/** Structural checks before a process may be published. Returns readable problems. */
export function processProblems(p: ProcessBody, forms: { id: number; status: string; fields: Field[]; kind?: string }[]): string[] {
  const out: string[] = [];
  const ids = new Set(p.steps.map(s => s.id));
  if (!p.steps.length) return ['The process has no steps yet.'];
  if (!p.steps.some(s => s.type === 'end')) out.push('Add an end step, so every case gets an outcome.');
  const last = p.steps[p.steps.length - 1];
  if (last.type !== 'end' && !last.next && !(last.routes || []).length) out.push(`“${last.name}” is the last step but not an end step.`);
  // which data names exist at all (start form + step forms + automation)
  const known = new Set<string>(['starter', 'decision', 'comment']);
  const fieldsOf = (id: number | null | undefined) => forms.find(f => f.id === id)?.fields || [];
  for (const f of fieldsOf(p.startForm)) known.add(f.key);
  for (const s of p.steps) { for (const f of fieldsOf(s.formId)) known.add(f.key); for (const a of s.set || []) known.add(a.key); if (s.type === 'register' && s.register?.as) { known.add(s.register.as); for (const rf of fieldsOf(s.register.form)) known.add(s.register.as + '.' + rf.key); } }
  if (p.startForm && !forms.some(f => f.id === p.startForm && f.status === 'active')) out.push('The request form is not published.');
  for (const s of p.steps) {
    if (!s.name.trim()) out.push('A step has no name.');
    if (s.type === 'task' && s.formId && !forms.some(f => f.id === s.formId && f.status === 'active')) out.push(`“${s.name}” uses a form that is not published.`);
    if (s.type === 'register') out.push(...registerProblems(s, forms));
    if ((s.type === 'task' || s.type === 'approval') && !s.assignee) out.push(`“${s.name}”: choose who does this.`);
    if (s.assignee?.kind === 'field' && !known.has(s.assignee.field)) out.push(`“${s.name}”: the field “${s.assignee.field}” does not exist.`);
    for (const r of s.routes || []) {
      if (!ids.has(r.goto)) out.push(`“${s.name}” has a route to a removed step.`);
      for (const pr of condProblems(r.when, known)) out.push(`“${s.name}” route: ${pr}`);
    }
    if (s.next && !ids.has(s.next)) out.push(`“${s.name}” continues to a removed step.`);
    if (s.type !== 'end' && !successors(p, s).length) out.push(`“${s.name}”: nothing follows after this block. Connect it to a next block or to an end.`);
    for (const a of s.set || []) { const e = expr.check(a.formula); if (e) out.push(`“${s.name}” ${a.key}: ${e}`); }
  }
  // reachability from the first step, and every step must be able to reach an end
  const reach = new Set<string>(); const stack = [p.steps[0].id];
  while (stack.length) { const id = stack.pop()!; if (reach.has(id)) continue; reach.add(id); const s = p.steps.find(x => x.id === id); if (s) stack.push(...successors(p, s)); }
  for (const s of p.steps) if (!reach.has(s.id)) out.push(`“${s.name}” can never be reached.`);
  const canEnd = new Set(p.steps.filter(s => s.type === 'end').map(s => s.id));
  for (let changed = true; changed;) { changed = false; for (const s of p.steps) if (!canEnd.has(s.id) && successors(p, s).some(x => canEnd.has(x))) { canEnd.add(s.id); changed = true; } }
  for (const s of p.steps) if (reach.has(s.id) && !canEnd.has(s.id)) out.push(`From “${s.name}” the process can never finish (a loop without exit).`);
  return [...new Set(out)];
}

function registerProblems(s: Step, forms: { id: number; status: string; fields: Field[]; kind?: string }[]): string[] {
  const out: string[] = [], r = s.register, n = `“${s.name}”: `;
  if (!r || !r.form) return [n + 'choose the class (register) to work with.'];
  const f = forms.find(x => x.id === r.form);
  if (!f || f.status !== 'active' || (f.kind && f.kind !== 'register')) return [n + 'the class is not published.'];
  const keys = new Set(f.fields.filter(x => !isLayout(x) && x.type !== 'calc').map(x => x.key));
  if (r.as && !KEY_RE.test(r.as)) out.push(n + 'the name for the item may only contain lower-case letters, digits and _');
  if (r.mode === 'find') {
    if (!r.match || (r.match !== '@id' && !keys.has(r.match))) out.push(n + 'choose the field to look up by.');
    const e = expr.check(r.value || ''); if (!(r.value || '').trim()) out.push(n + 'say which value to look for.'); else if (e) out.push(n + 'value: ' + e);
    if (!r.as) out.push(n + 'give the found item a name.');
  } else {
    if (r.mode === 'update' && !(r.target || '').trim()) out.push(n + 'choose which item to change.');
    if (!(r.map || []).length) out.push(n + 'add at least one field to fill.');
    for (const m of r.map || []) { if (!keys.has(m.field)) out.push(n + `the field “${m.field}” does not exist in the class.`); const e = expr.check(m.value || ''); if (!(m.value || '').trim()) out.push(n + `“${m.field}” has no value.`); else if (e) out.push(n + `“${m.field}”: ${e}`); }
    if (r.mode === 'create' && !r.as) out.push(n + 'give the new item a name, so later steps can use it.');
  }
  return out;
}

// ---------------------------------------------------------------- engine (pure)
export interface EngineIO {
  now(): string;
  createTask(step: Step, dueAt: string | null): void;
  /** run a register action; returns the values to add to the case, or an error message */
  registerAction(step: Step, data: Ctx): { values: Ctx; error?: string };
  log(kind: string, data: Ctx): void;
}
export interface CaseState { data: Ctx; status: 'open' | 'done' | 'stuck'; outcome: string | null; current: string | null }

export function addWorkdays(fromIso: string, days: number): string {
  const d = new Date(fromIso.replace(' ', 'T') + (fromIso.endsWith('Z') ? '' : 'Z'));
  let left = Math.max(0, Math.round(days));
  while (left > 0) { d.setUTCDate(d.getUTCDate() + 1); const w = d.getUTCDay(); if (w !== 0 && w !== 6) left--; }
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

/** Enter `step` and keep going until the case waits for a person or ends. */
export function enter(p: ProcessBody, step: Step | null, state: CaseState, io: EngineIO): void {
  for (let guard = 0; guard < 200; guard++) {
    if (!step) { state.status = 'stuck'; state.current = null; io.log('case.stuck', {}); return; }
    state.current = step.id;
    if (step.type === 'task' || step.type === 'approval') {
      io.createTask(step, step.dueDays ? addWorkdays(io.now(), step.dueDays) : null);
      return;
    }
    if (step.type === 'automation') {
      const changed: Ctx = {};
      for (const a of step.set || []) { const v = expr.safe(a.formula, state.data, null); state.data[a.key] = v; changed[a.key] = v; }
      io.log('step.automation', { step: step.id, name: step.name, values: changed });
    }
    if (step.type === 'register') {
      const r = io.registerAction(step, state.data);
      if (r.error) { state.status = 'stuck'; state.current = step.id; io.log('case.stuck', { step: step.id, name: step.name, reason: r.error }); return; }
      Object.assign(state.data, r.values);
      io.log('step.register', { step: step.id, name: step.name, mode: step.register?.mode, values: r.values });
    }
    if (step.type === 'end') {
      state.status = 'done'; state.outcome = step.outcome || step.name; state.current = null;
      io.log('case.done', { outcome: state.outcome });
      return;
    }
    const next = nextStep(p, step, state.data);
    if (next && (step.routes || []).length) io.log('step.route', { from: step.id, to: next.id });
    step = next;
  }
  state.status = 'stuck'; io.log('case.stuck', { reason: 'loop' });
}

/** Continue after a task in `step` was completed. */
export function proceed(p: ProcessBody, step: Step, state: CaseState, io: EngineIO): void {
  const next = nextStep(p, step, state.data);
  if (next && (step.routes || []).length) io.log('step.route', { from: step.id, to: next.id });
  enter(p, next, state, io);
}

export function assigneeText(a: Assignee | undefined, people: { id: number; name: string }[]): { key: string; arg?: string } {
  if (!a) return { key: 'assignee.none' };
  switch (a.kind) {
    case 'starter': return { key: 'assignee.starter' };
    case 'manager': return { key: 'assignee.manager' };
    case 'role': return { key: 'assignee.role', arg: a.role };
    case 'person': return { key: 'assignee.person', arg: people.find(x => x.id === a.personId)?.name || '?' };
    case 'field': return { key: 'assignee.field', arg: a.field };
  }
}
