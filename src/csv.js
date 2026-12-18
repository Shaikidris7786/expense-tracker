import { parseAmount } from './money.js';
import { isValidISODate } from './dates.js';
import { KINDS } from './store.js';

export const CSV_HEADER = 'date,kind,category,amount,avoidable,note,paidWith';
const HEADER_CELLS = CSV_HEADER.split(',').map((c) => c.toLowerCase()); // header cells are compared lowercased

function quote(cell) {
  return /[",\r\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell;
}

function formatAmount(paise) {
  const rupees = Math.floor(paise / 100);
  const rem = paise % 100;
  return rem === 0 ? String(rupees) : `${rupees}.${String(rem).padStart(2, '0')}`;
}

export function toCSV(entries) {
  const sorted = [...entries].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.createdAt - b.createdAt));
  const lines = [CSV_HEADER];
  for (const e of sorted) {
    lines.push([e.date, e.kind, e.category, formatAmount(e.amount), e.avoidable ? 'yes' : 'no', e.note ?? '', e.paidWith ?? ''].map(quote).join(','));
  }
  return lines.join('\n') + '\n';
}

// RFC 4180 tokenizer. Returns records with the physical line they start on.
function tokenize(text) {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const records = [];
  let cells = [];
  let cell = '';
  let quoted = false;   // inside quotes
  let wasQuoted = false; // current cell had quotes
  let recordQuoted = false; // any cell in this record had quotes (so it is not blank)
  let line = 1;
  let startLine = 1;
  const endCell = () => { cells.push(cell); cell = ''; wasQuoted = false; };
  const endRecord = () => {
    endCell();
    const blank = cells.length === 1 && cells[0] === '' && !recordQuoted;
    if (!blank) records.push({ line: startLine, cells });
    cells = [];
    recordQuoted = false;
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else {
        if (ch === '\n') line++;
        cell += ch;
      }
    } else if (ch === '"' && cell === '' && !wasQuoted) {
      quoted = true; wasQuoted = true; recordQuoted = true;
    } else if (ch === ',') {
      endCell();
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      endRecord();
      line++;
      startLine = line;
    } else {
      cell += ch;
    }
  }
  let unterminated = null;
  if (quoted) unterminated = startLine;
  else if (cell !== '' || cells.length > 0 || wasQuoted) endRecord();
  return { records, unterminated };
}

function parseAvoidable(raw) {
  const v = raw.trim().toLowerCase();
  if (v === '' || v === 'no' || v === 'false' || v === '0') return false;
  if (v === 'yes' || v === 'true' || v === '1') return true;
  return null;
}

// Excel pads rows with empty trailing cells; drop them (never below the 5 required columns).
function trimTrailing(cells) {
  const out = cells.slice();
  while (out.length > 5 && out[out.length - 1].trim() === '') out.pop();
  return out;
}

export function parseCSV(text) {
  const { records, unterminated } = tokenize(text);
  const rows = [];
  const errors = [];
  const [head, ...body] = records;
  const h = head ? trimTrailing(head.cells).map((c) => c.trim().toLowerCase()) : [];
  const headerOk = h.length >= 5 && h.length <= HEADER_CELLS.length && h.every((c, i) => c === HEADER_CELLS[i]);
  if (!headerOk) {
    return { rows, errors: [{ line: head ? head.line : 1, reason: `header must be ${CSV_HEADER}` }] };
  }
  for (const { line, cells: rawCells } of body) {
    const cells = trimTrailing(rawCells);
    if (cells.length < 5 || cells.length > HEADER_CELLS.length) {
      errors.push({ line, reason: 'expected 5 to 7 columns' });
      continue;
    }
    const date = cells[0].trim();
    const kind = cells[1].trim().toLowerCase();
    const category = cells[2].trim();
    const amount = parseAmount(cells[3]);
    const avoidable = parseAvoidable(cells[4]);
    const note = cells[5] ?? '';
    const paidWith = (cells[6] ?? '').trim();
    let reason = null;
    if (!isValidISODate(date)) reason = 'date must be YYYY-MM-DD';
    else if (!KINDS.includes(kind)) reason = 'kind must be earning, spend, investment, saving, khairat or cardbill';
    else if (!category) reason = 'category is required';
    else if (amount === null) reason = 'amount must be a positive number with at most 2 decimals';
    else if (avoidable === null) reason = 'avoidable must be yes or no';
    if (reason) { errors.push({ line, reason }); continue; }
    rows.push({ line, date, kind, category, amount, avoidable: kind === 'spend' && avoidable, note, paidWith });
  }
  if (unterminated !== null) errors.push({ line: unterminated, reason: 'unterminated quote' });
  return { rows, errors };
}
