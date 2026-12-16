import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { sha256, eventHash, verifyChain, GENESIS, type AuditEvent } from '../shared/audit';
import { holds, finalize, compute, processProblems, enter, proceed, type CaseState } from '../shared/logic';
import type { FormBody, ProcessBody, Step } from '../shared/model';

describe('audit trail', () => {
  it('sha256 matches node:crypto, including unicode and block edges', () => {
    for (const s of ['', 'abc', 'Ordovia – €1.000 · ✓', 'x'.repeat(55), 'x'.repeat(56), 'x'.repeat(64), 'y'.repeat(1000)])
      expect(sha256(s)).toBe(createHash('sha256').update(s).digest('hex'));
  });
  it('detects a changed or removed event', () => {
    const evs: AuditEvent[] = [];
    let prev = GENESIS;
    for (let i = 1; i <= 4; i++) {
      const e = { id: i, at: `2026-12-0${i} 10:00:00`, actor: 1, actor_name: 'Anna', kind: 'case.started', subject: `case:${i}`, data: { n: i }, prev };
      const full = { ...e, hash: eventHash(e) }; evs.push(full); prev = full.hash;
    }
    expect(verifyChain(evs).ok).toBe(true);
    const tampered = evs.map(e => (e.id === 2 ? { ...e, data: { n: 99 } } : e));
    expect(verifyChain(tampered)).toMatchObject({ ok: false, brokenAt: 2 });
    expect(verifyChain([evs[0], evs[2], evs[3]])).toMatchObject({ ok: false, brokenAt: 3 });
  });
});

describe('conditions', () => {
  const ctx = { days: 5, type: 'Vacation', tags: ['a', 'b'], note: '', supplier: { country: 'NL' } };
  it('evaluates the rule builder clauses', () => {
    expect(holds({ clauses: [{ field: 'days', op: 'gt', value: 3 }] }, ctx)).toBe(true);
    expect(holds({ clauses: [{ field: 'days', op: 'gt', value: '10' }] }, ctx)).toBe(false);
    expect(holds({ clauses: [{ field: 'type', op: 'eq', value: 'vacation' }] }, ctx)).toBe(true);
    expect(holds({ clauses: [{ field: 'tags', op: 'contains', value: 'b' }] }, ctx)).toBe(true);
    expect(holds({ clauses: [{ field: 'note', op: 'empty' }] }, ctx)).toBe(true);
    expect(holds({ clauses: [{ field: 'supplier.country', op: 'eq', value: 'NL' }] }, ctx)).toBe(true);
    expect(holds({ any: true, clauses: [{ field: 'days', op: 'lt', value: 1 }, { field: 'type', op: 'filled' }] }, ctx)).toBe(true);
    expect(holds({ clauses: [], formula: 'days * 2 = 10' }, ctx)).toBe(true);
    expect(holds(null, ctx)).toBe(true);
  });
});

const purchase: FormBody = { kind: 'step', fields: [
  { key: 'item', label: 'Item', type: 'text', required: true, max: 50 },
  { key: 'qty', label: 'Qty', type: 'number', required: true, min: 1 },
  { key: 'price', label: 'Price', type: 'number', required: true },
  { key: 'total', label: 'Total', type: 'calc', formula: 'qty * price' },
  { key: 'reason', label: 'Reason', type: 'textarea', required: true, showWhen: { clauses: [{ field: 'total', op: 'gt', value: 1000 }] } },
  { key: 'supplier', label: 'Supplier', type: 'record', recordForm: 9, rule: { clauses: [{ field: 'supplier.approved', op: 'eq', value: true }] }, ruleMessage: 'Not approved' },
] };
const lookup = (_f: unknown, id: number) => (id === 7 ? { label: 'Acme', data: { approved: true } } : id === 8 ? { label: 'Shady', data: { approved: false } } : null);

describe('forms', () => {
  it('recomputes on the server and ignores tampered calculations', () => {
    const r = finalize(purchase, { item: 'Desk', qty: 2, price: 100, total: 1, supplier: 7 }, {}, lookup);
    expect(r.ok).toBe(true);
    expect(r.data.total).toBe(200);
    expect(r.data.reason).toBe(null);
    expect(r.data.supplier_label).toBe('Acme');
  });
  it('requires visible fields only, checks rules and unknown links', () => {
    expect(finalize(purchase, { item: 'Desk', qty: 2, price: 600, supplier: 7 }, {}, lookup).errors).toEqual({ reason: 'required' });
    expect(finalize(purchase, { item: 'Desk', qty: 1, price: 1, supplier: 8 }, {}, lookup).errors).toEqual({ supplier: 'rule:Not approved' });
    expect(finalize(purchase, { item: 'Desk', qty: 0, price: 1, supplier: 99 }, {}, lookup).errors).toEqual({ qty: 'min:1', supplier: 'option' });
    expect(compute(purchase, { qty: 3, price: 2 }).values.total).toBe(6);
  });
});

const leave: ProcessBody = { purpose: '', scope: '', startForm: 1, starters: [], steps: [
  { id: 'check', type: 'automation', name: 'Check', set: [{ key: 'long', formula: 'days > 3' }], routes: [{ when: { clauses: [{ field: 'long', op: 'eq', value: true }] }, goto: 'approve' }], next: 'ok' },
  { id: 'approve', type: 'approval', name: 'Manager approves', assignee: { kind: 'manager' }, dueDays: 2, routes: [{ when: { clauses: [{ field: 'decision', op: 'eq', value: 'reject' }] }, goto: 'no' }] },
  { id: 'ok', type: 'end', name: 'Approved', outcome: 'Approved' },
  { id: 'no', type: 'end', name: 'Rejected', outcome: 'Rejected' },
] };
const forms = [{ id: 1, status: 'active', fields: [{ key: 'days', label: 'Days', type: 'number' as const }] }];

describe('processes', () => {
  it('accepts a correct process', () => expect(processProblems(leave, forms)).toEqual([]));
  it('finds unreachable steps, loops without exit and missing fields', () => {
    const bad: ProcessBody = { ...leave, steps: [
      { id: 'a', type: 'task', name: 'A', assignee: { kind: 'field', field: 'nope' }, next: 'b' },
      { id: 'b', type: 'automation', name: 'B', next: 'a' },
      { id: 'c', type: 'end', name: 'C' },
    ] };
    const p = processProblems(bad, forms);
    expect(p.some(x => x.includes('“nope” does not exist'))).toBe(true);
    expect(p.some(x => x.includes('“C” can never be reached'))).toBe(true);
    expect(p.some(x => x.includes('loop without exit'))).toBe(true);
  });
  it('runs: short leave ends approved, long leave waits for the manager, then routes on the decision', () => {
    const run = (days: number) => {
      const tasks: Step[] = [], log: string[] = [];
      const st: CaseState = { data: { days }, status: 'open', outcome: null, current: null };
      const io = { now: () => '2026-12-04 09:00:00', createTask: (s: Step, due: string | null) => { tasks.push(s); log.push('due ' + due); }, log: (k: string) => log.push(k) };
      enter(leave, leave.steps[0], st, io);
      return { st, tasks, log, io };
    };
    const short = run(2);
    expect(short.st).toMatchObject({ status: 'done', outcome: 'Approved' });
    const long = run(5);
    expect(long.tasks[0].id).toBe('approve');
    expect(long.log).toContain('due 2026-12-08 09:00:00'); // Friday + 2 working days = Tuesday
    long.st.data.decision = 'reject';
    proceed(leave, leave.steps[1], long.st, long.io);
    expect(long.st).toMatchObject({ status: 'done', outcome: 'Rejected' });
  });
});
