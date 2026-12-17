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
      const io = { now: () => '2026-12-04 09:00:00', createTask: (s: Step, due: string | null) => { tasks.push(s); log.push('due ' + due); }, log: (k: string) => log.push(k), registerAction: () => ({ values: {} }) };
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

describe('arrows on the canvas', () => {
  const p = (steps: Step[]): ProcessBody => ({ purpose: '', scope: '', startForm: null, starters: [], steps });
  it('an explicit empty next means nothing follows, and that is a problem to fix', () => {
    const body = p([{ id: 'a', type: 'task', name: 'A', assignee: { kind: 'starter' }, next: '' }, { id: 'e', type: 'end', name: 'End' }]);
    const out = processProblems(body, []);
    expect(out.some(x => x.includes('nothing follows'))).toBe(true);
    body.steps[0].next = 'e';
    expect(processProblems(body, [])).toEqual([]);
  });
  it('without an explicit next a step still goes to the following one (older processes)', () => {
    const body = p([{ id: 'a', type: 'task', name: 'A', assignee: { kind: 'starter' } }, { id: 'e', type: 'end', name: 'End' }]);
    expect(processProblems(body, [])).toEqual([]);
  });
});

describe('register steps', () => {
  const supplier = { id: 5, status: 'active', kind: 'register', fields: [{ key: 'name', label: 'Name', type: 'text' as const }, { key: 'approved', label: 'Approved', type: 'yesno' as const }] };
  const mk = (register: any): ProcessBody => ({ purpose: '', scope: '', startForm: 1, starters: [], steps: [
    { id: 'r', type: 'register', name: 'Find supplier', register, routes: [{ when: { clauses: [{ field: 'sup', op: 'empty' }] }, goto: 'no' }], next: 'ok' },
    { id: 'ok', type: 'end', name: 'Found' }, { id: 'no', type: 'end', name: 'Unknown' }] });
  const find = { form: 5, mode: 'find', match: 'name', value: 'company', as: 'sup' };
  it('accepts a correct register step and names what it knows', () => expect(processProblems(mk(find), [...forms, supplier])).toEqual([]));
  it('looks up the chosen item itself (@id) and knows the fields of the found item', () => {
    const p = mk({ form: 5, mode: 'find', match: '@id', value: 'machine', as: 'sup' });
    p.steps.push({ id: 'fix', type: 'task', name: 'Repair', assignee: { kind: 'field', field: 'sup.name' }, next: 'ok' });
    p.steps[0].next = 'fix';
    expect(processProblems(p, [...forms, supplier])).toEqual([]);
    p.steps[p.steps.length - 1].assignee = { kind: 'field', field: 'sup.nope' } as any;
    expect(processProblems(p, [...forms, supplier]).some(x => x.includes('sup.nope'))).toBe(true);
  });
  it('finds mistakes in a register step', () => {
    const p = processProblems(mk({ form: 5, mode: 'update', target: '', map: [{ field: 'nope', value: '1 +' }] }), [...forms, supplier]);
    expect(p.some(x => x.includes('choose which item to change'))).toBe(true);
    expect(p.some(x => x.includes('“nope” does not exist in the class'))).toBe(true);
    expect(processProblems(mk({ form: 9, mode: 'find' }), [...forms, supplier]).some(x => x.includes('not published'))).toBe(true);
  });
  it('the engine routes on the outcome of the action and sticks when it fails', () => {
    const log: string[] = [];
    const run = (result: any) => { const p = mk(find); const st: CaseState = { data: { company: 'X' }, status: 'open', outcome: null, current: null };
      enter(p, p.steps[0], st, { now: () => '2026-12-04 09:00:00', createTask: () => {}, log: (k: string) => log.push(k), registerAction: () => result }); return st; };
    expect(run({ values: { sup: 7, 'sup.name': 'X' } })).toMatchObject({ status: 'done', outcome: 'Found' });
    expect(run({ values: { sup: null } })).toMatchObject({ status: 'done', outcome: 'Unknown' });
    expect(run({ values: {}, error: 'item_not_found' })).toMatchObject({ status: 'stuck' });
    expect(log).toContain('case.stuck');
  });
});

// ---------------------------------------------------------------- labels: codes must be readable by a real decoder
import { code128Modules, code128Values } from '../web/src/lib/code128';
import { qrMatrix } from '../web/src/lib/qr';
import { MultiFormatReader, BarcodeFormat, DecodeHintType, BinaryBitmap, HybridBinarizer, RGBLuminanceSource } from '@zxing/library';

function decodeGrid(rows: boolean[][], scale: number, quiet: number) {
  const h = rows.length, w = rows[0].length, W = (w + quiet * 2) * scale, H = (h + quiet * 2) * scale;
  const px = new Uint8ClampedArray(W * H).fill(255);
  rows.forEach((r, y) => r.forEach((on, x) => { if (on) for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) px[((y + quiet) * scale + dy) * W + (x + quiet) * scale + dx] = 0; }));
  const reader = new MultiFormatReader();
  reader.setHints(new Map<DecodeHintType, unknown>([[DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.CODE_128, BarcodeFormat.QR_CODE]], [DecodeHintType.TRY_HARDER, true]]));
  return reader.decode(new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(px, W, H)))).getText();
}
describe('labels', () => {
  it('Code 128: every pattern is 11 modules wide and the checksum is right', () => {
    expect(code128Values('A')).toEqual([104, 33, (104 + 33) % 103, 106]);
    const v = code128Values('PUMP-0042'); expect(code128Modules('PUMP-0042').reduce((a, b) => a + b, 0)).toBe((v.length - 1) * 11 + 13);
  });
  it('Code 128 is decoded by a real reader', () => {
    for (const code of ['PUMP-0042', 'A1', 'Kast 7 / plank 3']) {
      const bars: boolean[] = []; let on = true;
      for (const m of code128Modules(code)) { for (let i = 0; i < m; i++) bars.push(on); on = !on; }
      expect(decodeGrid(Array.from({ length: 40 }, () => bars), 3, 10)).toBe(code);
    }
  });
  it('QR is decoded by a real reader', () => {
    const text = 'https://ordovia-next.example/#/registers/12?r=34';
    expect(decodeGrid(qrMatrix(text), 6, 4)).toBe(text);
  });
});

// ---------------------------------------------------------------- codes → fields
import { parseCode, fillFromCode, toIsoDate } from '../shared/codes';
import type { Field } from '../shared/model';
const F = (key: string, label: string, type: Field['type'], extra: Partial<Field> = {}): Field => ({ key, label, type, ...extra });
describe('codes', () => {
  const fields = [F('naam', 'Naam', 'text'), F('code', 'Code', 'scan'), F('partij', 'Partijnummer', 'text'), F('houdbaar_tot', 'Houdbaar tot', 'date'), F('aantal', 'Aantal', 'number'), F('soort', 'Soort', 'choice', { options: ['Pomp', 'Motor'] })];
  it('a plain code goes into the scan field', () => {
    expect(fillFromCode('PUMP-0042', fields).values).toEqual({ code: 'PUMP-0042' });
    expect(fillFromCode('X', fields, 'partij').values).toEqual({ partij: 'X' });
  });
  it('JSON and key=value fill several fields, with the right types', () => {
    expect(fillFromCode('{"naam":"Pomp 3","partijnummer":"A12","aantal":"4","soort":"pomp","onbekend":1}', fields).values).toEqual({ naam: 'Pomp 3', partij: 'A12', aantal: 4, soort: 'Pomp' });
    expect(fillFromCode('naam=Motor 1;houdbaar_tot=01-03-2027;aantal=2,5', fields).values).toEqual({ naam: 'Motor 1', houdbaar_tot: '2027-03-01', aantal: 2.5 });
    expect(fillFromCode('https://x.nl/p?naam=Pomp+4&partij=B7', fields).values).toEqual({ naam: 'Pomp 4', partij: 'B7' });
  });
  it('GS1: article number, batch and expiry date land in the matching fields', () => {
    const r = fillFromCode('(01)08712345678906(10)A12(17)270301(30)12', fields);
    expect(r.values).toEqual({ code: '08712345678906', partij: 'A12', houdbaar_tot: '2027-03-01', aantal: 12 });
  });
  it('dates, and refusing what does not fit', () => {
    expect(toIsoDate('270200')).toBe('2027-02-28');
    expect(toIsoDate('20271301')).toBeNull();
    expect(fillFromCode('{"soort":"Boor"}', fields).values).toEqual({});
    expect(parseCode('HELLO:WORLD').structured).toBe(false);
  });
});

import { cleanFolder, cleanTags } from '../shared/classify';
describe('folders and tags', () => {
  it('folders are tidy paths of at most 4 levels', () => {
    expect(cleanFolder(' Inkoop / Leveranciers/ ')).toBe('Inkoop/Leveranciers');
    expect(cleanFolder('a//b///c')).toBe('a/b/c');
    expect(cleanFolder('1/2/3/4/5/6')).toBe('1/2/3/4');
    expect(cleanFolder(null)).toBe('');
  });
  it('tags are unique (ignoring case), trimmed and limited', () => {
    expect(cleanTags([' wettelijk ', 'Wettelijk', 'klant', '', 7])).toEqual(['wettelijk', 'klant', '7']);
    expect(cleanTags('nope')).toEqual([]);
    expect(cleanTags(Array.from({ length: 30 }, (_, i) => 't' + i))).toHaveLength(12);
  });
});
