import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STORAGE_KEY, BACKUP_KEY, KINDS, FALLBACK, defaultState, loadState, saveState,
  addEntry, updateEntry, deleteEntry, addCategory, renameCategory, deleteCategory,
  setFundTarget, setKhairatExempt, V1_BACKUP_KEY, V2_BACKUP_KEY,
  categoriesFor, addCard, renameCard, deleteCard,
  V3_BACKUP_KEY, addRecurring, updateRecurring, deleteRecurring, markRecurringHandled,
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
  assert.deepEqual(KINDS, ['earning', 'spend', 'investment', 'saving', 'khairat', 'cardbill']);
  assert.ok(!Object.hasOwn(FALLBACK, 'cardbill'));
  assert.deepEqual(FALLBACK, { spend: 'Miscellaneous', earning: 'Other', investment: 'Other', saving: 'General savings', khairat: 'Other' });
});

test('defaultState has default categories', () => {
  assert.deepEqual(defaultState(), {
    version: 4,
    cards: [],
    entries: [],
    categories: {
      spend: ['Food', 'Travel', 'Going out', 'Shopping', 'Bills', 'Loan given', 'Miscellaneous'],
      earning: ['Salary', 'Freelance', 'Refund', 'Loan repaid', 'Other'],
      investment: ['Stocks', 'Mutual funds', 'Savings', 'Other'],
      saving: ['General savings'],
      khairat: ['Welfare', 'Needy', 'Mosque', 'Other'],
    },
    khairatExempt: ['Refund', 'Loan repaid'],
    fundTargets: {},
    recurring: [],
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
  assert.deepEqual(st.categories.spend, ['Food', 'Loan given', 'Miscellaneous']);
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
  assert.deepEqual(st.categories.spend, ['Food', 'Loan given', 'Miscellaneous', 'Ghost']);
  assert.deepEqual(st.categories.earning, ['Refund', 'Loan repaid', 'Other']);
  assert.deepEqual(st.categories.investment, ['Stocks', 'Other']);
});

const v1Default = () => ({
  version: 1,
  entries: [
    { id: 'a', date: '2026-11-01', kind: 'earning', category: 'Salary', amount: 5000000, avoidable: false, note: '', createdAt: 1 },
    { id: 'b', date: '2026-11-02', kind: 'spend', category: 'Food', amount: 25000, avoidable: true, note: 'x', createdAt: 2 },
    { id: 'c', date: '2026-11-03', kind: 'investment', category: 'Stocks', amount: 100000, avoidable: false, note: '', createdAt: 3 },
  ],
  categories: {
    spend: ['Food', 'Travel', 'Going out', 'Shopping', 'Bills', 'Miscellaneous'],
    earning: ['Salary', 'Freelance', 'Other'],
    investment: ['Stocks', 'Mutual funds', 'Savings', 'Other'],
  },
});

test('upgrades version 1 default data to version 2', () => {
  const v1 = v1Default();
  const s = fakeStorage({ [STORAGE_KEY]: JSON.stringify(v1) });
  const st = loadState(s);
  assert.equal(st.version, 4);
  assert.deepEqual(st.entries, v1.entries);
  assert.deepEqual(st.categories.earning, ['Salary', 'Freelance', 'Refund', 'Loan repaid', 'Other']);
  assert.deepEqual(st.categories.spend, ['Food', 'Travel', 'Going out', 'Shopping', 'Bills', 'Loan given', 'Miscellaneous']);
  assert.deepEqual(st.categories.investment, v1.categories.investment);
  assert.deepEqual(st.categories.saving, ['General savings']);
  assert.deepEqual(st.categories.khairat, ['Welfare', 'Needy', 'Mosque', 'Other']);
  assert.deepEqual(st.khairatExempt, ['Refund', 'Loan repaid']);
  assert.deepEqual(st.fundTargets, {});
  assert.equal(s.data[STORAGE_KEY], JSON.stringify(v1));
  assert.ok(!(BACKUP_KEY in s.data));
});

test('upgrade keeps custom earning categories and inserts before Other', () => {
  const v1 = v1Default();
  v1.categories.earning = ['Salary', 'Bonus', 'Other'];
  const st = loadState(fakeStorage({ [STORAGE_KEY]: JSON.stringify(v1) }));
  assert.deepEqual(st.categories.earning, ['Salary', 'Bonus', 'Refund', 'Loan repaid', 'Other']);
});

test('upgrade appends when Other / Miscellaneous are absent from the stored list', () => {
  const v1 = v1Default();
  v1.entries = [];
  v1.categories.earning = ['Salary'];
  v1.categories.spend = ['Food'];
  const st = loadState(fakeStorage({ [STORAGE_KEY]: JSON.stringify(v1) }));
  assert.ok(st.categories.earning.indexOf('Refund') > st.categories.earning.indexOf('Salary'));
  assert.ok(st.categories.earning.includes('Loan repaid') && st.categories.earning.includes('Other'));
  assert.ok(st.categories.spend.includes('Loan given') && st.categories.spend.includes('Miscellaneous'));
});

test('version 2 data is not re-seeded: a deleted Refund stays deleted', () => {
  let st = deleteCategory(defaultState(), 'earning', 'Refund');
  const s = fakeStorage();
  saveState(s, st);
  const loaded = loadState(s);
  assert.ok(!loaded.categories.earning.includes('Refund'));
  assert.deepEqual(loaded.categories.earning, ['Salary', 'Freelance', 'Loan repaid', 'Other']);
  assert.equal(loaded.version, 4);
});

test('loadState cleans khairatExempt and fundTargets without throwing', () => {
  const mk = (extra) => fakeStorage({ [STORAGE_KEY]: JSON.stringify({ version: 2, entries: [], categories: defaultState().categories, ...extra }) });
  const a = loadState(mk({ khairatExempt: ['Refund', 3, null, 'Gift'], fundTargets: { 'General savings': 5000, Bad: -1, Frac: 1.5, Str: '7' } }));
  assert.deepEqual(a.khairatExempt, ['Refund', 'Gift']);
  assert.deepEqual(a.fundTargets, { 'General savings': 5000 });
  const b = loadState(mk({ khairatExempt: 'x', fundTargets: [1, 2] }));
  assert.deepEqual(b.khairatExempt, ['Refund', 'Loan repaid']);
  assert.deepEqual(b.fundTargets, {});
  const c = loadState(mk({ khairatExempt: null, fundTargets: null }));
  assert.deepEqual(c.fundTargets, {});
});

test('setFundTarget sets and validates', () => {
  const st = defaultState();
  const next = setFundTarget(st, 'General savings', 500000);
  assert.deepEqual(next.fundTargets, { 'General savings': 500000 });
  assert.deepEqual(st.fundTargets, {});
  assert.deepEqual(setFundTarget(next, 'General savings', 0).fundTargets, { 'General savings': 0 });
  assert.throws(() => setFundTarget(st, 'Nope', 100), Error);
  assert.throws(() => setFundTarget(st, 'General savings', -1), Error);
  assert.throws(() => setFundTarget(st, 'General savings', 1.5), Error);
  assert.throws(() => setFundTarget(st, 'General savings', '5'), Error);
});

test('setKhairatExempt adds and removes without duplicates', () => {
  const st = defaultState();
  const on = setKhairatExempt(st, 'Salary', true);
  assert.deepEqual(on.khairatExempt, ['Refund', 'Loan repaid', 'Salary']);
  assert.deepEqual(setKhairatExempt(on, 'Salary', true).khairatExempt, ['Refund', 'Loan repaid', 'Salary']);
  assert.deepEqual(setKhairatExempt(on, 'Refund', false).khairatExempt, ['Loan repaid', 'Salary']);
  assert.deepEqual(setKhairatExempt(st, 'Salary', false).khairatExempt, ['Refund', 'Loan repaid']);
  assert.deepEqual(st.khairatExempt, ['Refund', 'Loan repaid']);
  assert.throws(() => setKhairatExempt(st, 'Food', true), Error);
});

test('renaming an exempt earning category keeps it exempt', () => {
  const next = renameCategory(defaultState(), 'earning', 'Refund', 'Refunds');
  assert.deepEqual(next.khairatExempt, ['Refunds', 'Loan repaid']);
  assert.ok(!next.khairatExempt.includes('Refund'));
});

test('renaming a saving fund keeps its target; deleting drops it', () => {
  let st = addCategory(defaultState(), 'saving', 'Trip');
  st = setFundTarget(st, 'Trip', 90000);
  const renamed = renameCategory(st, 'saving', 'Trip', 'Holiday');
  assert.deepEqual(renamed.fundTargets, { Holiday: 90000 });
  const deleted = deleteCategory(st, 'saving', 'Trip');
  assert.deepEqual(deleted.fundTargets, {});
  assert.deepEqual(st.fundTargets, { Trip: 90000 });
});

test('deleting an exempt earning category removes it from khairatExempt', () => {
  const next = deleteCategory(defaultState(), 'earning', 'Refund');
  assert.deepEqual(next.khairatExempt, ['Loan repaid']);
});

test('addEntry accepts saving and khairat, forcing avoidable false', () => {
  const sv = addEntry(defaultState(), { date: '2026-12-17', kind: 'saving', category: 'General savings', amount: 100, avoidable: true }).entries[0];
  assert.equal(sv.kind, 'saving');
  assert.equal(sv.avoidable, false);
  const kh = addEntry(defaultState(), { date: '2026-12-17', kind: 'khairat', category: 'Welfare', amount: 100, avoidable: true }).entries[0];
  assert.equal(kh.kind, 'khairat');
  assert.equal(kh.avoidable, false);
  assert.throws(() => addEntry(defaultState(), { date: '2026-12-17', kind: 'gift', category: 'x', amount: 1 }), /earning, spend, investment, saving, khairat or card bill/);
});

test('rename and delete of a saving category named like an Object.prototype key leave fundTargets clean', () => {
  const st = loadState(fakeStorage());
  const s1 = addCategory(st, 'saving', 'constructor');
  const renamed = renameCategory(s1, 'saving', 'constructor', 'Trip');
  assert.deepEqual(renamed.fundTargets, {});
  const deleted = deleteCategory(s1, 'saving', 'constructor');
  assert.deepEqual(deleted.fundTargets, {});
});

test('v1 upgrade copies the raw JSON to expenses.v1-backup once, only if absent', () => {
  const raw = JSON.stringify(v1Default());
  const s = fakeStorage({ [STORAGE_KEY]: raw });
  loadState(s);
  assert.equal(s.data['expenses.v1-backup'], raw);
  assert.equal(s.data[STORAGE_KEY], raw);
  const s2 = fakeStorage({ [STORAGE_KEY]: raw, 'expenses.v1-backup': 'older' });
  loadState(s2);
  assert.equal(s2.data['expenses.v1-backup'], 'older');
  const s3 = fakeStorage({ [STORAGE_KEY]: JSON.stringify({ ...v1Default(), version: 2 }) });
  loadState(s3);
  assert.ok(!('expenses.v1-backup' in s3.data));
});

test('a failing backup write never stops loadState; migrated state is still returned', () => {
  const raw = JSON.stringify(v1Default());
  const s = fakeStorage({ [STORAGE_KEY]: raw });
  const origSetItem = s.setItem;
  s.setItem = (k, v) => {
    if (k === V1_BACKUP_KEY || k === BACKUP_KEY) throw new Error('QuotaExceededError');
    origSetItem(k, v);
  };
  const state = loadState(s);
  assert.equal(state.version, 4);
  assert.ok(state.categories.earning.includes('Refund'));
  assert.equal(s.data[STORAGE_KEY], raw);
});

test('a fund named "__proto__" keeps its target through save and reload', () => {
  let st = addCategory(defaultState(), 'saving', '__proto__');
  st = setFundTarget(st, '__proto__', 5000);
  const s = fakeStorage();
  saveState(s, st);
  const reloaded = loadState(s);
  assert.equal(Object.getPrototypeOf(reloaded.fundTargets), Object.prototype);
  assert.ok(Object.keys(reloaded.fundTargets).includes('__proto__'));
  assert.equal(Object.getOwnPropertyDescriptor(reloaded.fundTargets, '__proto__').value, 5000);
});

// ---- payment modes and cards (v3) ----
const sp = (over = {}) => ({ date: '2026-12-17', kind: 'spend', category: 'Food', amount: 100000, ...over });
const withCards = (...names) => ({ ...defaultState(), cards: names });

test('v2 data loads as v3 with cards [] and entries unchanged', () => {
  const entries = [{ id: 'a', date: '2026-12-01', kind: 'spend', category: 'Food', amount: 500, avoidable: true, note: 'x', createdAt: 5 }];
  const s = fakeStorage({ [STORAGE_KEY]: JSON.stringify({ version: 2, entries, categories: defaultState().categories, khairatExempt: [], fundTargets: {} }) });
  const st = loadState(s);
  assert.equal(st.version, 4);
  assert.deepEqual(st.cards, []);
  assert.deepEqual(st.entries, entries);
  assert.ok(!(V1_BACKUP_KEY in s.data));
  assert.ok(V2_BACKUP_KEY in s.data);
});

const v2Raw = () => JSON.stringify({ version: 2, entries: [], categories: defaultState().categories, khairatExempt: [], fundTargets: {} });

test('v2 upgrade backs up the raw v2 string to expenses.v2-backup, leaving the v1 backup alone', () => {
  const raw = v2Raw();
  const s = fakeStorage({ [STORAGE_KEY]: raw, [V1_BACKUP_KEY]: 'old v1' });
  loadState(s);
  assert.equal(V2_BACKUP_KEY, 'expenses.v2-backup');
  assert.equal(s.data[V2_BACKUP_KEY], raw);
  assert.equal(s.data[V1_BACKUP_KEY], 'old v1');
  assert.equal(s.data[STORAGE_KEY], raw);
});

test('a second load never overwrites an existing v2 backup', () => {
  const s = fakeStorage({ [STORAGE_KEY]: v2Raw(), [V2_BACKUP_KEY]: 'keep me' });
  loadState(s);
  assert.equal(s.data[V2_BACKUP_KEY], 'keep me');
});

test('v3 data writes no v2 backup', () => {
  const s = fakeStorage({ [STORAGE_KEY]: JSON.stringify(defaultState()) });
  loadState(s);
  assert.ok(!(V2_BACKUP_KEY in s.data));
});

test('loadState keeps unique non-empty string cards only, and creates no cardbill categories', () => {
  const s = fakeStorage({ [STORAGE_KEY]: JSON.stringify({ version: 3, entries: [], categories: defaultState().categories, cards: ['HDFC', 'HDFC', '', 5, ' ', 'ICICI'] }) });
  const st = loadState(s);
  assert.deepEqual(st.cards, ['HDFC', 'ICICI']);
  assert.ok(!Object.hasOwn(st.categories, 'cardbill'));
  assert.ok(!Object.hasOwn(defaultState().categories, 'cardbill'));
});

test('categoriesFor returns cards for cardbill, categories otherwise', () => {
  const st = withCards('HDFC');
  assert.deepEqual(categoriesFor(st, 'cardbill'), ['HDFC']);
  assert.equal(categoriesFor(st, 'spend'), st.categories.spend);
});

test("addCard rejects '' and a case-insensitive duplicate", () => {
  let st = addCard(defaultState(), '  HDFC ');
  assert.deepEqual(st.cards, ['HDFC']);
  assert.throws(() => addCard(st, ''), /Enter a card name\./);
  assert.throws(() => addCard(st, '   '), /Enter a card name\./);
  assert.throws(() => addCard(st, 'hdfc'), /A card with that name already exists\./);
});

test('renameCard HDFC→HDFC Regalia rewrites paidWith on 2 spends and category on 1 bill', () => {
  let st = withCards('HDFC', 'ICICI');
  st = addEntry(st, sp({ paidWith: 'HDFC' }), 1);
  st = addEntry(st, sp({ paidWith: 'HDFC', amount: 200 }), 2);
  st = addEntry(st, sp({ paidWith: 'ICICI', amount: 300 }), 3);
  st = addEntry(st, sp({ amount: 400 }), 4);
  st = addEntry(st, { date: '2026-12-18', kind: 'cardbill', category: 'HDFC', amount: 50 }, 5);
  const out = renameCard(st, 'HDFC', 'HDFC Regalia');
  assert.deepEqual(out.cards, ['HDFC Regalia', 'ICICI']);
  assert.equal(out.entries.filter((e) => e.paidWith === 'HDFC Regalia').length, 2);
  assert.equal(out.entries.filter((e) => e.paidWith === 'ICICI').length, 1);
  assert.equal(out.entries.filter((e) => e.kind === 'cardbill' && e.category === 'HDFC Regalia').length, 1);
  assert.ok(!out.entries.some((e) => e.paidWith === 'HDFC' || e.category === 'HDFC'));
  assert.equal(out.entries.length, 5);
  assert.throws(() => renameCard(out, 'ICICI', 'hdfc regalia'), /already exists/);
  assert.throws(() => renameCard(out, 'ICICI', ' '), /Enter a card name/);
  assert.deepEqual(renameCard(out, 'ICICI', 'icici').cards, ['HDFC Regalia', 'icici']);
});

test('deleteCard throws while due ≠ 0 and succeeds at due 0', () => {
  let st = withCards('HDFC');
  st = addEntry(st, sp({ paidWith: 'HDFC', amount: 600000 }), 1);
  assert.throws(() => deleteCard(st, 'HDFC'), /Pay off this card first\./);
  st = addEntry(st, { date: '2026-12-18', kind: 'cardbill', category: 'HDFC', amount: 600000 }, 2);
  const out = deleteCard(st, 'HDFC');
  assert.deepEqual(out.cards, []);
  assert.equal(out.entries.length, 2);
});

test("paidWith 'account' is not stored", () => {
  const st = withCards('HDFC');
  for (const v of ['account', '', undefined]) {
    const out = addEntry(st, sp({ paidWith: v }), 1);
    assert.ok(!Object.hasOwn(out.entries[0], 'paidWith'));
  }
  assert.equal(addEntry(st, sp({ paidWith: 'HDFC' }), 1).entries[0].paidWith, 'HDFC');
  assert.throws(() => addEntry(st, sp({ paidWith: 'Nope' }), 1), /Unknown card/);
});

test('paidWith on an investment is dropped', () => {
  const st = withCards('HDFC');
  const out = addEntry(st, { date: '2026-12-17', kind: 'investment', category: 'Stocks', amount: 5, paidWith: 'HDFC' }, 1);
  assert.ok(!Object.hasOwn(out.entries[0], 'paidWith'));
});

test('updateEntry spend→investment drops paidWith; keeps removed card on unchanged edit', () => {
  let st = withCards('HDFC');
  st = addEntry(st, sp({ paidWith: 'HDFC' }), 1);
  const id = st.entries[0].id;
  const inv = updateEntry(st, id, { kind: 'investment', category: 'Stocks' });
  assert.ok(!Object.hasOwn(inv.entries[0], 'paidWith'));
  const gone = { ...st, cards: [] };
  const kept = updateEntry(gone, id, { amount: 7 });
  assert.equal(kept.entries[0].paidWith, 'HDFC');
  assert.throws(() => updateEntry(gone, id, { paidWith: 'Other' }), /Unknown card/);
  const toAcct = updateEntry(st, id, { paidWith: 'account' });
  assert.ok(!Object.hasOwn(toAcct.entries[0], 'paidWith'));
});

test('addEntry cardbill with category not in cards throws; valid bill is not avoidable', () => {
  const st = withCards('HDFC');
  assert.throws(() => addEntry(st, { date: '2026-12-17', kind: 'cardbill', category: 'Food', amount: 5 }), /Unknown cardbill category/);
  const out = addEntry(st, { date: '2026-12-17', kind: 'cardbill', category: 'HDFC', amount: 5, avoidable: true, paidWith: 'HDFC' }, 1);
  assert.equal(out.entries[0].avoidable, false);
  assert.ok(!Object.hasOwn(out.entries[0], 'paidWith'));
});

test('loadState strips paidWith from a non-spend and from empty/account values', () => {
  const base = { date: '2026-12-01', category: 'Food', amount: 5, createdAt: 1 };
  const entries = [
    { ...base, id: 'a', kind: 'investment', category: 'Stocks', paidWith: 'HDFC' },
    { ...base, id: 'b', kind: 'spend', paidWith: 'account' },
    { ...base, id: 'c', kind: 'spend', paidWith: '' },
    { ...base, id: 'd', kind: 'spend', paidWith: 'HDFC' },
    { ...base, id: 'e', kind: 'cardbill', category: 'HDFC' },
  ];
  const s = fakeStorage({ [STORAGE_KEY]: JSON.stringify({ version: 3, entries, categories: defaultState().categories, cards: ['HDFC'] }) });
  const st = loadState(s);
  assert.equal(st.entries.length, 5);
  assert.deepEqual(st.entries.map((e) => Object.hasOwn(e, 'paidWith')), [false, false, false, true, false]);
  assert.deepEqual(st.cards, ['HDFC']);
});

test('removed card names are not re-added to cards on load', () => {
  const entries = [{ id: 'd', date: '2026-12-01', kind: 'spend', category: 'Food', amount: 5, paidWith: 'Gone', createdAt: 1 }];
  const st = loadState(fakeStorage({ [STORAGE_KEY]: JSON.stringify({ version: 3, entries, categories: defaultState().categories, cards: [] }) }));
  assert.deepEqual(st.cards, []);
  assert.equal(st.entries[0].paidWith, 'Gone');
});

test("a card named 'Account' in any case is reserved, in addCard and renameCard", () => {
  for (const n of ['Account', 'account', ' ACCOUNT ']) {
    assert.throws(() => addCard(defaultState(), n), /That name is reserved\./);
  }
  const st = addCard(defaultState(), 'HDFC');
  assert.throws(() => renameCard(st, 'HDFC', 'aCCount'), /That name is reserved\./);
  assert.deepEqual(addCard(defaultState(), 'Accounts').cards, ['Accounts']);
});

test('loadState keeps trimmed card names', () => {
  const s = fakeStorage({ [STORAGE_KEY]: JSON.stringify({ version: 3, entries: [], categories: defaultState().categories, cards: ['  HDFC ', 'hdfc', 'Amex'] }) });
  assert.deepEqual(loadState(s).cards, ['HDFC', 'Amex']);
});
