import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultState, addEntry } from '../../src/store.js';
import { CSV_HEADER } from '../../src/csv.js';
import { planImport, applyImport } from '../../src/importer.js';

const csv = (...lines) => [CSV_HEADER, ...lines].join('\n') + '\n';

test('unknown category is new and gets added by applyImport', () => {
  const state = defaultState();
  const plan = planImport(state, csv('2026-12-01,spend,Gym,500,no,'));
  assert.deepEqual(plan.newCategories, [{ kind: 'spend', name: 'Gym' }]);
  const next = applyImport(state, plan, { includeDuplicates: false });
  assert.ok(next.categories.spend.includes('Gym'));
  assert.equal(next.entries.length, 1);
  assert.equal(next.entries[0].category, 'Gym');
});

test('case-insensitive match maps to existing name, not new; new categories deduped', () => {
  const plan = planImport(defaultState(), csv(
    '2026-12-01,spend,food,10,no,',
    '2026-12-01,spend,Gym,10,no,',
    '2026-12-02,spend,gym,10,no,',
  ));
  assert.equal(plan.rows[0].category, 'Food');
  assert.deepEqual(plan.newCategories, [{ kind: 'spend', name: 'Gym' }]);
  assert.equal(plan.rows[2].category, 'Gym');
});

test('duplicates against existing entries', () => {
  const state = addEntry(defaultState(), { date: '2026-12-01', kind: 'spend', category: 'Food', amount: 1000, note: 'lunch' });
  const text = csv('2026-12-01,spend,food,10,no,lunch', '2026-12-01,spend,Food,10,no,other');
  const plan = planImport(state, text);
  assert.equal(plan.duplicates.length, 1);
  assert.equal(plan.rows.length, 1);
  assert.equal(plan.rows[0].note, 'other');
  assert.equal(applyImport(state, plan, { includeDuplicates: false }).entries.length, 2);
  assert.equal(applyImport(state, plan, { includeDuplicates: true }).entries.length, 3);
});

test('identical rows within the file are both kept', () => {
  const plan = planImport(defaultState(), csv('2026-12-01,spend,Food,10,no,a', '2026-12-01,spend,Food,10,no,a'));
  assert.equal(plan.rows.length, 2);
  assert.equal(plan.duplicates.length, 0);
});

test('applyImport keeps existing entries and file order', () => {
  const state = addEntry(defaultState(), { date: '2026-11-01', kind: 'earning', category: 'Salary', amount: 100 });
  const plan = planImport(state, csv('2026-12-01,spend,Food,1,no,first', '2026-12-01,spend,Food,2,no,second'));
  const next = applyImport(state, plan, { includeDuplicates: false });
  assert.equal(next.entries.length, 3);
  assert.equal(next.entries[0].id, state.entries[0].id);
  assert.ok(next.entries[1].createdAt < next.entries[2].createdAt);
  assert.deepEqual(next.entries.slice(1).map((e) => e.note), ['first', 'second']);
});

test('totals cover non-duplicate rows by kind; errors passed through', () => {
  const state = addEntry(defaultState(), { date: '2026-12-01', kind: 'spend', category: 'Food', amount: 1000 });
  const plan = planImport(state, csv(
    '2026-12-01,spend,Food,10,no,',
    '2026-12-02,spend,Food,5.50,no,',
    '2026-12-02,earning,Salary,100,no,',
    '2026-12-03,investment,Stocks,20,no,',
    'bad,spend,Food,1,no,',
  ));
  assert.deepEqual(plan.totals, { earned: 10000, spent: 550, invested: 2000 });
  assert.equal(plan.errors.length, 1);
  assert.equal(plan.duplicates.length, 1);
});

test('saving and khairat categories unknown to the state are new and added by applyImport', () => {
  const state = defaultState();
  const plan = planImport(state, csv('2026-12-01,saving,Emergency,100,no,', '2026-12-01,khairat,Charity,10,no,'));
  assert.deepEqual(plan.newCategories, [{ kind: 'saving', name: 'Emergency' }, { kind: 'khairat', name: 'Charity' }]);
  const next = applyImport(state, plan, { includeDuplicates: false });
  assert.ok(next.categories.saving.includes('Emergency'));
  assert.ok(next.categories.khairat.includes('Charity'));
  assert.deepEqual(next.entries.map((e) => [e.kind, e.category]), [['saving', 'Emergency'], ['khairat', 'Charity']]);
});
