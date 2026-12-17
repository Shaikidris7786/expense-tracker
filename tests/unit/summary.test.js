import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarize, monthSummary, daySummary } from '../../src/summary.js';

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
  assert.equal(s.free, 6270000);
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
  assert.equal(s.free, -15000);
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
