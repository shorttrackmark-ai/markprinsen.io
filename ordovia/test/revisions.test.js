// Revision rules: what changed, which changes are safe, and that a process can not lose a field it needs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FB } from '../src/lib.js';
import { diffForm, diffFlow, mergeRetired, typeCompatible } from '../src/revisions.js';

const F = (key, label, type = 'text', x = {}) => ({ key, label, type, ...x });
const form = (fields, extra = {}) => ({ name: 'Leave', fields, checks: [], ...extra });

test('what changed in a form is said in plain words', () => {
  const a = form([F('days', 'Days', 'number'), F('why', 'Reason', 'textarea')]);
  const b = form([F('days', 'Working days', 'number', { required: true }), F('start', 'Start date', 'date')]);
  const d = diffForm(a, b);
  assert.deepEqual(d.changes, ['Field “Start date” added', 'Field “Reason” removed (the data stays)', 'Field “Days” renamed to “Working days”', 'Field “Working days” is now required']);
  assert.equal(d.removed[0].key, 'why'); assert.equal(d.added[0].key, 'start');
  assert.deepEqual(diffForm(a, a).changes, []);
});
test('type changes: only safe ones are allowed when there are records', () => {
  assert.ok(typeCompatible('text', 'textarea') && typeCompatible('select', 'text') && typeCompatible('number', 'text'));
  assert.ok(!typeCompatible('text', 'number') && !typeCompatible('date', 'number') && !typeCompatible('checkbox', 'text'));
  assert.deepEqual(diffForm(form([F('x', 'X', 'text')]), form([F('x', 'X', 'number')])).typeChanged, [{ key: 'x', label: 'X', from: 'text', to: 'number' }]);
});
test('removed fields stay known (retired) until they come back', () => {
  const removed = [F('why', 'Reason', 'textarea')];
  const r = mergeRetired([], removed, [F('days', 'Days', 'number')]);
  assert.deepEqual(r, [{ key: 'why', type: 'textarea', label: 'Reason' }]);
  assert.deepEqual(mergeRetired(r, [], [F('why', 'Reason', 'textarea')]), [], 'back in the form: no longer retired');
});
test('what changed in a process', () => {
  const g1 = { nodes: [{ id: 's', type: 'start', name: 'Start' }, { id: 't', type: 'task', name: 'Approve', formId: 1, assignee: { type: 'initiator' } }, { id: 'e', type: 'end', name: 'Done' }], edges: [{ id: 'a', from: 's', to: 't' }, { id: 'b', from: 't', to: 'e' }] };
  const g2 = { nodes: [{ id: 's', type: 'start', name: 'Start' }, { id: 't', type: 'task', name: 'Manager approval', formId: 2, assignee: { type: 'tags', tagIds: [3] } }, { id: 'x', type: 'task', name: 'Pay', formId: 2 }, { id: 'e', type: 'end', name: 'Done' }], edges: [{ id: 'a', from: 's', to: 't' }, { id: 'b', from: 't', to: 'x' }, { id: 'c', from: 'x', to: 'e' }] };
  const names = { 2: 'Decision' };
  assert.deepEqual(diffFlow(g1, g2, (id) => names[id]), ['Step “Pay” added', 'Step “Approve” renamed to “Manager approval”', 'Step “Manager approval”: form changed to “Decision”', 'Step “Manager approval”: who does it changed', 'Arrows or their rules changed']);
  assert.deepEqual(diffFlow(g1, g1), []);
});
test('a process can not use a field that no form has (this is what stops a form change from breaking a process)', () => {
  const forms = [{ id: 1, slug: 'leave', fields: [F('days', 'Days', 'number'), F('boss', 'Boss', 'person')] }, { id: 2, slug: 'approval', fields: [F('decision', 'Decision', 'radio')] }];
  const g = (cond, field = 'boss') => ({ nodes: [{ id: 's', type: 'start', name: 'Start', formId: 1 }, { id: 'd', type: 'decision', name: 'More than 3?' }, { id: 't', type: 'task', name: 'Approve', formId: 2, assignee: { type: 'field', field } }, { id: 'e', type: 'end', name: 'Done' }],
    edges: [{ id: '1', from: 's', to: 'd' }, { id: '2', from: 'd', to: 't', condition: cond }, { id: '3', from: 'd', to: 'e' }, { id: '4', from: 't', to: 'e' }] });
  assert.deepEqual(FB.logic.lintFlow(g('days > 3'), [1, 2], forms), []);
  assert.ok(FB.logic.lintFlow(g('days > 3 and weeks > 1'), [1, 2], forms).some(e => /“weeks”, a field that no form of this process has/.test(e)));
  assert.ok(FB.logic.lintFlow(g('days > 3', 'chief'), [1, 2], forms).some(e => /“chief”/.test(e)));
  const without = [{ ...forms[0], fields: [F('boss', 'Boss', 'person')] }, forms[1]];   // the form lost the field "days"
  assert.ok(FB.logic.lintFlow(g('days > 3'), [1, 2], without).some(e => /“days”/.test(e)), 'removing a field a rule reads is caught');
  assert.deepEqual(FB.logic.lintFlow(g('days > 3'), [1, 2]), [], 'without the list of forms the check is skipped');
});

test('every sentence the revision rules can produce has a Dutch version', async () => {
  const { hasText, trText } = await import('../src/localize.js');
  const f = (k, l, t = 'text', x = {}) => ({ key: k, label: l, type: t, ...x });
  const a = { name: 'A', checks: [], fields: [f('a', 'A'), f('b', 'B', 'number'), f('c', 'C', 'select', { options: ['x'] }), f('d', 'D')] };
  const b = { name: 'B', checks: [{ rule: 'a', message: 'm' }], fields: [f('c', 'C2', 'select', { options: ['x', 'y'], required: true, visibleIf: 'a' }), f('e', 'E'), f('b', 'B', 'text', { formula: '1' }), f('a', 'A', 'text', { pattern: 'x' })] };
  const sentences = diffForm(a, b).changes;
  const g1 = { nodes: [{ id: '1', type: 'task', name: 'S', formId: 1, assignee: { type: 'initiator' }, instructions: 'a', dueHours: 1, docIds: [1] }, { id: '2', type: 'wait', name: 'W', waitAmount: 1, waitUnit: 'days' }], edges: [{ from: '1', to: '2' }] };
  const g2 = { nodes: [{ id: '1', type: 'task', name: 'S', formId: 2, assignee: { type: 'person', personId: 1 }, instructions: 'b', dueHours: 2, docIds: [2] }, { id: '2', type: 'wait', name: 'W', waitAmount: 2, waitUnit: 'hours' }, { id: '3', type: 'end', name: 'E' }], edges: [{ from: '1', to: '3' }] };
  sentences.push(...diffFlow(g1, g2, () => 'F'), ...diffFlow(g2, { nodes: [], edges: [] }));
  const missing = sentences.filter(s => !hasText(s));
  assert.deepEqual(missing, [], 'translate these');
  assert.equal(trText('Field “Days” added'), 'Veld “Days” toegevoegd');
  assert.equal(trText('This change would stop the process “Zzz” from working: The rule on the arrow “A → B” uses “qqq”, a field that no form of this process has.'),
    'Met deze wijziging zou de procedure “Zzz” niet meer werken: De regel op de pijl “A → B” gebruikt “qqq”, een veld dat geen enkel formulier van deze procedure heeft.', 'a sentence inside a sentence');
});
