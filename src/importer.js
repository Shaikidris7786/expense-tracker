import { parseCSV } from './csv.js';
import { addEntry, addCategory } from './store.js';

const sameNote = (a, b) => (a ?? '').trim() === (b ?? '').trim();

export function planImport(state, text) {
  const { rows: parsed, errors } = parseCSV(text);
  const newCategories = [];
  const rows = [];
  const duplicates = [];
  const totals = { earned: 0, spent: 0, invested: 0 };
  const totalKey = { earning: 'earned', spend: 'spent', investment: 'invested' };

  for (const p of parsed) {
    const lower = p.category.toLowerCase();
    const known = [...state.categories[p.kind], ...newCategories.filter((n) => n.kind === p.kind).map((n) => n.name)];
    let category = known.find((c) => c.toLowerCase() === lower);
    if (!category) {
      category = p.category;
      newCategories.push({ kind: p.kind, name: category });
    }
    const row = { ...p, category, note: p.note.trim() };
    const isDup = state.entries.some((e) =>
      e.date === row.date && e.kind === row.kind && e.category === row.category &&
      e.amount === row.amount && sameNote(e.note, row.note));
    if (isDup) {
      duplicates.push(row);
    } else {
      rows.push(row);
      if (totalKey[row.kind]) totals[totalKey[row.kind]] += row.amount;
    }
  }
  return { rows, duplicates, errors, newCategories, totals };
}

export function applyImport(state, plan, { includeDuplicates }) {
  let next = state;
  for (const { kind, name } of plan.newCategories) next = addCategory(next, kind, name);
  const chosen = includeDuplicates ? [...plan.rows, ...plan.duplicates].sort((a, b) => a.line - b.line) : plan.rows;
  const base = Date.now();
  chosen.forEach((r, i) => {
    next = addEntry(next, { date: r.date, kind: r.kind, category: r.category, amount: r.amount, avoidable: r.avoidable, note: r.note }, base + i);
  });
  return next;
}
