import { isValidISODate } from './dates.js';

export const STORAGE_KEY = 'expenses.v1';
export const BACKUP_KEY = 'expenses.corrupt-backup';
export const KINDS = ['earning', 'spend', 'investment'];
export const FALLBACK = { spend: 'Miscellaneous', earning: 'Other', investment: 'Other' };

function defaultCategories() {
  return {
    spend: ['Food', 'Travel', 'Going out', 'Shopping', 'Bills', 'Miscellaneous'],
    earning: ['Salary', 'Freelance', 'Other'],
    investment: ['Stocks', 'Mutual funds', 'Savings', 'Other'],
  };
}

export function defaultState() {
  return { version: 1, entries: [], categories: defaultCategories() };
}

export function loadState(storage) {
  const raw = storage.getItem(STORAGE_KEY);
  if (raw === null || raw === undefined) return defaultState();
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    parsed = null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    storage.setItem(BACKUP_KEY, raw);
    return defaultState();
  }
  const defaults = defaultCategories();
  const cats = parsed.categories && typeof parsed.categories === 'object' ? parsed.categories : {};
  const rawEntries = Array.isArray(parsed.entries) ? parsed.entries : [];
  const entries = rawEntries.map(cleanEntry).filter(Boolean);
  // Keep the original once if anything was dropped; never touch STORAGE_KEY here.
  if (entries.length !== rawEntries.length && storage.getItem(BACKUP_KEY) === null) storage.setItem(BACKUP_KEY, raw);
  const categories = {};
  for (const kind of KINDS) {
    const list = Array.isArray(cats[kind]) ? cats[kind].filter((c) => typeof c === 'string') : defaults[kind];
    for (const name of [FALLBACK[kind], ...entries.filter((e) => e.kind === kind).map((e) => e.category)]) {
      if (!list.includes(name)) list.push(name);
    }
    categories[kind] = list;
  }
  return { ...parsed, version: 1, entries, categories };
}

function cleanEntry(e) {
  if (!e || typeof e !== 'object' || typeof e.id !== 'string' || typeof e.category !== 'string') return null;
  if (typeof e.date !== 'string' || !isValidISODate(e.date) || !KINDS.includes(e.kind)) return null;
  if (!Number.isInteger(e.amount) || e.amount <= 0) return null;
  return {
    ...e,
    note: typeof e.note === 'string' ? e.note : '',
    avoidable: e.kind === 'spend' && e.avoidable === true,
    createdAt: typeof e.createdAt === 'number' && Number.isFinite(e.createdAt) ? e.createdAt : 0,
  };
}

export function saveState(storage, state) {
  storage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function validate(state, f, existing = null) {
  if (!KINDS.includes(f.kind)) throw new Error('Choose earning, spend or investment.');
  if (typeof f.date !== 'string' || !isValidISODate(f.date)) throw new Error('Enter a valid date.');
  if (!Number.isInteger(f.amount) || f.amount <= 0) throw new Error('Amount must be greater than zero.');
  // An edit may keep the entry's current category even if it was since removed from the list.
  const unchanged = existing && existing.kind === f.kind && existing.category === f.category;
  if (!unchanged && !state.categories[f.kind].includes(f.category)) throw new Error(`Unknown ${f.kind} category: ${f.category}`);
}

function normalize(f) {
  return {
    date: f.date,
    kind: f.kind,
    category: f.category,
    amount: f.amount,
    avoidable: f.kind === 'spend' && f.avoidable === true,
    note: typeof f.note === 'string' ? f.note.trim() : '',
  };
}

export function addEntry(state, fields, now = Date.now()) {
  validate(state, fields);
  const entry = { id: crypto.randomUUID(), ...normalize(fields), createdAt: now };
  return { ...state, entries: [...state.entries, entry] };
}

export function updateEntry(state, id, fields) {
  const existing = state.entries.find((e) => e.id === id);
  if (!existing) throw new Error('Entry not found.');
  const merged = { ...existing, ...fields };
  validate(state, merged, existing);
  const updated = { ...normalize(merged), id: existing.id, createdAt: existing.createdAt };
  return { ...state, entries: state.entries.map((e) => (e.id === id ? updated : e)) };
}

export function deleteEntry(state, id) {
  return { ...state, entries: state.entries.filter((e) => e.id !== id) };
}

function checkKind(kind) {
  if (!KINDS.includes(kind)) throw new Error(`Unknown kind: ${kind}`);
}

function cleanName(name) {
  const n = typeof name === 'string' ? name.trim() : '';
  if (!n) throw new Error('Category name cannot be empty.');
  return n;
}

function hasName(list, name) {
  const lower = name.toLowerCase();
  return list.some((c) => c.toLowerCase() === lower);
}

function withCategories(state, kind, list) {
  return { ...state, categories: { ...state.categories, [kind]: list } };
}

export function addCategory(state, kind, name) {
  checkKind(kind);
  const n = cleanName(name);
  if (hasName(state.categories[kind], n)) throw new Error(`Category "${n}" already exists.`);
  return withCategories(state, kind, [...state.categories[kind], n]);
}

export function renameCategory(state, kind, oldName, newName) {
  checkKind(kind);
  const list = state.categories[kind];
  if (!list.includes(oldName)) throw new Error(`Unknown category: ${oldName}`);
  const n = cleanName(newName);
  if (hasName(list.filter((c) => c !== oldName), n)) throw new Error(`Category "${n}" already exists.`);
  const next = withCategories(state, kind, list.map((c) => (c === oldName ? n : c)));
  next.entries = state.entries.map((e) => (e.kind === kind && e.category === oldName ? { ...e, category: n } : e));
  return next;
}

export function deleteCategory(state, kind, name) {
  checkKind(kind);
  if (name === FALLBACK[kind]) throw new Error(`"${name}" cannot be deleted.`);
  if (!state.categories[kind].includes(name)) throw new Error(`Unknown category: ${name}`);
  const next = withCategories(state, kind, state.categories[kind].filter((c) => c !== name));
  next.entries = state.entries.map((e) => (e.kind === kind && e.category === name ? { ...e, category: FALLBACK[kind] } : e));
  return next;
}
