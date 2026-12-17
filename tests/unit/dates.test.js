import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  todayISO, monthOf, shiftMonth, shiftDay, isValidISODate,
  formatMonthHeading, formatDayHeading,
} from '../../src/dates.js';

test('todayISO uses local time, not UTC (IST just after midnight)', () => {
  // 2026-12-17 00:30 IST == 2026-12-16T19:00Z ; tests run with TZ=Asia/Kolkata
  assert.equal(todayISO(new Date('2026-12-16T19:00:00Z')), '2026-12-17');
});
test('shiftMonth crosses years', () => {
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
  assert.equal(shiftMonth('2026-01', -1), '2025-12');
});
test('shiftDay crosses months and leap days', () => {
  assert.equal(shiftDay('2026-11-30', 1), '2026-12-01');
  assert.equal(shiftDay('2028-03-01', -1), '2028-02-29');
});
test('isValidISODate', () => {
  assert.ok(isValidISODate('2026-11-01'));
  for (const bad of ['2026-02-30', '2026-13-01', '01/11/2026', '2026-1-1', ''])
    assert.equal(isValidISODate(bad), false, bad);
});
test('headings', () => {
  assert.equal(monthOf('2026-12-17'), '2026-12');
  assert.equal(formatMonthHeading('2026-12'), 'December 2026');
  assert.equal(formatDayHeading('2026-12-17'), 'Thu 17 Dec');
});
test('formatDayHeading has no leading zero on the day', () => {
  assert.equal(formatDayHeading('2026-12-03'), 'Thu 3 Dec');
});
