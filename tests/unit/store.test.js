import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STORAGE_KEY, BACKUP_KEY, KINDS, FALLBACK, defaultState, loadState, saveState,
  addEntry, updateEntry, deleteEntry, addCategory, renameCategory, deleteCategory,
} from '../../src/store.js';

function fakeStorage(initial = {}) {
  const data = { ...initial };
  return {
    data,
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => { data[k] = String(v); },
  };
}

const spend = { date: '2026-12-17', kind: 'spend', category: 'Food', amount: 25000 };

test('constants', () => {
  assert.equal(STORAGE_KEY, 'expenses.v1');
  assert.equal(BACKUP_KEY, 'expenses.corrupt-backup');
  assert.deepEqual(KINDS, ['earning', 'spend', 'investment']);
  assert.deepEqual(FALLBACK, { spend: 'Miscellaneous', earning: 'Other', investment: 'Other' });
});

test('defaultState has default categories', () => {
  assert.deepEqual(defaultState(), {
    version: 1,
    entries: [],
    categories: {
      spend: ['Food', 'Travel', 'Going out', 'Shopping', 'Bills', 'Miscellaneous'],
      earning: ['Salary', 'Freelance', 'Other'],
      investment: ['Stocks', 'Mutual funds', 'Savings', 'Other'],
    },
  });
});

test('loadState on empty storage returns defaults', () => {
  assert.deepEqual(loadState(fakeStorage()), defaultState());
});

test('save then load round-trips an entry', () => {
  const s = fakeStorage();
  const state = addEntry(defaultState(), spend, 1000);
  saveState(s, state);
  assert.deepEqual(loadState(s), state);
});

test('corrupt JSON is backed up, defaults returned, storage key untouched', () => {
  const raw = '{"version":1,"entr';
  const s = fakeStorage({ [STORAGE_KEY]: raw });
  assert.deepEqual(loadState(s), defaultState());
  assert.equal(s.data[BACKUP_KEY], raw);
  assert.equal(s.data[STORAGE_KEY], raw);
});

test('non-object JSON is treated as corrupt', () => {
  const s = fakeStorage({ [STORAGE_KEY]: '[1,2]' });
  assert.deepEqual(loadState(s), defaultState());
  assert.equal(s.data[BACKUP_KEY], '[1,2]');
});

test('loadState merges missing category kinds and entries', () => {
  const s = fakeStorage({ [STORAGE_KEY]: JSON.stringify({ version: 1, entries: [], categories: { spend: ['Food', 'Miscellaneous'] } }) });
  const st = loadState(s);
  assert.deepEqual(st.categories.spend, ['Food', 'Miscellaneous']);
  assert.deepEqual(st.categories.earning, defaultState().categories.earning);
  assert.deepEqual(st.categories.investment, defaultState().categories.investment);
  const s2 = fakeStorage({ [STORAGE_KEY]: '{"version":1}' });
  assert.deepEqual(loadState(s2), defaultState());
});

test('addEntry creates entry with id, createdAt, defaults', () => {
  const next = addEntry(defaultState(), { ...spend, avoidable: true, note: '  lunch ' }, 5);
  const e = next.entries[0];
  assert.match(e.id, /^[0-9a-f-]{36}$/);
  assert.equal(e.createdAt, 5);
  assert.equal(e.avoidable, true);
  assert.equal(e.note, 'lunch');
  assert.equal(addEntry(defaultState(), spend).entries[0].note, '');
});

test('avoidable is false for non-spend', () => {
  const e = addEntry(defaultState(), { date: '2026-12-17', kind: 'earning', category: 'Salary', amount: 100, avoidable: true }).entries[0];
  assert.equal(e.avoidable, false);
});

test('addEntry rejects invalid fields', () => {
  const st = defaultState();
  assert.throws(() => addEntry(st, { ...spend, amount: 0 }), Error);
  assert.throws(() => addEntry(st, { ...spend, amount: 12.5 }), Error);
  assert.throws(() => addEntry(st, { ...spend, amount: -5 }), Error);
  assert.throws(() => addEntry(st, { ...spend, date: '2026-02-30' }), Error);
  assert.throws(() => addEntry(st, { ...spend, kind: 'gift' }), Error);
  assert.throws(() => addEntry(st, { ...spend, category: 'Salary' }), Error);
  assert.throws(() => addEntry(st, { ...spend, category: 'Nope' }), /category/i);
});

test('addEntry does not mutate input', () => {
  const prev = defaultState();
  const next = addEntry(prev, spend);
  assert.notEqual(next, prev);
  assert.equal(prev.entries.length, 0);
  assert.equal(next.entries.length, 1);
});

test('updateEntry keeps id and createdAt, changes amount', () => {
  const st = addEntry(defaultState(), { ...spend, avoidable: true }, 7);
  const id = st.entries[0].id;
  const next = updateEntry(st, id, { amount: 99900 });
  assert.equal(next.entries[0].amount, 99900);
  assert.equal(next.entries[0].id, id);
  assert.equal(next.entries[0].createdAt, 7);
  assert.equal(st.entries[0].amount, 25000);
});

test('updateEntry to investment clears avoidable', () => {
  const st = addEntry(defaultState(), { ...spend, avoidable: true });
  const next = updateEntry(st, st.entries[0].id, { kind: 'investment', category: 'Stocks' });
  assert.equal(next.entries[0].kind, 'investment');
  assert.equal(next.entries[0].avoidable, false);
});

test('updateEntry validates merged result and unknown id', () => {
  const st = addEntry(defaultState(), spend);
  const id = st.entries[0].id;
  assert.throws(() => updateEntry(st, id, { kind: 'investment' }), /category/i);
  assert.throws(() => updateEntry(st, id, { amount: 0 }), Error);
  assert.throws(() => updateEntry(st, 'nope', { amount: 5 }), Error);
});

test('deleteEntry removes only that id', () => {
  let st = addEntry(defaultState(), spend);
  st = addEntry(st, { ...spend, amount: 1 });
  const [a, b] = st.entries;
  const next = deleteEntry(st, a.id);
  assert.deepEqual(next.entries.map((e) => e.id), [b.id]);
  assert.equal(st.entries.length, 2);
});

test('deleteCategory moves entries to fallback; fallback cannot be deleted', () => {
  let st = addEntry(defaultState(), spend);
  st = addEntry(st, { ...spend, category: 'Travel' });
  const next = deleteCategory(st, 'spend', 'Food');
  assert.ok(!next.categories.spend.includes('Food'));
  assert.deepEqual(next.entries.map((e) => e.category), ['Miscellaneous', 'Travel']);
  assert.ok(st.categories.spend.includes('Food'));
  assert.throws(() => deleteCategory(st, 'spend', 'Miscellaneous'), Error);
  assert.throws(() => deleteCategory(st, 'earning', 'Other'), Error);
  assert.throws(() => deleteCategory(st, 'spend', 'Nope'), Error);
});

test('renameCategory renames on entries; duplicates throw', () => {
  const st = addEntry(defaultState(), spend);
  const next = renameCategory(st, 'spend', 'Food', ' Groceries ');
  assert.equal(next.entries[0].category, 'Groceries');
  assert.ok(next.categories.spend.includes('Groceries'));
  assert.ok(!next.categories.spend.includes('Food'));
  assert.equal(st.entries[0].category, 'Food');
  assert.throws(() => renameCategory(st, 'spend', 'Food', 'travel'), Error);
  assert.throws(() => renameCategory(st, 'spend', 'Food', ' '), Error);
  assert.throws(() => renameCategory(st, 'spend', 'Nope', 'X'), Error);
});

test('renameCategory only affects entries of that kind', () => {
  let st = addEntry(defaultState(), { date: '2026-12-17', kind: 'earning', category: 'Other', amount: 1 });
  st = addEntry(st, { date: '2026-12-17', kind: 'investment', category: 'Other', amount: 1 });
  const next = renameCategory(st, 'earning', 'Other', 'Misc income');
  assert.deepEqual(next.entries.map((e) => e.category), ['Misc income', 'Other']);
});

test('addCategory trims, rejects empty and case-insensitive duplicates', () => {
  const st = defaultState();
  const next = addCategory(st, 'spend', '  Pets ');
  assert.equal(next.categories.spend.at(-1), 'Pets');
  assert.ok(!st.categories.spend.includes('Pets'));
  assert.throws(() => addCategory(st, 'spend', '   '), Error);
  assert.throws(() => addCategory(st, 'spend', 'food'), Error);
  assert.throws(() => addCategory(st, 'gift', 'x'), Error);
});

test('updateEntry lets an entry keep a category removed from the list, but not switch to one', () => {
  const st = addEntry(defaultState(), spend);
  const id = st.entries[0].id;
  const gone = { ...st, categories: { ...st.categories, [st.entries[0].kind]: ['Miscellaneous'] } };
  assert.doesNotThrow(() => updateEntry(gone, id, { note: 'x' }));
  assert.throws(() => updateEntry(gone, id, { category: 'Nope' }), /category/i);
});

const good = { id: 'g', date: '2026-12-01', kind: 'spend', category: 'Food', amount: 100, avoidable: false, note: 'n', createdAt: 5 };

test('loadState drops malformed entries, backs up the raw original once', () => {
  const bad = [null, 5, { ...good, id: 7 }, { ...good, date: '2026-13-01' }, { ...good, kind: 'gift' },
    { ...good, category: 3 }, { ...good, amount: 1.5 }, { ...good, amount: 0 }];
  const raw = JSON.stringify({ version: 1, entries: [good, ...bad], categories: defaultState().categories });
  const s = fakeStorage({ [STORAGE_KEY]: raw });
  const st = loadState(s);
  assert.deepEqual(st.entries, [good]);
  assert.equal(s.data[BACKUP_KEY], raw);
  assert.equal(s.data[STORAGE_KEY], raw);
  const s2 = fakeStorage({ [STORAGE_KEY]: raw, [BACKUP_KEY]: 'old' });
  loadState(s2);
  assert.equal(s2.data[BACKUP_KEY], 'old');
});

test('loadState with all-valid entries writes no backup', () => {
  const s = fakeStorage({ [STORAGE_KEY]: JSON.stringify({ version: 1, entries: [good], categories: defaultState().categories }) });
  loadState(s);
  assert.ok(!(BACKUP_KEY in s.data));
});

test('loadState coerces optional entry fields', () => {
  const s = fakeStorage({ [STORAGE_KEY]: JSON.stringify({ entries: [
    { id: 'a', date: '2026-12-01', kind: 'earning', category: 'Other', amount: 5, avoidable: true },
    { id: 'b', date: '2026-12-01', kind: 'spend', category: 'Food', amount: 5, avoidable: true, note: 4, createdAt: 'x' },
  ] }) });
  const [a, b] = loadState(s).entries;
  assert.deepEqual(a, { id: 'a', date: '2026-12-01', kind: 'earning', category: 'Other', amount: 5, avoidable: false, note: '', createdAt: 0 });
  assert.equal(b.avoidable, true);
  assert.equal(b.note, '');
  assert.equal(b.createdAt, 0);
  assert.ok(!(BACKUP_KEY in s.data));
});

test('loadState re-adds fallback and entry-referenced categories', () => {
  const s = fakeStorage({ [STORAGE_KEY]: JSON.stringify({
    entries: [{ ...good, category: 'Ghost' }],
    categories: { spend: ['Food'], earning: [], investment: ['Stocks'] },
  }) });
  const st = loadState(s);
  assert.deepEqual(st.categories.spend, ['Food', 'Miscellaneous', 'Ghost']);
  assert.deepEqual(st.categories.earning, ['Other']);
  assert.deepEqual(st.categories.investment, ['Stocks', 'Other']);
});
