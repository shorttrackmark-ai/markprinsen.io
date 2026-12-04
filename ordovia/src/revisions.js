// Revision rules for forms and processes: what changed between two versions, and which changes are safe.
// Pure functions (no database), so they can be tested on their own. The sentences are English; the Dutch comes from the dictionary.

const STRINGY = ['text', 'textarea', 'email', 'select', 'radio'];
/** May a field of this type become that type when records already hold data in it? */
export const typeCompatible = (from, to) => from === to || (STRINGY.includes(from) && STRINGY.includes(to)) || (from === 'number' && STRINGY.includes(to));

const real = (fields) => (fields || []).filter(f => f && f.type !== 'heading' && f.key);
const name = (f) => f.label || f.key;
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** What changed between two versions of a form. */
export function diffForm(old, nu) {
  const o = new Map(real(old.fields).map(f => [f.key, f])), n = new Map(real(nu.fields).map(f => [f.key, f]));
  const changes = [], added = [], removed = [], typeChanged = [];
  if (old.name !== nu.name) changes.push(`Form renamed to “${nu.name}”`);
  for (const [k, f] of n) if (!o.has(k)) { added.push(f); changes.push(`Field “${name(f)}” added`); }
  for (const [k, f] of o) if (!n.has(k)) { removed.push(f); changes.push(`Field “${name(f)}” removed (the data stays)`); }
  for (const [k, f] of n) {
    const p = o.get(k); if (!p) continue;
    if (p.type !== f.type) { typeChanged.push({ key: k, label: name(f), from: p.type, to: f.type }); changes.push(`Field “${name(f)}”: type changed from ${p.type} to ${f.type}`); }
    if ((p.label || '') !== (f.label || '')) changes.push(`Field “${p.label}” renamed to “${f.label}”`);
    if (!!p.required !== !!f.required) changes.push(f.required ? `Field “${name(f)}” is now required` : `Field “${name(f)}” is no longer required`);
    if (!same(p.options, f.options)) changes.push(`Field “${name(f)}”: choices changed`);
    if ((p.formula || '') !== (f.formula || '')) changes.push(`Field “${name(f)}”: calculation changed`);
    if ((p.visibleIf || '') !== (f.visibleIf || '')) changes.push(`Field “${name(f)}”: visibility rule changed`);
    if ((p.validate || '') !== (f.validate || '') || (p.pattern || '') !== (f.pattern || '') || p.min !== f.min || p.max !== f.max || p.minLength !== f.minLength || p.maxLength !== f.maxLength) changes.push(`Field “${name(f)}”: input rules changed`);
  }
  if (!same(old.checks || [], nu.checks || [])) changes.push('Logic checks changed');
  const order = (m) => [...m.keys()].filter(k => (m === o ? n : o).has(k)).join();
  if (order(o) !== order(n)) changes.push('Field order changed');
  return { changes, added, removed, typeChanged };
}

/** Fields that were removed stay known, so that old records and the SQL views over them keep working. */
export function mergeRetired(retired, removed, fields) {
  const current = new Set(real(fields).map(f => f.key));
  const map = new Map((retired || []).map(r => [r.key, r]));
  for (const f of removed) map.set(f.key, { key: f.key, type: f.type, label: f.label });
  return [...map.values()].filter(r => !current.has(r.key));
}

const who = (n) => (n.assignee ? JSON.stringify(n.assignee) : '');
/** What changed between two versions of a process (steps, who does them, forms, rules). */
export function diffFlow(oldG, newG, formName = () => '') {
  const o = new Map((oldG.nodes || []).map(x => [x.id, x])), n = new Map((newG.nodes || []).map(x => [x.id, x])), changes = [];
  for (const [id, x] of n) if (!o.has(id)) changes.push(`Step “${x.name}” added`);
  for (const [id, x] of o) if (!n.has(id)) changes.push(`Step “${x.name}” removed`);
  for (const [id, x] of n) {
    const p = o.get(id); if (!p) continue;
    if (p.name !== x.name) changes.push(`Step “${p.name}” renamed to “${x.name}”`);
    if (Number(p.formId || 0) !== Number(x.formId || 0)) changes.push(`Step “${x.name}”: form changed to “${formName(x.formId) || 'none'}”`);
    if (who(p) !== who(x)) changes.push(`Step “${x.name}”: who does it changed`);
    if ((p.instructions || '') !== (x.instructions || '')) changes.push(`Step “${x.name}”: work instruction changed`);
    if (Number(p.dueHours || 0) !== Number(x.dueHours || 0)) changes.push(`Step “${x.name}”: deadline changed`);
    if (p.type === 'wait' && (p.waitAmount !== x.waitAmount || p.waitUnit !== x.waitUnit)) changes.push(`Step “${x.name}”: waiting time changed`);
    if (!same(p.docIds, x.docIds)) changes.push(`Step “${x.name}”: linked files changed`);
  }
  const edge = (e) => `${e.from}>${e.to}|${e.condition || ''}`;
  const oe = new Set((oldG.edges || []).map(edge)), ne = new Set((newG.edges || []).map(edge));
  if ([...ne].some(e => !oe.has(e)) || [...oe].some(e => !ne.has(e))) changes.push('Arrows or their rules changed');
  return changes;
}
