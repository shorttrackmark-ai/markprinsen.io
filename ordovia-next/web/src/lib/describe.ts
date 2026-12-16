import type { Cond } from '$shared/model';
import { t } from './i18n.svelte';

/** A condition as a readable phrase: "Werkdagen groter dan 3 & Soort is Vakantie". */
export function describeCond(c: Cond | null | undefined, label: (k: string) => string = k => k): string {
  if (!c) return '';
  if (c.formula) return c.formula;
  const name = (k: string) => (k === 'decision' && label(k) === k ? t('b.step.approval') : label(k));
  const val = (field: string, v: unknown) => (v === true ? t('yes') : v === false ? t('no') : field === 'decision' ? t('decision.' + v) : String(v ?? ''));
  return (c.clauses || []).map(x => `${name(x.field)} ${t('op.' + x.op)}${x.op === 'filled' || x.op === 'empty' ? '' : ' ' + val(x.field, x.value)}`).join(c.any ? ' / ' : ' & ');
}
