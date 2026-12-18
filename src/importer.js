import { parseCSV } from './csv.js';
import { addEntry, addCategory, categoriesFor } from './store.js';

const sameNote = (a, b) => (a ?? '').trim() === (b ?? '').trim();

export function planImport(state, text) {
  const { rows: parsed, errors } = parseCSV(text);
  const newCategories = [];
  const newCards = [];
  const rows = [];
  const duplicates = [];

  // Card names match case-insensitively against known cards, then cards found earlier in this file.
  // A match keeps the stored spelling; an unknown name is recorded once in newCards.
  const cardNamed = (name) => {
    const lower = name.toLowerCase();
    const hit = [...state.cards, ...newCards].find((c) => c.toLowerCase() === lower);
    if (hit !== undefined) return hit;
    newCards.push(name);
    return name;
  };

  for (const p of parsed) {
    let category;
    if (p.kind === 'cardbill') {
      category = cardNamed(p.category);
    } else {
      const lower = p.category.toLowerCase();
      const known = [...categoriesFor(state, p.kind), ...newCategories.filter((n) => n.kind === p.kind).map((n) => n.name)];
      category = known.find((c) => c.toLowerCase() === lower);
      if (!category) {
        category = p.category;
        newCategories.push({ kind: p.kind, name: category });
      }
    }
    // Only a spend can be paid with a card. Blank or "account" means Account, stored as no paidWith.
    const pw = p.paidWith;
    const paidWith = p.kind === 'spend' && pw !== '' && pw.toLowerCase() !== 'account' ? cardNamed(pw) : '';
    const row = { ...p, category, paidWith, note: p.note.trim() };
    const isDup = state.entries.some((e) =>
      e.date === row.date && e.kind === row.kind && e.category === row.category &&
      e.amount === row.amount && sameNote(e.note, row.note) && (e.paidWith ?? '') === row.paidWith);
    if (isDup) duplicates.push(row);
    else rows.push(row);
  }
  return { rows, duplicates, errors, newCategories, newCards };
}

export function applyImport(state, plan, { includeDuplicates }) {
  let next = { ...state, cards: [...state.cards, ...plan.newCards] };
  for (const { kind, name } of plan.newCategories) next = addCategory(next, kind, name);
  const chosen = includeDuplicates ? [...plan.rows, ...plan.duplicates].sort((a, b) => a.line - b.line) : plan.rows;
  const base = Date.now();
  chosen.forEach((r, i) => {
    next = addEntry(next, {
      date: r.date, kind: r.kind, category: r.category, amount: r.amount, avoidable: r.avoidable, note: r.note, paidWith: r.paidWith,
    }, base + i);
  });
  return next;
}
