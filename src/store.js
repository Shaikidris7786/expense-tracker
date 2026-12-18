import { isValidISODate, monthOf, todayISO } from './dates.js';
import { RECURRING_KINDS, isValidYm } from './recurring.js';

export const STORAGE_KEY = 'expenses.v1';
export const BACKUP_KEY = 'expenses.corrupt-backup';
export const V1_BACKUP_KEY = 'expenses.v1-backup';
export const V2_BACKUP_KEY = 'expenses.v2-backup';
export const V3_BACKUP_KEY = 'expenses.v3-backup';
export const KINDS = ['earning', 'spend', 'investment', 'saving', 'khairat', 'cardbill'];
// Kinds that have a category list. A card bill's "category" is a card name, so it has none and no fallback.
const CATEGORY_KINDS = KINDS.filter((k) => k !== 'cardbill');
export const FALLBACK = { spend: 'Miscellaneous', earning: 'Other', investment: 'Other', saving: 'General savings', khairat: 'Other' };
const DEFAULT_EXEMPT = ['Refund', 'Loan repaid'];

function defaultCategories() {
  return {
    spend: ['Food', 'Travel', 'Going out', 'Shopping', 'Bills', 'Loan given', 'Miscellaneous'],
    earning: ['Salary', 'Freelance', 'Refund', 'Loan repaid', 'Other'],
    investment: ['Stocks', 'Mutual funds', 'Savings', 'Other'],
    saving: ['General savings'],
    khairat: ['Welfare', 'Needy', 'Mosque', 'Other'],
  };
}

export function defaultState() {
  return { version: 4, cards: [], entries: [], categories: defaultCategories(), khairatExempt: [...DEFAULT_EXEMPT], fundTargets: {}, recurring: [] };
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
    // Must throw on failure: returning defaults without a backup would let the next save overwrite the user's data.
    storage.setItem(BACKUP_KEY, raw);
    return defaultState();
  }
  const defaults = defaultCategories();
  const cats = parsed.categories && typeof parsed.categories === 'object' ? parsed.categories : {};
  const rawEntries = Array.isArray(parsed.entries) ? parsed.entries : [];
  const entries = rawEntries.map(cleanEntry).filter(Boolean);
  // Keep the original once if anything was dropped; never touch STORAGE_KEY here.
  if (entries.length !== rawEntries.length && storage.getItem(BACKUP_KEY) === null) storage.setItem(BACKUP_KEY, raw); // throws on failure: dropped entries must be kept somewhere before any save
  const upgrading = !(typeof parsed.version === 'number' && parsed.version >= 2);
  if (upgrading && storage.getItem(V1_BACKUP_KEY) === null) safeBackup(storage, V1_BACKUP_KEY, raw);
  // v2 data has no cards yet; keep the pre-v3 original once (v1-backup holds an older copy, so it can't be reused).
  const fromV2 = !upgrading && parsed.version < 3;
  if (fromV2 && storage.getItem(V2_BACKUP_KEY) === null) safeBackup(storage, V2_BACKUP_KEY, raw);
  // v3 data has no recurring items yet; keep the pre-v4 original once.
  const fromV3 = parsed.version === 3;
  if (fromV3 && storage.getItem(V3_BACKUP_KEY) === null) safeBackup(storage, V3_BACKUP_KEY, raw);
  const rawRecurring = Array.isArray(parsed.recurring) ? parsed.recurring : [];
  const recurring = rawRecurring.map(cleanRecurring).filter(Boolean);
  const categories = {};
  for (const kind of CATEGORY_KINDS) {
    const list = Array.isArray(cats[kind]) ? cats[kind].filter((c) => typeof c === 'string') : defaults[kind];
    if (upgrading && kind === 'earning') insertBefore(list, ['Refund', 'Loan repaid'], 'Other');
    if (upgrading && kind === 'spend') insertBefore(list, ['Loan given'], 'Miscellaneous');
    for (const name of [FALLBACK[kind], ...entries.filter((e) => e.kind === kind).map((e) => e.category), ...recurring.filter((r) => r.kind === kind).map((r) => r.category)]) {
      if (!list.includes(name)) list.push(name);
    }
    categories[kind] = list;
  }
  const khairatExempt = Array.isArray(parsed.khairatExempt)
    ? parsed.khairatExempt.filter((c) => typeof c === 'string')
    : [...DEFAULT_EXEMPT];
  const fundTargets = {};
  if (parsed.fundTargets && typeof parsed.fundTargets === 'object' && !Array.isArray(parsed.fundTargets)) {
    for (const [name, v] of Object.entries(parsed.fundTargets)) {
      if (Number.isInteger(v) && v >= 0) setOwn(fundTargets, name, v);
    }
  }
  const cards = [];
  if (Array.isArray(parsed.cards)) {
    for (const c of parsed.cards) {
      const t = typeof c === 'string' ? c.trim() : '';
      if (t !== '' && !hasName(cards, t)) cards.push(t);
    }
  }
  // An item naming a card that no longer exists falls back to Account, so it can never break the form.
  for (const r of recurring) {
    if (r.paidWith && !cards.includes(r.paidWith)) delete r.paidWith;
  }
  return { ...parsed, version: 4, cards, entries, categories, khairatExempt, fundTargets, recurring };
}

// Only for the v1/v2 upgrade copies: the upgraded state keeps every entry, so a failed copy (e.g. quota) loses nothing.
function safeBackup(storage, key, raw) {
  try {
    storage.setItem(key, raw);
  } catch {
    // Ignore: the original data is still in STORAGE_KEY.
  }
}

// Define an own property so user-supplied names such as "__proto__" are stored as data, not as a prototype change.
function setOwn(obj, name, value) {
  Object.defineProperty(obj, name, { value, enumerable: true, writable: true, configurable: true });
}

// Add each missing name before `anchor` (or at the end if there is no anchor).
function insertBefore(list, names, anchor) {
  for (const name of names) {
    if (list.includes(name)) continue;
    const i = list.indexOf(anchor);
    if (i === -1) list.push(name);
    else list.splice(i, 0, name);
  }
}

function cleanEntry(e) {
  if (!e || typeof e !== 'object' || typeof e.id !== 'string' || typeof e.category !== 'string') return null;
  if (typeof e.date !== 'string' || !isValidISODate(e.date) || !KINDS.includes(e.kind)) return null;
  if (!Number.isInteger(e.amount) || e.amount <= 0) return null;
  const { paidWith, ...rest } = e;
  const clean = {
    ...rest,
    note: typeof e.note === 'string' ? e.note : '',
    avoidable: e.kind === 'spend' && e.avoidable === true,
    createdAt: typeof e.createdAt === 'number' && Number.isFinite(e.createdAt) ? e.createdAt : 0,
  };
  // Only a card spend keeps paidWith; absent means Account.
  const pw = normPaidWith(paidWith);
  if (e.kind === 'spend' && pw) clean.paidWith = pw;
  return clean;
}

function cleanRecurring(r) {
  if (!r || typeof r !== 'object' || typeof r.id !== 'string' || typeof r.category !== 'string') return null;
  if (!RECURRING_KINDS.includes(r.kind)) return null;
  if (!Number.isInteger(r.amount) || r.amount <= 0) return null;
  if (!Number.isInteger(r.day) || r.day < 1 || r.day > 31) return null;
  if (!isValidYm(r.startYm) || !(r.handledYm === '' || isValidYm(r.handledYm))) return null;
  const { date: _d, ...base } = normalize({ ...r, date: PLACEHOLDER_DATE });
  return { id: r.id, ...base, day: r.day, startYm: r.startYm, handledYm: r.handledYm };
}

// '' / 'account' / non-strings mean Account, which is stored as no field at all.
function normPaidWith(v) {
  return typeof v === 'string' && v !== '' && v !== 'account' ? v : '';
}

export function categoriesFor(state, kind) {
  return kind === 'cardbill' ? state.cards : state.categories[kind];
}

export function saveState(storage, state) {
  storage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function validate(state, f, existing = null) {
  if (!KINDS.includes(f.kind)) throw new Error('Choose earning, spend, investment, saving, khairat or card bill.');
  if (typeof f.date !== 'string' || !isValidISODate(f.date)) throw new Error('Enter a valid date.');
  if (!Number.isInteger(f.amount) || f.amount <= 0) throw new Error('Amount must be greater than zero.');
  // An edit may keep the entry's current category even if it was since removed from the list.
  const unchanged = existing && existing.kind === f.kind && existing.category === f.category;
  if (!unchanged && !categoriesFor(state, f.kind).includes(f.category)) throw new Error(`Unknown ${f.kind} category: ${f.category}`);
  const pw = f.kind === 'spend' ? normPaidWith(f.paidWith) : '';
  const keepsPw = existing && existing.kind === 'spend' && existing.paidWith === pw;
  if (pw && !keepsPw && !state.cards.includes(pw)) throw new Error(`Unknown card: ${pw}`);
}

// validate/normalize are shared with recurring items, which have a day rather than a date.
const PLACEHOLDER_DATE = '2000-01-01';

function normalize(f) {
  const out = {
    date: f.date,
    kind: f.kind,
    category: f.category,
    amount: f.amount,
    avoidable: f.kind === 'spend' && f.avoidable === true,
    note: typeof f.note === 'string' ? f.note.trim() : '',
  };
  const pw = f.kind === 'spend' ? normPaidWith(f.paidWith) : '';
  if (pw) out.paidWith = pw;
  return out;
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
  if (!CATEGORY_KINDS.includes(kind)) throw new Error(`Unknown kind: ${kind}`);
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
  next.recurring = (state.recurring || []).map((r) => (r.kind === kind && r.category === oldName ? { ...r, category: n } : r));
  if (kind === 'earning' && Array.isArray(state.khairatExempt)) {
    next.khairatExempt = state.khairatExempt.map((c) => (c === oldName ? n : c));
  }
  if (kind === 'saving' && state.fundTargets && Object.hasOwn(state.fundTargets, oldName)) {
    const { [oldName]: target, ...rest } = state.fundTargets;
    next.fundTargets = { ...rest };
    setOwn(next.fundTargets, n, target);
  }
  return next;
}

export function deleteCategory(state, kind, name) {
  checkKind(kind);
  if (name === FALLBACK[kind]) throw new Error(`"${name}" cannot be deleted.`);
  if (!state.categories[kind].includes(name)) throw new Error(`Unknown category: ${name}`);
  const next = withCategories(state, kind, state.categories[kind].filter((c) => c !== name));
  next.entries = state.entries.map((e) => (e.kind === kind && e.category === name ? { ...e, category: FALLBACK[kind] } : e));
  next.recurring = (state.recurring || []).map((r) => (r.kind === kind && r.category === name ? { ...r, category: FALLBACK[kind] } : r));
  if (kind === 'earning' && Array.isArray(state.khairatExempt)) {
    next.khairatExempt = state.khairatExempt.filter((c) => c !== name);
  }
  if (kind === 'saving' && state.fundTargets && Object.hasOwn(state.fundTargets, name)) {
    const { [name]: _dropped, ...rest } = state.fundTargets;
    next.fundTargets = rest;
  }
  return next;
}

export function setFundTarget(state, name, paise) {
  if (!state.categories.saving.includes(name)) throw new Error(`Unknown saving category: ${name}`);
  if (!Number.isInteger(paise) || paise < 0) throw new Error('Target must be a whole number of paise, zero or more.');
  const fundTargets = { ...state.fundTargets };
  setOwn(fundTargets, name, paise);
  return { ...state, fundTargets };
}

export function setKhairatExempt(state, name, exempt) {
  if (!state.categories.earning.includes(name)) throw new Error(`Unknown earning category: ${name}`);
  const has = state.khairatExempt.includes(name);
  if (exempt === has) return state;
  return { ...state, khairatExempt: exempt ? [...state.khairatExempt, name] : state.khairatExempt.filter((c) => c !== name) };
}

function cleanCardName(name) {
  const n = typeof name === 'string' ? name.trim() : '';
  if (!n) throw new Error('Enter a card name.');
  if (n.toLowerCase() === 'account') throw new Error('That name is reserved.');
  return n;
}

export function addCard(state, name) {
  const n = cleanCardName(name);
  if (hasName(state.cards, n)) throw new Error('A card with that name already exists.');
  return { ...state, cards: [...state.cards, n] };
}

export function renameCard(state, oldName, newName) {
  if (!state.cards.includes(oldName)) throw new Error(`Unknown card: ${oldName}`);
  const n = cleanCardName(newName);
  if (hasName(state.cards.filter((c) => c !== oldName), n)) throw new Error('A card with that name already exists.');
  return {
    ...state,
    cards: state.cards.map((c) => (c === oldName ? n : c)),
    entries: state.entries.map((e) => {
      if (e.kind === 'spend' && e.paidWith === oldName) return { ...e, paidWith: n };
      if (e.kind === 'cardbill' && e.category === oldName) return { ...e, category: n };
      return e;
    }),
    recurring: (state.recurring || []).map((r) => (r.kind === 'spend' && r.paidWith === oldName ? { ...r, paidWith: n } : r)),
  };
}

export function deleteCard(state, name) {
  if (!state.cards.includes(name)) throw new Error(`Unknown card: ${name}`);
  let due = 0;
  for (const e of state.entries) {
    if (e.kind === 'spend' && e.paidWith === name) due += e.amount;
    else if (e.kind === 'cardbill' && e.category === name) due -= e.amount;
  }
  if (due !== 0) throw new Error('Pay off this card first.');
  // Recurring spends on this card become Account.
  const recurring = (state.recurring || []).map((r) => {
    if (r.kind !== 'spend' || r.paidWith !== name) return r;
    const { paidWith: _gone, ...rest } = r;
    return rest;
  });
  return { ...state, cards: state.cards.filter((c) => c !== name), recurring };
}

function checkRecurringFields(f) {
  if (!RECURRING_KINDS.includes(f.kind)) throw new Error('Choose earning, spend, investment, saving or khairat.');
  if (!Number.isInteger(f.day) || f.day < 1 || f.day > 31) throw new Error('Day must be a whole number from 1 to 31.');
}

// Recurring items are validated exactly as entries are (kind, category, amount, paidWith); the date is not stored.
export function addRecurring(state, fields) {
  checkRecurringFields(fields);
  validate(state, { ...fields, date: PLACEHOLDER_DATE });
  const startYm = fields.startYm === undefined ? monthOf(todayISO()) : fields.startYm;
  if (!isValidYm(startYm)) throw new Error('Enter a valid start month.');
  const handledYm = fields.handledYm || '';
  if (handledYm !== '' && !isValidYm(handledYm)) throw new Error('Enter a valid month.');
  const { date: _d, ...base } = normalize({ ...fields, date: PLACEHOLDER_DATE });
  const item = { id: crypto.randomUUID(), ...base, day: fields.day, startYm, handledYm };
  return { ...state, recurring: [...(state.recurring || []), item] };
}

export function updateRecurring(state, id, { amount, day } = {}) {
  const existing = (state.recurring || []).find((r) => r.id === id);
  if (!existing) throw new Error('Recurring item not found.');
  const merged = { ...existing };
  if (amount !== undefined) merged.amount = amount;
  if (day !== undefined) merged.day = day;
  checkRecurringFields(merged);
  validate(state, { ...merged, date: PLACEHOLDER_DATE }, existing);
  return { ...state, recurring: state.recurring.map((r) => (r.id === id ? merged : r)) };
}

export function deleteRecurring(state, id) {
  return { ...state, recurring: (state.recurring || []).filter((r) => r.id !== id) };
}

export function markRecurringHandled(state, id, ym) {
  if (!isValidYm(ym)) throw new Error('Enter a valid month.');
  if (!(state.recurring || []).some((r) => r.id === id)) throw new Error('Recurring item not found.');
  return { ...state, recurring: state.recurring.map((r) => (r.id === id ? { ...r, handledYm: ym } : r)) };
}
