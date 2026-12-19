import { describe, it, expect } from 'vitest';
import { finalize, compute, formProblems } from '../shared/logic';
import type { FormBody } from '../shared/model';

const none = () => null;
describe('form elements', () => {
  const form: FormBody = { kind: 'step', fields: [
    { key: 'mail', label: 'Mail', type: 'email', required: true },
    { key: 'tel', label: 'Tel', type: 'phone' },
    { key: 'prijs', label: 'Prijs', type: 'amount', min: 0 },
    { key: 'uitleg', label: '', type: 'info', text: 'Lees dit' },
  ] };
  it('accepts good input and rounds amounts to cents', () => {
    const r = finalize(form, { mail: ' a@b.nl ', tel: '+31 6 1234 5678', prijs: '12.345' }, {}, none);
    expect(r.ok).toBe(true); expect(r.data.mail).toBe('a@b.nl'); expect(r.data.prijs).toBe(12.35);
  });
  it('rejects a bad e-mail, phone and negative amount', () => {
    const r = finalize(form, { mail: 'geen', tel: 'abc', prijs: -1 }, {}, none);
    expect(r.errors).toMatchObject({ mail: 'email', tel: 'phone', prijs: 'min:0' });
  });
  it('info elements hold no value', () => {
    const r = finalize(form, { mail: 'a@b.nl' }, {}, none);
    expect('uitleg' in r.data).toBe(false);
  });
});
describe('editable when', () => {
  const form: FormBody = { kind: 'step', fields: [
    { key: 'status', label: 'Status', type: 'choice', options: ['open', 'dicht'] },
    { key: 'reden', label: 'Reden', type: 'text', editWhen: { clauses: [{ field: 'status', op: 'eq', value: 'dicht' }] } },
  ] };
  it('is editable only while the rule holds', () => {
    expect(compute(form, { status: 'open' }).editable.reden).toBe(false);
    expect(compute(form, { status: 'dicht' }).editable.reden).toBe(true);
    expect(compute(form, { status: 'open' }).editable.status).toBe(true);
  });
  it('the server keeps the stored value of a field that is not editable', () => {
    const r = finalize(form, { status: 'open', reden: 'gehackt' }, {}, none, { status: 'open', reden: 'oud' });
    expect(r.data.reden).toBe('oud');
    const ok = finalize(form, { status: 'dicht', reden: 'nieuw' }, {}, none, { status: 'open', reden: 'oud' });
    expect(ok.data.reden).toBe('nieuw');
  });
  it('a rule on an unknown field is a problem', () => {
    const bad: FormBody = { kind: 'step', fields: [{ key: 'a', label: 'A', type: 'text', editWhen: { clauses: [{ field: 'nope', op: 'eq', value: 1 }] } }] };
    expect(formProblems(bad).join(' ')).toMatch(/editable when/);
  });
});

describe('conditions with groups', () => {
  const c = { any: false, clauses: [{ field: 'a', op: 'eq', value: 1 }, { any: true, clauses: [{ field: 'b', op: 'eq', value: 2 }, { field: 'c', op: 'eq', value: 3 }] }] } as never;
  it('A and (B or C)', async () => {
    const { holds, condProblems } = await import('../shared/logic');
    expect(holds(c, { a: 1, b: 2 })).toBe(true); expect(holds(c, { a: 1, c: 3 })).toBe(true);
    expect(holds(c, { a: 1 })).toBe(false); expect(holds(c, { a: 0, b: 2 })).toBe(false);
    expect(condProblems(c, new Set(['a', 'b']))).toHaveLength(1);
  });
});
