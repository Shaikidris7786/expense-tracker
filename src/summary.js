// Pure totals over entries. All amounts are integer paise.
import { monthOf } from './dates.js';

export function summarize(entries) {
  let earned = 0;
  let spent = 0;
  let invested = 0;
  let avoidable = 0;
  const cats = new Map();
  for (const x of entries) {
    if (x.kind === 'earning') earned += x.amount;
    else if (x.kind === 'investment') invested += x.amount;
    else if (x.kind === 'spend') {
      spent += x.amount;
      if (x.avoidable) avoidable += x.amount;
      cats.set(x.category, (cats.get(x.category) || 0) + x.amount);
    }
  }
  const byCategory = [...cats].map(([category, amount]) => ({ category, amount }))
    .sort((a, b) => b.amount - a.amount || (a.category < b.category ? -1 : a.category > b.category ? 1 : 0));
  return { earned, spent, invested, free: earned - spent - invested, avoidable, byCategory };
}

const newestFirst = (list) => [...list].sort((a, b) => b.createdAt - a.createdAt);

export function monthSummary(entries, ym) {
  const inMonth = entries.filter((x) => monthOf(x.date) === ym);
  const byDate = new Map();
  for (const x of inMonth) {
    if (!byDate.has(x.date)) byDate.set(x.date, []);
    byDate.get(x.date).push(x);
  }
  const days = [...byDate.keys()].sort().reverse().map((date) => {
    const list = newestFirst(byDate.get(date));
    return { date, entries: list, summary: summarize(list) };
  });
  return { ...summarize(inMonth), days };
}

export function daySummary(entries, iso) {
  const list = newestFirst(entries.filter((x) => x.date === iso));
  return { ...summarize(list), entries: list };
}
