import { monthOf } from './dates.js';

// Kinds that can repeat monthly. A card bill is a payment to a card, not a recurring category.
export const RECURRING_KINDS = ['earning', 'spend', 'investment', 'saving', 'khairat'];

// 'YYYY-MM' with a real month.
export function isValidYm(s) {
  return typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
}

function daysInMonth(ym) {
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}

// The item's day in month `ym`, clamped to the month's length (day 31 in April is the 30th).
export function dueDate(item, ym) {
  const day = Math.min(item.day, daysInMonth(ym));
  return `${ym}-${String(day).padStart(2, '0')}`;
}

// Items due on `todayIso` (local date): this month is not before startYm, not yet handled this month,
// and today has reached the item's (clamped) day. Ordered by day, then insertion. Past months never count.
export function dueRecurring(state, todayIso) {
  const ym = monthOf(todayIso);
  return (state.recurring || [])
    .map((item, i) => ({ item, i }))
    .filter(({ item }) => ym >= item.startYm && item.handledYm < ym && todayIso >= dueDate(item, ym))
    .sort((a, b) => a.item.day - b.item.day || a.i - b.i)
    .map(({ item }) => item);
}
