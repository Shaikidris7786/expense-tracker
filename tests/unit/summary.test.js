import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarize, monthSummary, daySummary, khairatShare, khairatHistory, fundProgress, cardDues } from '../../src/summary.js';

let n = 0;
const e = (date, kind, category, rupees, extra = {}) => ({
  id: `id${++n}`, date, kind, category, amount: rupees * 100,
  avoidable: false, note: '', createdAt: n, ...extra,
});

const fixture = () => [
  e('2026-12-01', 'earning', 'Salary', 85000),
  e('2026-12-03', 'spend', 'Food', 300, { avoidable: true }),
  e('2026-12-03', 'spend', 'Food', 1200),
  e('2026-12-10', 'spend', 'Travel', 800),
  e('2026-12-10', 'investment', 'Stocks', 20000),
  e('2026-11-28', 'spend', 'Food', 500),
];

test('monthSummary totals the month and excludes other months', () => {
  const s = monthSummary(fixture(), '2026-12');
  assert.equal(s.earned, 8500000);
  assert.equal(s.spent, 230000);
  assert.equal(s.invested, 2000000);
  assert.equal(s.free, 6185000);
  assert.equal(s.avoidable, 30000);
  assert.deepEqual(s.byCategory, [
    { category: 'Food', amount: 150000 },
    { category: 'Travel', amount: 80000 },
  ]);
});

test('empty month gives zeros', () => {
  const s = monthSummary(fixture(), '2027-01');
  assert.equal(s.earned, 0);
  assert.equal(s.spent, 0);
  assert.equal(s.invested, 0);
  assert.equal(s.free, 0);
  assert.equal(s.avoidable, 0);
  assert.deepEqual(s.byCategory, []);
  assert.deepEqual(s.days, []);
});

test('free goes negative when spent exceeds earned', () => {
  const s = summarize([e('2026-12-01', 'earning', 'Other', 100), e('2026-12-01', 'spend', 'Food', 250)]);
  assert.equal(s.free, -15100);
});

test('investments are not counted in spent or byCategory', () => {
  const s = summarize([e('2026-12-01', 'investment', 'Stocks', 10)]);
  assert.equal(s.spent, 0);
  assert.equal(s.invested, 1000);
  assert.deepEqual(s.byCategory, []);
});

test('byCategory ties sort by name', () => {
  const s = summarize([e('2026-12-01', 'spend', 'Travel', 5), e('2026-12-01', 'spend', 'Bills', 5)]);
  assert.deepEqual(s.byCategory.map((c) => c.category), ['Bills', 'Travel']);
});

test('days newest first, entries by createdAt descending, per-day summary', () => {
  const s = monthSummary(fixture(), '2026-12');
  assert.deepEqual(s.days.map((d) => d.date), ['2026-12-10', '2026-12-03', '2026-12-01']);
  const d3 = s.days[1];
  assert.deepEqual(d3.entries.map((x) => x.amount), [120000, 30000]);
  assert.equal(d3.summary.spent, 150000);
  assert.equal(d3.summary.avoidable, 30000);
  assert.equal(s.days[0].summary.invested, 2000000);
});

test('daySummary totals only that date', () => {
  const s = daySummary(fixture(), '2026-12-10');
  assert.equal(s.spent, 80000);
  assert.equal(s.invested, 2000000);
  assert.equal(s.earned, 0);
  assert.equal(s.entries.length, 2);
  assert.ok(s.entries[0].createdAt > s.entries[1].createdAt);
});

test('does not mutate input', () => {
  const input = fixture();
  const copy = structuredClone(input);
  monthSummary(input, '2026-12');
  daySummary(input, '2026-12-03');
  summarize(input);
  assert.deepEqual(input, copy);
});

test('khairatShare rounds 1% of earnings and honours exemptions', () => {
  const ex = ['Refund', 'Loan repaid'];
  const earn = (amount, category = 'Salary') => ({ kind: 'earning', category, amount });
  assert.equal(khairatShare(earn(125050), ex), 1251);
  assert.equal(khairatShare(earn(49), ex), 0);
  assert.equal(khairatShare(earn(50), ex), 1);
  assert.equal(khairatShare(earn(8500000), ex), 85000);
  assert.equal(khairatShare(earn(8500000, 'Refund'), ex), 0);
  assert.equal(khairatShare(earn(8500000, 'refund'), ex), 85000);
  assert.equal(khairatShare(earn(8500000, 'Refund'), undefined), 85000);
  assert.equal(khairatShare({ kind: 'spend', category: 'Food', amount: 10000 }, ex), 0);
  assert.equal(khairatShare({ kind: 'khairat', category: 'Other', amount: 10000 }, ex), 0);
});

test('summarize Free uses all five kinds; khairat given stays out of Spent and Free', () => {
  const list = [
    e('2026-12-01', 'earning', 'Salary', 85000),
    e('2026-12-02', 'earning', 'Refund', 1000),
    e('2026-12-03', 'spend', 'Food', 2300),
    e('2026-12-04', 'investment', 'Stocks', 20000),
    e('2026-12-05', 'saving', 'General savings', 5000),
    e('2026-12-06', 'khairat', 'Welfare', 400),
  ];
  const input = JSON.stringify(list);
  const s = summarize(list, ['Refund']);
  assert.equal(s.earned, 8600000);
  assert.equal(s.spent, 230000);
  assert.equal(s.invested, 2000000);
  assert.equal(s.saved, 500000);
  assert.equal(s.khairatSetAside, 85000);
  assert.equal(s.khairatGiven, 40000);
  assert.equal(s.free, 8600000 - 230000 - 2000000 - 500000 - 85000);
  assert.deepEqual(s.byCategory, [{ category: 'Food', amount: 230000 }]);
  assert.equal(JSON.stringify(list), input);
  const two = summarize(list);
  assert.equal(two.khairatSetAside, 86000);
  assert.equal(monthSummary(list, '2026-12', ['Refund']).khairatSetAside, 85000);
  assert.equal(daySummary(list, '2026-12-01', ['Refund']).khairatSetAside, 85000);
});

test('khairatHistory runs newest first, includes gap months, goes negative', () => {
  const list = [
    e('2026-10-05', 'earning', 'Salary', 10000),
    e('2026-12-05', 'khairat', 'Welfare', 500),
  ];
  const h = khairatHistory(list, [], '2026-12');
  assert.deepEqual(h.months, [
    { ym: '2026-12', setAside: 0, given: 50000, balanceAfter: -40000 },
    { ym: '2026-11', setAside: 0, given: 0, balanceAfter: 10000 },
    { ym: '2026-10', setAside: 10000, given: 0, balanceAfter: 10000 },
  ]);
  assert.equal(h.balance, -40000);
  assert.deepEqual(khairatHistory([], [], '2026-12'), { balance: 0, months: [] });
  assert.deepEqual(khairatHistory(list, [], '2026-09'), { balance: 0, months: [] });
  assert.equal(khairatHistory(list, [], '2026-11').balance, 10000);
});

test('fundProgress: met, missed without carry-over, no-target fund', () => {
  const state = {
    categories: { saving: ['General savings', 'Trip', 'Idle'] },
    fundTargets: { Trip: 500000 },
  };
  const list = [
    e('2026-11-02', 'saving', 'Trip', 3000),
    e('2026-12-02', 'saving', 'Trip', 5000),
    e('2026-11-03', 'saving', 'General savings', 100),
    e('2027-01-02', 'saving', 'Trip', 9999),
  ];
  assert.deepEqual(fundProgress({ ...state, entries: list }, '2026-12'), [
    { name: 'General savings', target: 0, savedThisMonth: 0, savedTotal: 10000, met: false },
    { name: 'Trip', target: 500000, savedThisMonth: 500000, savedTotal: 800000, met: true },
  ]);
  const nov = fundProgress({ ...state, entries: list }, '2026-11');
  assert.equal(nov[1].met, false);
  assert.equal(nov[1].target, 500000);
  assert.equal(nov[1].savedThisMonth, 300000);
  const odd = { categories: { saving: ['toString'] }, fundTargets: {}, entries: [] };
  assert.deepEqual(fundProgress(odd, '2026-12'), []);
});

const cardFixture = () => [
  e('2026-12-01', 'earning', 'Salary', 80000),
  e('2026-12-02', 'spend', 'Food', 10000),
  e('2026-12-03', 'spend', 'Food', 6000, { paidWith: 'HDFC' }),
  e('2026-12-04', 'cardbill', 'HDFC', 4000),
];

test('card spends and bills: cardSpent, cardBillsPaid, Free, and no leak into other totals', () => {
  const s = monthSummary(cardFixture(), '2026-12');
  assert.equal(s.spent, 1600000);
  assert.equal(s.cardSpent, 600000);
  assert.equal(s.cardBillsPaid, 400000);
  assert.equal(s.khairatSetAside, 80000);
  assert.equal(s.free, 6520000);
  assert.equal(s.invested, 0);
  assert.equal(s.saved, 0);
  assert.equal(s.khairatGiven, 0);
  assert.deepEqual(s.byCategory, [{ category: 'Food', amount: 1600000 }]);
});

test('cardDues: running due per card, shown up to the viewed month', () => {
  const list = [...cardFixture(), e('2027-01-05', 'cardbill', 'HDFC', 3000)];
  assert.deepEqual(cardDues(list, ['HDFC'], '2026-12'), {
    total: 200000,
    rows: [{ name: 'HDFC', due: 200000, spentThisMonth: 600000, removed: false }],
  });
  assert.deepEqual(cardDues(list, ['HDFC'], '2027-01'), {
    total: -100000,
    rows: [{ name: 'HDFC', due: -100000, spentThisMonth: 0, removed: false }],
  });
});

test('cardDues: bills larger than the card spends give a negative due', () => {
  const list = [...cardFixture(), e('2027-01-05', 'cardbill', 'HDFC', 30000)];
  assert.equal(cardDues(list, ['HDFC'], '2027-01').rows[0].due, -2800000);
  assert.equal(cardDues(list, ['HDFC'], '2026-12').rows[0].due, 200000);
});

test('cardDues: cards in order, then removed cards from entries sorted by name', () => {
  const list = [
    ...cardFixture(),
    e('2026-12-06', 'spend', 'Travel', 1000, { paidWith: 'Old' }),
    e('2026-12-07', 'spend', 'Travel', 500, { paidWith: 'Axis' }),
  ];
  const d = cardDues(list, ['HDFC', 'Zed'], '2026-12');
  assert.deepEqual(d.rows, [
    { name: 'HDFC', due: 200000, spentThisMonth: 600000, removed: false },
    { name: 'Zed', due: 0, spentThisMonth: 0, removed: false },
    { name: 'Axis', due: 50000, spentThisMonth: 50000, removed: true },
    { name: 'Old', due: 100000, spentThisMonth: 100000, removed: true },
  ]);
  assert.equal(d.total, 200000 + 50000 + 100000);
});

test('cardDues: empty input gives no rows and zero total', () => {
  assert.deepEqual(cardDues([], [], '2026-12'), { total: 0, rows: [] });
  assert.deepEqual(cardDues([e('2026-12-01', 'earning', 'Salary', 10)], ['HDFC'], '2026-12'), {
    total: 0,
    rows: [{ name: 'HDFC', due: 0, spentThisMonth: 0, removed: false }],
  });
});
