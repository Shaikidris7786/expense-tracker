// Pure totals over entries. All amounts are integer paise.
import { monthOf, shiftMonth } from './dates.js';

// Paise set aside for the Khairat fund by one entry (earnings only, unless exempt).
export function khairatShare(entry, khairatExempt = []) {
  if (entry.kind !== 'earning') return 0;
  if ((khairatExempt || []).includes(entry.category)) return 0;
  return Math.round(entry.amount / 100);
}

export function summarize(entries, khairatExempt = []) {
  let earned = 0;
  let spent = 0;
  let invested = 0;
  let saved = 0;
  let khairatSetAside = 0;
  let khairatGiven = 0;
  let avoidable = 0;
  let cardSpent = 0;
  let cardBillsPaid = 0;
  const cats = new Map();
  for (const x of entries) {
    if (x.kind === 'earning') {
      earned += x.amount;
      khairatSetAside += khairatShare(x, khairatExempt);
    }
    else if (x.kind === 'investment') invested += x.amount;
    else if (x.kind === 'saving') saved += x.amount;
    else if (x.kind === 'khairat') khairatGiven += x.amount;
    else if (x.kind === 'spend') {
      spent += x.amount;
      if (x.paidWith) cardSpent += x.amount;
      if (x.avoidable) avoidable += x.amount;
      cats.set(x.category, (cats.get(x.category) || 0) + x.amount);
    }
    else if (x.kind === 'cardbill') cardBillsPaid += x.amount;
  }
  const byCategory = [...cats].map(([category, amount]) => ({ category, amount }))
    .sort((a, b) => b.amount - a.amount || (a.category < b.category ? -1 : a.category > b.category ? 1 : 0));
  return {
    earned, spent, invested, saved, khairatSetAside, khairatGiven,
    cardSpent, cardBillsPaid,
    free: earned - (spent - cardSpent) - cardBillsPaid - invested - saved - khairatSetAside,
    avoidable, byCategory,
  };
}

// Running due per credit card: spends paid with the card minus its bills, up to the end of uptoYm.
// Cards in `cards` order first, then names only found in entries (removed), sorted by name.
export function cardDues(entries, cards, uptoYm) {
  const listed = new Map();
  for (const name of cards || []) listed.set(name, { name, due: 0, spentThisMonth: 0, removed: false });
  const removedRows = new Map();
  const rowFor = (name) => {
    if (listed.has(name)) return listed.get(name);
    if (!removedRows.has(name)) removedRows.set(name, { name, due: 0, spentThisMonth: 0, removed: true });
    return removedRows.get(name);
  };
  for (const x of entries) {
    const ym = monthOf(x.date);
    if (ym > uptoYm) continue;
    if (x.kind === 'spend' && x.paidWith) {
      const row = rowFor(x.paidWith);
      row.due += x.amount;
      if (ym === uptoYm) row.spentThisMonth += x.amount;
    } else if (x.kind === 'cardbill') {
      rowFor(x.category).due -= x.amount;
    }
  }
  const removed = [...removedRows.values()]
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const rows = [...listed.values(), ...removed];
  return { total: rows.reduce((t, r) => t + r.due, 0), rows };
}

const newestFirst = (list) => [...list].sort((a, b) => b.createdAt - a.createdAt);

export function monthSummary(entries, ym, khairatExempt = []) {
  const inMonth = entries.filter((x) => monthOf(x.date) === ym);
  const byDate = new Map();
  for (const x of inMonth) {
    if (!byDate.has(x.date)) byDate.set(x.date, []);
    byDate.get(x.date).push(x);
  }
  const days = [...byDate.keys()].sort().reverse().map((date) => {
    const list = newestFirst(byDate.get(date));
    return { date, entries: list, summary: summarize(list, khairatExempt) };
  });
  return { ...summarize(inMonth, khairatExempt), days };
}

export function daySummary(entries, iso, khairatExempt = []) {
  const list = newestFirst(entries.filter((x) => x.date === iso));
  return { ...summarize(list, khairatExempt), entries: list };
}

// Khairat fund balance by month, newest first, from the first active month through uptoYm.
export function khairatHistory(entries, khairatExempt, uptoYm) {
  const byMonth = new Map();
  for (const x of entries) {
    const ym = monthOf(x.date);
    if (ym > uptoYm) continue;
    const setAside = khairatShare(x, khairatExempt);
    const given = x.kind === 'khairat' ? x.amount : 0;
    if (!setAside && !given) continue;
    const m = byMonth.get(ym) || { setAside: 0, given: 0 };
    m.setAside += setAside;
    m.given += given;
    byMonth.set(ym, m);
  }
  if (!byMonth.size) return { balance: 0, months: [] };
  const first = [...byMonth.keys()].sort()[0];
  const months = [];
  let balance = 0;
  for (let ym = first; ym <= uptoYm; ym = shiftMonth(ym, 1)) {
    const m = byMonth.get(ym) || { setAside: 0, given: 0 };
    balance += m.setAside - m.given;
    months.push({ ym, setAside: m.setAside, given: m.given, balanceAfter: balance });
  }
  return { balance, months: months.reverse() };
}

// One row per saving fund with a target or any saving entry; targets never carry over.
export function fundProgress(state, ym) {
  const targets = state.fundTargets || {};
  const rows = [];
  for (const name of state.categories.saving) {
    const target = Object.hasOwn(targets, name) ? targets[name] : 0;
    let savedThisMonth = 0;
    let savedTotal = 0;
    let any = false;
    for (const x of state.entries) {
      if (x.kind !== 'saving' || x.category !== name) continue;
      any = true;
      const m = monthOf(x.date);
      if (m > ym) continue;
      savedTotal += x.amount;
      if (m === ym) savedThisMonth += x.amount;
    }
    if (!(target > 0) && !any) continue;
    rows.push({ name, target, savedThisMonth, savedTotal, met: target > 0 && savedThisMonth >= target });
  }
  return rows;
}
