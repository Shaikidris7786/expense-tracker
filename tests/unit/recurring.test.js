import test from 'node:test';
import assert from 'node:assert/strict';
import { monthOf, todayISO } from '../../src/dates.js';
import { dueDate, dueRecurring, RECURRING_KINDS } from '../../src/recurring.js';
import {
  STORAGE_KEY, V3_BACKUP_KEY, defaultState, loadState, addCard, addEntry, addRecurring, updateRecurring,
  deleteRecurring, markRecurringHandled, renameCategory, deleteCategory, renameCard, deleteCard,
} from '../../src/store.js';

function fakeStorage(initial = {}) {
  const data = { ...initial };
  return {
    data,
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => { data[k] = String(v); },
  };
}

test('RECURRING_KINDS excludes cardbill', () => {
  assert.deepEqual(RECURRING_KINDS, ['earning', 'spend', 'investment', 'saving', 'khairat']);
});

test('dueDate clamps the day to the month length', () => {
  assert.equal(dueDate({ day: 31 }, '2026-11'), '2026-11-30');
  assert.equal(dueDate({ day: 30 }, '2027-02'), '2027-02-28');
  assert.equal(dueDate({ day: 29 }, '2028-02'), '2028-02-29');
  assert.equal(dueDate({ day: 29 }, '2027-02'), '2027-02-28');
  assert.equal(dueDate({ day: 31 }, '2026-12'), '2026-12-31');
  assert.equal(dueDate({ day: 5 }, '2026-12'), '2026-12-05');
});

test('dueRecurring follows the Due rule', () => {
  const it = { id: 'a', day: 5, startYm: '2026-12', handledYm: '' };
  const st = (r) => ({ recurring: r });
  assert.deepEqual(dueRecurring(st([it]), '2026-12-04'), []);
  assert.deepEqual(dueRecurring(st([it]), '2026-12-05'), [it]);
  assert.deepEqual(dueRecurring(st([{ ...it, handledYm: '2026-12' }]), '2026-12-20'), []);
  assert.deepEqual(dueRecurring(st([{ ...it, handledYm: '2026-12' }]), '2027-01-05'), [{ ...it, handledYm: '2026-12' }]);
  assert.deepEqual(dueRecurring(st([{ ...it, startYm: '2027-01' }]), '2026-12-28'), []);
});

test('dueRecurring clamps day 31 in short months and orders by day then insertion', () => {
  const mk = (id, day) => ({ id, day, startYm: '2026-01', handledYm: '' });
  const r = [mk('a', 31), mk('b', 3), mk('c', 3), mk('d', 1)];
  assert.deepEqual(dueRecurring({ recurring: r }, '2026-11-30').map((i) => i.id), ['d', 'b', 'c', 'a']);
  assert.deepEqual(dueRecurring({ recurring: r }, '2026-11-29').map((i) => i.id), ['d', 'b', 'c']);
  assert.deepEqual(dueRecurring({ recurring: [mk('x', 30)] }, '2027-02-28').map((i) => i.id), ['x']);
});

const v3 = () => ({
  version: 3,
  cards: ['HDFC'],
  entries: [
    { id: 'e1', date: '2026-12-01', kind: 'spend', category: 'Food', amount: 12345, avoidable: true, note: 'lunch', createdAt: 5, paidWith: 'HDFC' },
    { id: 'e2', date: '2026-11-30', kind: 'earning', category: 'Salary', amount: 8500000, avoidable: false, note: '', createdAt: 6 },
  ],
  categories: defaultState().categories,
  khairatExempt: ['Refund'],
  fundTargets: { 'General savings': 100 },
});

test('upgrade from v3: recurring [], entries intact, backup written once, STORAGE_KEY untouched', () => {
  const raw = JSON.stringify(v3());
  const s = fakeStorage({ [STORAGE_KEY]: raw });
  const st = loadState(s);
  assert.equal(V3_BACKUP_KEY, 'expenses.v3-backup');
  assert.equal(st.version, 4);
  assert.deepEqual(st.recurring, []);
  assert.deepEqual(st.entries, v3().entries);
  assert.equal(s.data[V3_BACKUP_KEY], raw);
  assert.equal(s.data[STORAGE_KEY], raw);
  loadState(s);
  assert.equal(s.data[V3_BACKUP_KEY], raw);
  const s2 = fakeStorage({ [STORAGE_KEY]: raw, [V3_BACKUP_KEY]: 'keep me' });
  loadState(s2);
  assert.equal(s2.data[V3_BACKUP_KEY], 'keep me');
});

test('v2 and v4 data write no v3 backup; v4 loads untouched', () => {
  const s = fakeStorage({ [STORAGE_KEY]: JSON.stringify({ ...v3(), version: 2 }) });
  const st = loadState(s);
  assert.ok(!(V3_BACKUP_KEY in s.data));
  assert.deepEqual(st.recurring, []);
  const s4 = fakeStorage({ [STORAGE_KEY]: JSON.stringify(defaultState()) });
  loadState(s4);
  assert.ok(!(V3_BACKUP_KEY in s4.data));
});

test('a failing v3 backup write does not stop the load', () => {
  const raw = JSON.stringify(v3());
  const s = fakeStorage({ [STORAGE_KEY]: raw });
  s.setItem = () => { throw new Error('QuotaExceededError'); };
  const st = loadState(s);
  assert.equal(st.version, 4);
  assert.equal(st.entries.length, 2);
});

test('loadState drops invalid recurring items and keeps valid ones', () => {
  const good = { id: 'r1', kind: 'earning', category: 'Salary', amount: 100, day: 1, note: '', startYm: '2026-12', handledYm: '' };
  const bad = [
    { ...good, id: 'r2', kind: 'cardbill' }, { ...good, id: 'r3', amount: 0 }, { ...good, id: 'r4', day: 32 },
    { ...good, id: 'r5', day: 1.5 }, { ...good, id: 'r6', startYm: 'nope' }, { ...good, id: 'r7', handledYm: 5 },
    { ...good, id: 8 }, null, 'x', { ...good, id: 'r9', category: 5 },
  ];
  const raw = JSON.stringify({ ...defaultState(), recurring: [good, ...bad] });
  const st = loadState(fakeStorage({ [STORAGE_KEY]: raw }));
  assert.deepEqual(st.recurring.map((r) => r.id), ['r1']);
  const st2 = loadState(fakeStorage({ [STORAGE_KEY]: JSON.stringify({ ...defaultState(), recurring: 'junk' }) }));
  assert.deepEqual(st2.recurring, []);
});

test('loadState adds a missing recurring category to the list, like entries', () => {
  const r = { id: 'r1', kind: 'spend', category: 'Gym', amount: 100, day: 1, note: '', startYm: '2026-12', handledYm: '' };
  const st = loadState(fakeStorage({ [STORAGE_KEY]: JSON.stringify({ ...defaultState(), recurring: [r] }) }));
  assert.equal(st.recurring.length, 1);
  assert.ok(st.categories.spend.includes('Gym'));
});

test('addRecurring assigns id and startYm, normalizes, and does not touch entries', () => {
  const s0 = addCard(defaultState(), 'HDFC');
  const s = addRecurring(s0, { kind: 'spend', category: 'Food', amount: 500, day: 5, paidWith: 'HDFC', avoidable: true, note: ' rent ', startYm: '2026-12' });
  const r = s.recurring[0];
  assert.equal(typeof r.id, 'string');
  assert.equal(r.startYm, '2026-12');
  assert.equal(r.handledYm, '');
  assert.equal(r.paidWith, 'HDFC');
  assert.equal(r.avoidable, true);
  assert.equal(r.note, 'rent');
  assert.deepEqual(s.entries, []);
  const h = addRecurring(defaultState(), { kind: 'earning', category: 'Salary', amount: 5, day: 1, startYm: '2026-12', handledYm: '2026-12', paidWith: 'HDFC', avoidable: true });
  assert.equal(h.recurring[0].handledYm, '2026-12');
  assert.ok(!('paidWith' in h.recurring[0]));
  assert.equal(h.recurring[0].avoidable, false);
});

test('addRecurring validates', () => {
  const base = { kind: 'spend', category: 'Food', amount: 500, day: 5, startYm: '2026-12' };
  assert.throws(() => addRecurring(addCard(defaultState(), 'HDFC'), { ...base, kind: 'cardbill', category: 'HDFC' }), /Choose earning/);
  assert.throws(() => addRecurring(defaultState(), { ...base, day: 0 }));
  assert.throws(() => addRecurring(defaultState(), { ...base, day: 32 }));
  assert.throws(() => addRecurring(defaultState(), { ...base, day: 1.5 }));
  assert.throws(() => addRecurring(defaultState(), { ...base, amount: 0 }));
  assert.throws(() => addRecurring(defaultState(), { ...base, amount: 1.5 }));
  assert.throws(() => addRecurring(defaultState(), { ...base, category: 'Nope' }));
  assert.throws(() => addRecurring(defaultState(), { ...base, paidWith: 'Ghost' }));
  assert.throws(() => addRecurring(defaultState(), { ...base, startYm: '2026-13' }));
  assert.doesNotThrow(() => addRecurring(defaultState(), { ...base, day: 31 }));
});

test('addRecurring defaults startYm to the current local month', () => {
  const s = addRecurring(defaultState(), { kind: 'spend', category: 'Food', amount: 500, day: 5 });
  assert.equal(s.recurring[0].startYm, monthOf(todayISO()));
});

test('updateRecurring changes amount and day only, validated', () => {
  let s = addRecurring(defaultState(), { kind: 'spend', category: 'Food', amount: 500, day: 5, startYm: '2026-12' });
  const id = s.recurring[0].id;
  const s2 = updateRecurring(s, id, { amount: 900, day: 31, category: 'Travel' });
  assert.equal(s2.recurring[0].amount, 900);
  assert.equal(s2.recurring[0].day, 31);
  assert.equal(s2.recurring[0].category, 'Food');
  assert.equal(s.recurring[0].amount, 500);
  assert.throws(() => updateRecurring(s, id, { day: 0 }));
  assert.throws(() => updateRecurring(s, id, { amount: -1 }));
  assert.throws(() => updateRecurring(s, 'nope', { day: 3 }));
});

test('deleteRecurring and markRecurringHandled', () => {
  let s = addRecurring(defaultState(), { kind: 'spend', category: 'Food', amount: 500, day: 5, startYm: '2026-12' });
  const id = s.recurring[0].id;
  const m = markRecurringHandled(s, id, '2026-12');
  assert.equal(m.recurring[0].handledYm, '2026-12');
  assert.equal(s.recurring[0].handledYm, '');
  assert.throws(() => markRecurringHandled(s, 'nope', '2026-12'));
  assert.throws(() => markRecurringHandled(s, id, 'bad'));
  assert.deepEqual(deleteRecurring(m, id).recurring, []);
});

test('renameCategory and deleteCategory rewrite recurring items', () => {
  let s = addRecurring(defaultState(), { kind: 'spend', category: 'Food', amount: 500, day: 5, startYm: '2026-12' });
  s = addRecurring(s, { kind: 'earning', category: 'Salary', amount: 500, day: 1, startYm: '2026-12' });
  const r = renameCategory(s, 'spend', 'Food', 'Meals');
  assert.equal(r.recurring[0].category, 'Meals');
  assert.equal(r.recurring[1].category, 'Salary');
  const d = deleteCategory(s, 'spend', 'Food');
  assert.equal(d.recurring[0].category, 'Miscellaneous');
  assert.equal(deleteCategory(s, 'earning', 'Salary').recurring[1].category, 'Other');
  assert.equal(deleteCategory(s, 'earning', 'Salary').recurring[0].category, 'Food');
});

test('renameCard rewrites paidWith; deleteCard drops it so the item becomes Account', () => {
  let s = addCard(defaultState(), 'HDFC');
  s = addRecurring(s, { kind: 'spend', category: 'Food', amount: 500, day: 5, paidWith: 'HDFC', startYm: '2026-12' });
  const r = renameCard(s, 'HDFC', 'Visa');
  assert.equal(r.recurring[0].paidWith, 'Visa');
  const d = deleteCard(s, 'HDFC');
  assert.ok(!('paidWith' in d.recurring[0]));
  assert.deepEqual(d.cards, []);
  assert.equal(d.recurring[0].category, 'Food');
});

test('deleteCard still blocked by dues and leaves recurring alone', () => {
  let s = addCard(defaultState(), 'HDFC');
  s = addEntry(s, { date: '2026-12-01', kind: 'spend', category: 'Food', amount: 100, paidWith: 'HDFC' });
  s = addRecurring(s, { kind: 'spend', category: 'Food', amount: 500, day: 5, paidWith: 'HDFC', startYm: '2026-12' });
  const before = JSON.stringify(s.recurring);
  assert.throws(() => deleteCard(s, 'HDFC'), /Pay off/);
  assert.equal(JSON.stringify(s.recurring), before);
});
