import { isGroup, type Cond } from '$shared/model';
import { t } from './i18n.svelte';

/** A condition as a readable phrase: "Werkdagen groter dan 3 & Soort is Vakantie". */
export function describeCond(c: Cond | null | undefined, label: (k: string) => string = k => k, nested = false): string {
  if (!c) return '';
  if (c.formula) return c.formula;
  const name = (k: string) => (k === 'decision' && label(k) === k ? t('b.step.approval') : label(k));
  const val = (field: string, v: unknown) => (v === true ? t('yes') : v === false ? t('no') : field === 'decision' ? t('decision.' + v) : String(v ?? ''));
  const parts = (c.clauses || []).map(x => isGroup(x) ? describeCond(x, label, true) : `${name(x.field)} ${t('op.' + x.op)}${x.op === 'filled' || x.op === 'empty' ? '' : ' ' + val(x.field, x.value)}`).filter(Boolean);
  const text = parts.join(c.any ? ' ' + t('rule.or') + ' ' : ' ' + t('rule.and') + ' ');
  return nested && parts.length > 1 ? `(${text})` : text;
}
