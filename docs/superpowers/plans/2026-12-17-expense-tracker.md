# Expense Tracker Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An offline iPhone Home Screen web app for logging daily earnings, spends (with an Avoidable switch) and investments in ₹, with day and month totals, category breakdown, and CSV export/import.

**Architecture:** Static files, no build step. Pure logic lives in small ES modules under `src/` (money, dates, store, summary, csv, importer) tested with `node --test`. The UI (`src/ui/`) renders with plain DOM + template strings on hash routes and is tested end-to-end with Playwright against a local static server that serves the app under the sub-path `/expense-tracker/`, exactly as GitHub Pages will. A service worker caches the app shell for offline use.

**Tech Stack:** HTML, CSS, vanilla JavaScript (ES modules), `localStorage`, Service Worker, Web App Manifest. Tests: Node 22 `node:test` + `node:assert/strict`; Playwright (pre-installed globally — load it with `createRequire(import.meta.url)('playwright')`, never `npm install` it). No npm dependencies.

**Spec:** `docs/superpowers/specs/2026-12-17-expense-tracker-design.md`

## Global Constraints

- No npm dependencies, no build step; every file is served as written.
- All URLs in HTML, CSS, JS, manifest and service worker are **relative** (`./…`); the app must work at `https://<user>.github.io/expense-tracker/`.
- Currency ₹ with Indian grouping via `Intl.NumberFormat('en-IN')`: `₹1,00,000`; paise shown only when non-zero (`₹1,250.50`).
- Amounts stored as **integer paise**.
- Dates stored as `YYYY-MM-DD` strings in the phone's **local** time zone. Never derive a date with `toISOString()`.
- Free = Earned − Spent − Invested. Investments are never counted in Spent.
- `avoidable` is only ever `true` on `kind: 'spend'`.
- Default categories — spend: Food, Travel, Going out, Shopping, Bills, Miscellaneous; earning: Salary, Freelance, Other; investment: Stocks, Mutual funds, Savings, Other. Fallbacks that cannot be deleted: `Miscellaneous` (spend), `Other` (earning, investment).
- CSV header exactly `date,kind,category,amount,avoidable,note`.
- App name/short name: `Expenses`.
- Personal data (any `*.csv` with real spends) is never committed. `.gitignore` contains `*.csv` and `data/`.
- Unit tests run with `TZ=Asia/Kolkata` (set in `package.json`), so time-zone bugs show up.
- Light and dark mode via `prefers-color-scheme`; tap targets ≥ 44px; `env(safe-area-inset-*)` padding.
- Any user text inserted into HTML goes through `escapeHtml` (Task 6).

## Review Focus

1. **Typed amounts like `1,250`, `₹ 500`, `1250.5`, `abc`, `0`, `-20`, `1.234`.** Expect the first three to parse to paise; the rest are rejected with no save. Pinned in Task 1.
2. **Logging just after midnight in India.** At 00:30 IST, "today" must be the new date, not yesterday (the `toISOString` bug). Pinned in Task 2.
3. **CSV exported from Excel or Numbers:** a BOM, CRLF line endings, quoted notes containing commas, quotes or newlines, header in a different case, trailing blank lines. Expect a clean round-trip, with no rows lost and bad rows reported with their line number. Pinned in Task 5.
4. **Served under `/expense-tracker/` and opened offline after the first visit.** Expect every asset to load and an offline reload to show the app with its data. Pinned in Task 9.
5. **Corrupt or missing saved data** (a half-written JSON string). Expect the app to open, with the raw text kept under a backup key instead of being overwritten. Pinned in Task 3.
6. **A note containing `<img src=x onerror=…>`, typed or imported.** Expect it shown as text, never run. Pinned in Task 7.

---

## File Structure

```
index.html                 app shell, iOS meta tags, <main id="app">
styles.css                 all styling
manifest.webmanifest       PWA manifest
sw.js                      service worker (app-shell cache)
icons/icon-180.png, icon-192.png, icon-512.png, icon.svg
src/money.js               parseAmount, formatINR
src/dates.js               todayISO, monthOf, shiftMonth, shiftDay, formatDayHeading, formatMonthHeading
src/store.js               state shape, defaults, load/save, entry CRUD, category ops
src/summary.js             summarize, monthSummary, daySummary
src/csv.js                 toCSV, parseCSV
src/importer.js            planImport, applyImport
src/ui/html.js             escapeHtml, html helpers
src/ui/app.js              boot, router, render dispatch, storage wiring
src/ui/month.js            month view
src/ui/day.js              day view
src/ui/entry-form.js       add/edit form
src/ui/settings.js         categories, export, import screens
tests/unit/*.test.js       node:test unit tests
tests/e2e/server.js        static server mounting repo at /expense-tracker/
tests/e2e/helpers.js       launch iPhone-emulated page against server
tests/e2e/*.test.js        Playwright flows run by node:test
package.json, .gitignore, .nojekyll, README.md
```

### Data model (Task 3 defines; everything else consumes)

```js
// Entry
{ id: string, date: 'YYYY-MM-DD', kind: 'earning'|'spend'|'investment',
  category: string, amount: number /* integer paise > 0 */,
  avoidable: boolean, note: string, createdAt: number /* ms */ }

// State
{ version: 1, entries: Entry[],
  categories: { spend: string[], earning: string[], investment: string[] } }
```

### Routes (Task 6 defines; later tasks add views)

| Hash | View |
|---|---|
| `#/` or empty | month view for the current month |
| `#/month/YYYY-MM` | month view |
| `#/day/YYYY-MM-DD` | day view |
| `#/add?date=YYYY-MM-DD&kind=spend` | entry form, new |
| `#/edit/<id>` | entry form, existing |
| `#/settings` | settings (categories, export, import) |

### `data-testid` names (shared by UI tasks and e2e tests)

`month-title`, `month-prev`, `month-next`, `total-earned`, `total-spent`, `total-invested`, `total-free`, `total-avoidable`, `cat-row` (one per spend category, with `data-category`), `day-group` (with `data-date`), `day-link`, `entry-row` (with `data-id`), `add-button`, `settings-link`, `day-title`, `day-prev`, `day-next`, `day-picker`, `day-total-spent`, `day-total-earned`, `day-total-invested`, `form-kind-<kind>`, `form-amount`, `form-category`, `form-date`, `form-avoidable`, `form-note`, `form-save`, `form-delete`, `form-error`, `cat-list-<kind>`, `cat-add-<kind>`, `export-button`, `import-file`, `import-text`, `import-preview`, `import-include-dupes`, `import-confirm`.

---

### Task 1: Project skeleton and money

**Files:**
- Create: `package.json`, `.gitignore`, `.nojekyll` (empty), `src/money.js`
- Test: `tests/unit/money.test.js`

**Interfaces:**
- Produces: `parseAmount(input: string): number | null` (paise, or `null` if invalid); `formatINR(paise: number): string`.

- [ ] **Step 1: Create `package.json`**

```json
{
  "name": "expense-tracker",
  "private": true,
  "type": "module",
  "scripts": {
    "test": "TZ=Asia/Kolkata node --test tests/unit/",
    "test:e2e": "node --test --test-concurrency=1 tests/e2e/",
    "serve": "node tests/e2e/server.js"
  }
}
```

`.gitignore`: `node_modules/`, `*.csv`, `data/`, `test-results/`.

- [ ] **Step 2: Write failing tests in `tests/unit/money.test.js`**

```js
test('parseAmount accepts plain, grouped, symbol and decimal input', () => {
  assert.equal(parseAmount('500'), 50000);
  assert.equal(parseAmount('1,250'), 125000);
  assert.equal(parseAmount('₹ 500'), 50000);
  assert.equal(parseAmount('1250.5'), 125050);
  assert.equal(parseAmount('1,00,000.25'), 10000025);
  assert.equal(parseAmount('  42 '), 4200);
});
test('parseAmount rejects invalid input', () => {
  for (const bad of ['', 'abc', '0', '0.00', '-20', '1.234', '12a', '1..2'])
    assert.equal(parseAmount(bad), null, bad);
});
test('formatINR uses Indian grouping and hides zero paise', () => {
  assert.equal(formatINR(10000000), '₹1,00,000');
  assert.equal(formatINR(125050), '₹1,250.50');
  assert.equal(formatINR(0), '₹0');
  assert.equal(formatINR(-250000), '−₹2,500');   // U+2212 minus
});
```

- [ ] **Step 3: Run `npm test` — expect FAIL (module not found).**

- [ ] **Step 4: Implement `src/money.js`.** Strip `₹`, commas and whitespace, then match `/^\d+(\.\d{1,2})?$/`. Convert to paise with string arithmetic (split on `.`, pad the fraction to 2 digits), never `* 100` on a float. `formatINR` uses `Intl.NumberFormat('en-IN', {minimumFractionDigits, maximumFractionDigits})` with 0 or 2 decimals, prefixes `₹`, and puts `−` before `₹` for negatives.

- [ ] **Step 5: Run `npm test` — expect PASS.**

- [ ] **Step 6: Commit** — `git add package.json .gitignore .nojekyll src/money.js tests/unit/money.test.js && git commit -m "Add project skeleton and money parsing/formatting"`

---

### Task 2: Dates

**Files:**
- Create: `src/dates.js`
- Test: `tests/unit/dates.test.js`

**Interfaces:**
- Produces:
  - `todayISO(now?: Date): string` — local `YYYY-MM-DD`
  - `monthOf(iso: string): string` — `'YYYY-MM'`
  - `shiftMonth(ym: string, n: number): string`
  - `shiftDay(iso: string, n: number): string`
  - `isValidISODate(s: string): boolean` — real calendar date only
  - `formatMonthHeading(ym: string): string` — e.g. `'December 2026'`
  - `formatDayHeading(iso: string): string` — e.g. `'Thu 17 Dec'`

- [ ] **Step 1: Write failing tests**

```js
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
```

- [ ] **Step 2: Run `npm test` — expect FAIL.**
- [ ] **Step 3: Implement `src/dates.js`.** Build dates with `new Date(y, m - 1, d)` (local time) and read them back with `getFullYear/getMonth/getDate`. Headings use `Intl.DateTimeFormat('en-GB', …)`; assemble `formatDayHeading` from parts so the output is exactly `Thu 17 Dec`.
- [ ] **Step 4: Run `npm test` — expect PASS.**
- [ ] **Step 5: Commit** — `git commit -m "Add local-time date helpers"` (with the two files added).

---

### Task 3: Store — state, persistence, entries, categories

**Files:**
- Create: `src/store.js`
- Test: `tests/unit/store.test.js`

**Interfaces:**
- Consumes: `isValidISODate` (Task 2).
- Produces:
  - `STORAGE_KEY = 'expenses.v1'`, `BACKUP_KEY = 'expenses.corrupt-backup'`
  - `KINDS = ['earning', 'spend', 'investment']`
  - `FALLBACK = { spend: 'Miscellaneous', earning: 'Other', investment: 'Other' }`
  - `defaultState(): State`
  - `loadState(storage: Storage-like {getItem,setItem}): State`
  - `saveState(storage, state: State): void`
  - `addEntry(state, fields: {date, kind, category, amount, avoidable?, note?}, now?: number): State` — returns new state; generates `id` (`crypto.randomUUID()`) and `createdAt`; throws `Error` with a readable message on invalid fields
  - `updateEntry(state, id, fields): State`
  - `deleteEntry(state, id): State`
  - `addCategory(state, kind, name): State`
  - `renameCategory(state, kind, oldName, newName): State` — renames on entries too
  - `deleteCategory(state, kind, name): State` — moves entries to `FALLBACK[kind]`; throws if `name === FALLBACK[kind]`

All operations are pure (they never mutate the state they are given).

- [ ] **Step 1: Write failing tests**, using an in-memory `{getItem, setItem}` fake:
  - `defaultState()` has `version: 1`, `entries: []` and the exact default category lists from Global Constraints.
  - `loadState` on empty storage returns `defaultState()`.
  - `saveState` then `loadState` round-trips an entry.
  - `loadState` with `'{"version":1,"entr'` stored returns `defaultState()` **and** `BACKUP_KEY` now holds that exact raw string.
  - `addEntry` with `kind: 'earning', avoidable: true` stores `avoidable: false`.
  - `addEntry` throws for: amount `0`, amount `12.5` (not an integer), date `'2026-02-30'`, kind `'gift'`, and a category not in that kind's list.
  - `addEntry` does not mutate its input state (`assert.notEqual(next, prev)`, and `prev.entries.length` is unchanged).
  - `updateEntry` changes the amount and keeps `id` and `createdAt`. Switching kind to investment clears `avoidable`.
  - `deleteEntry` removes only that id.
  - `deleteCategory(state, 'spend', 'Food')` moves the Food entries to `Miscellaneous`. Deleting `Miscellaneous` throws.
  - `renameCategory` renames on existing entries. Renaming to a name that already exists (case-insensitive) throws.
  - `addCategory` trims the name and rejects empty names and duplicates (case-insensitive).
- [ ] **Step 2: Run `npm test` — expect FAIL.**
- [ ] **Step 3: Implement `src/store.js`.** `loadState` merges any missing default category kinds so a future field can't crash the app, and never writes to `STORAGE_KEY` itself.
- [ ] **Step 4: Run `npm test` — expect PASS.**
- [ ] **Step 5: Commit** — `git commit -m "Add state store with entries and categories"`.

---

### Task 4: Summaries

**Files:**
- Create: `src/summary.js`
- Test: `tests/unit/summary.test.js`

**Interfaces:**
- Consumes: Entry shape (Task 3), `monthOf` (Task 2).
- Produces:
  - `summarize(entries: Entry[]): { earned, spent, invested, free, avoidable, byCategory: {category, amount}[] }` — all paise; `byCategory` covers spends only, sorted by amount descending, then name.
  - `monthSummary(entries, ym): Summary & { days: { date, entries: Entry[], summary: Summary }[] }` — only entries in that month; `days` newest date first; entries within a day sorted by `createdAt` descending.
  - `daySummary(entries, iso): Summary & { entries: Entry[] }`.

- [ ] **Step 1: Write failing tests** with a fixture: Dec earning 85,000 (Salary), spends Food 300 (avoidable), Food 1,200, Travel 800, investment Stocks 20,000; one Nov spend of 500.
  - `monthSummary(e, '2026-12')`: earned `8500000`, spent `230000`, invested `2000000`, free `6270000`, avoidable `30000`, byCategory `[{Food,150000},{Travel,80000}]`. The Nov spend is excluded.
  - An empty month gives all zeros, `byCategory: []` and `days: []`.
  - Free goes negative when spent > earned (`-…`).
  - `days` are ordered newest first, and entries within a day are ordered by `createdAt` descending.
  - `daySummary` totals only that date.
- [ ] **Step 2: Run — expect FAIL.**  **Step 3: Implement.**  **Step 4: Run — expect PASS.**
- [ ] **Step 5: Commit** — `git commit -m "Add day and month summaries"`.

---

### Task 5: CSV and import planning

**Files:**
- Create: `src/csv.js`, `src/importer.js`
- Test: `tests/unit/csv.test.js`, `tests/unit/importer.test.js`

**Interfaces:**
- Consumes: `parseAmount` (CSV amounts are plain decimals; no `formatINR`), `isValidISODate`, `KINDS`, `addEntry`, `addCategory` (Tasks 1–3).
- Produces:
  - `CSV_HEADER = 'date,kind,category,amount,avoidable,note'`
  - `toCSV(entries: Entry[]): string` — header plus one row per entry, sorted by date then `createdAt` ascending; amount as plain decimal (`1250.50`, `500`); avoidable `yes`/`no`; RFC 4180 quoting; `\n` line endings; trailing newline.
  - `parseCSV(text: string): { rows: {line: number, date, kind, category, amount /* paise */, avoidable: boolean, note}[], errors: {line: number, reason: string}[] }`
  - `planImport(state: State, text: string): { rows, duplicates: rows[], errors, newCategories: {kind, name}[], totals: {earned, spent, invested} }` — `rows` excludes duplicates; totals cover `rows` only.
  - `applyImport(state, plan, { includeDuplicates: boolean }): State`

- [ ] **Step 1: Write failing tests in `csv.test.js`:**
  - A round trip of entries whose notes contain `,`, `"` and a newline produces equal fields.
  - Parsing handles a leading BOM `\uFEFF`, CRLF line endings, a header in any case (`Date,Kind,…`), trailing blank lines, and a missing `note` column value.
  - `avoidable` accepts `yes`/`no`/`true`/`false`/`1`/`0`/blank, in any case. Blank means `false`, and it is forced to `false` for non-spend rows.
  - Errors give the 1-based line number in the file and a reason for each of: a bad date (`01/11/2026` → `"date must be YYYY-MM-DD"`), a bad kind, a bad amount, and an empty category. Good rows around a bad one are still returned.
  - A wrong header gives a single error on line 1 and no rows.
- [ ] **Step 2: Write failing tests in `importer.test.js`:**
  - An unknown category `Gym` on a spend row appears in `newCategories`, and `applyImport` adds it to `categories.spend`.
  - A category matching an existing one case-insensitively (`food`) maps to `Food` and is not new.
  - A row identical to an existing entry in date, kind, category, amount and note goes into `duplicates`, not `rows`. `applyImport` with `includeDuplicates: false` skips it, and with `true` adds it.
  - Two identical rows within the same file are both kept (they are not duplicates of *existing* data).
  - `applyImport` keeps the existing entries (it adds, never replaces).
  - `totals` add up the non-duplicate rows by kind.
- [ ] **Step 3: Run — expect FAIL.**  **Step 4: Implement both modules.** Write a small character-by-character RFC 4180 parser (handling quotes, escaped `""`, and newlines inside quotes) with no library.  **Step 5: Run — expect PASS.**
- [ ] **Step 6: Commit** — `git commit -m "Add CSV export/parse and import planning"`.

---

### Task 6: App shell, router, month view, add-entry form

**Files:**
- Create: `index.html`, `styles.css`, `src/ui/html.js`, `src/ui/app.js`, `src/ui/month.js`, `src/ui/entry-form.js`, `tests/e2e/server.js`, `tests/e2e/helpers.js`
- Test: `tests/e2e/month-and-add.test.js`, `tests/unit/html.test.js`

**Interfaces:**
- Consumes: all of Tasks 1–4.
- Produces:
  - `escapeHtml(s: string): string` in `src/ui/html.js` (escapes `& < > " '`).
  - `src/ui/app.js`: on `DOMContentLoaded`, loads state from `localStorage`, renders on `hashchange`, and exports `getState()` and `commit(nextState)` (save + re-render) for the view modules. Each view module exports `render(root: HTMLElement, ctx: { state, params, commit, navigate(hash) }): void`.
  - `tests/e2e/server.js`: `startServer(): Promise<{ url: string /* http://127.0.0.1:<port>/expense-tracker/ */, close(): Promise<void> }>`. It serves the repo root under `/expense-tracker/`, returns 404 elsewhere, and sets correct MIME types including `.webmanifest` and `.js` (`text/javascript`). It runs standalone when executed directly (port 8080).
  - `tests/e2e/helpers.js`: `openApp({ offline?: boolean } = {}): Promise<{ page, context, browser, server, close() }>` using `devices['iPhone 13']` and `timezoneId: 'Asia/Kolkata'`.
- UI requirements:
  - `index.html` holds the meta tags `viewport` (with `viewport-fit=cover`), `apple-mobile-web-app-capable=yes`, `apple-mobile-web-app-status-bar-style=default`, `apple-mobile-web-app-title=Expenses` and `theme-color`. It loads `<script type="module" src="./src/ui/app.js">`.
  - **Month view:** header `‹ December 2026 ›` and a settings gear. Then four tiles: Earned, Spent, Invested, Free. Free shows in red with `−` when negative. Then an "Avoidable" line, then the spend-by-category bars (bar width = share of month spend), then day groups. Each day heading is a `day-link` to `#/day/…` showing that day's spent total, followed by its entry rows: category · note · amount, with an ⚠ marker if avoidable. Earnings are green with `+`, and investments are marked "Invested". Tapping a row goes to `#/edit/<id>`. A fixed round **+** `add-button` sits bottom-right, above the safe area.
  - **Entry form (add mode):** a segmented Spend / Earning / Investment control with Spend as the default. Amount uses `inputmode="decimal"` and gets focus. Category is a row of tappable chips for that kind (radio inputs), with the first one selected. The date input defaults to `params.date` or `todayISO()`. The **Avoidable** switch (`<input type="checkbox" role="switch">`) is visible only for Spend. Then a note field and a Save button. An invalid amount shows `form-error` with "Enter an amount greater than 0" and saves nothing. Save calls `addEntry` and goes back to `#/month/<month of the entry date>`.
- [ ] **Step 1: Write failing `tests/unit/html.test.js`.** `escapeHtml('<img src=x onerror="a">&\'')` should equal `'&lt;img src=x onerror=&quot;a&quot;&gt;&amp;&#39;'`.
- [ ] **Step 2: Write failing e2e tests** in `month-and-add.test.js`. Each test opens the app fresh, with empty storage.
  - The home page shows `month-title` = the current month heading, and all four totals show `₹0`.
  - Add a spend of `1,250`, choose `Food`, switch Avoidable on, and save. `total-spent` is `₹1,250`, `total-avoidable` is `₹1,250`, `total-free` is `−₹1,250`, and the `cat-row[data-category=Food]` exists.
  - Add an earning of `85000` (Salary) and an investment of `20000`. `total-free` is `₹63,750`, and the Avoidable switch is not visible while Earning is selected.
  - An amount of `abc` shows `form-error`, and no entry is added.
  - Reloading the page keeps the entries.
  - `month-prev` changes the title to the previous month and shows `₹0` totals. `month-next` comes back.
- [ ] **Step 3: Run `npm test && npm run test:e2e` — expect FAIL.**
- [ ] **Step 4: Implement the files above.** Style should be iOS-like: system font (`-apple-system`), a light grey grouped background, white rounded cards, a dark mode via `prefers-color-scheme`, inputs at ≥16px font so iOS doesn't zoom, and `padding: env(safe-area-inset-*)`.
- [ ] **Step 5: Run both suites — expect PASS.** Take one screenshot with an iPhone 13 viewport to `test-results/month.png` and look at it. Check that the totals are readable, nothing overlaps, and the + button sits clear of the home indicator.
- [ ] **Step 6: Commit** — `git commit -m "Add app shell, month view and add-entry form"`.

---

### Task 7: Day view, edit and delete

**Files:**
- Create: `src/ui/day.js`
- Modify: `src/ui/app.js` (routes `#/day/…`, `#/edit/…`), `src/ui/entry-form.js` (edit mode)
- Test: `tests/e2e/day-and-edit.test.js`

**Interfaces:**
- Consumes: `daySummary`, `shiftDay`, `formatDayHeading`, `updateEntry`, `deleteEntry`, the testids.
- Produces: the day view (`day-title`, `day-prev`, `day-next`, a `day-picker` `<input type="date">` that jumps to the chosen day, three day totals, `entry-row`s, and an "Add for this day" button linking to `#/add?date=<iso>`). The form in edit mode is prefilled, has a `form-delete` button guarded by `confirm('Delete this entry?')`, and saves via `updateEntry`.

- [ ] **Step 1: Write failing e2e tests**, with the state seeded by writing `expenses.v1` to localStorage before load:
  - Tapping the `day-link` for 2026-12-03 shows `day-title` "Thu 3 Dec" and that day's entries and totals only.
  - `day-prev` goes to "Wed 2 Dec". Filling `day-picker` with `2026-11-15` shows "Sun 15 Nov".
  - "Add for this day" on 2026-12-03 opens the form with the date `2026-12-03`.
  - Tapping an entry, changing the amount 300 → 450 and saving updates the month totals.
  - Changing an avoidable spend to kind Investment and saving: it no longer counts in Avoidable, and it appears in Invested.
  - Delete (accepting the dialog) removes the entry. Dismissing the dialog keeps it.
  - **Review focus 6:** a seeded note `<img src=x onerror="window.__xss=1">` renders as visible text, and `window.__xss` is undefined.
- [ ] **Step 2: Run — expect FAIL.**  **Step 3: Implement.**  **Step 4: Run all suites — expect PASS.**
- [ ] **Step 5: Commit** — `git commit -m "Add day view and edit/delete"`.

---

### Task 8: Settings — categories, export, import

**Files:**
- Create: `src/ui/settings.js`
- Modify: `src/ui/app.js` (route `#/settings`)
- Test: `tests/e2e/settings.test.js`

**Interfaces:**
- Consumes: `addCategory`, `renameCategory`, `deleteCategory`, `FALLBACK`, `toCSV`, `planImport`, `applyImport`.
- Produces the settings screen:
  - **Categories:** one list per kind (`cat-list-<kind>`), each item with Rename (`prompt`) and Delete (`confirm`; hidden for the fallback), plus an add field (`cat-add-<kind>`). Errors thrown by the store appear inline.
  - **Back up (Export):** `export-button` downloads `expenses-YYYY-MM-DD.csv` through a `Blob` and a temporary `<a download>`. If `navigator.share` with files is available (iOS), offer Share as the first choice so the file can go to Files or iCloud Drive. A help line explains that data only lives on this phone, so back up regularly.
  - **Import:** a file picker (`import-file`, `accept=".csv,text/csv,text/plain"`) **or** a paste box (`import-text`) with a "Preview" button. `import-preview` shows the count of rows to add, earned, spent and invested totals in ₹, any new categories, the duplicates count with the `import-include-dupes` switch (off by default), and each error as "Line N: reason". `import-confirm` shows "Add N entries" and stays disabled when N = 0. Nothing is saved before confirm. After confirm, show "Added N entries" and clear the inputs.
- [ ] **Step 1: Write failing e2e tests:**
  - Adding the spend category "Gym" makes it appear as a chip in the add form.
  - Renaming "Food" to "Groceries" renames the seeded Food entries in the month view.
  - Deleting "Travel" moves its entries to Miscellaneous. Miscellaneous has no Delete button.
  - Export downloads a file whose text starts with `date,kind,category,amount,avoidable,note` and contains the seeded rows. Use Playwright's `page.waitForEvent('download')`, with `navigator.share` stubbed to undefined.
  - Pasting 3 valid rows, 1 bad row and 1 row duplicating a seeded entry: the preview shows "3" to add, "1 likely duplicate" and "Line 5: …". The storage is unchanged until confirm, and after confirm the month totals include the 3 rows.
  - Turning on include-duplicates gives "Add 4 entries".
  - Importing a file from `setInputFiles` with a BOM and CRLF line endings works.
- [ ] **Step 2: Run — expect FAIL.**  **Step 3: Implement.**  **Step 4: Run all — expect PASS.**
- [ ] **Step 5: Commit** — `git commit -m "Add settings: categories, export and import"`.

---

### Task 9: Installable and offline (manifest, icons, service worker)

**Files:**
- Create: `manifest.webmanifest`, `sw.js`, `icons/icon.svg`, `icons/icon-180.png`, `icons/icon-192.png`, `icons/icon-512.png`, `tests/e2e/make-icons.js` (renders the SVG to PNGs with Playwright; committed so the icons can be regenerated)
- Modify: `index.html` (manifest link, `apple-touch-icon` → `./icons/icon-180.png`, SW registration), `src/ui/app.js` (register `./sw.js` with `{ scope: './' }`; call `navigator.storage?.persist?.()` once)
- Test: `tests/unit/sw-assets.test.js`, `tests/e2e/offline.test.js`

**Interfaces:**
- Produces:
  - Manifest: `name` / `short_name` `Expenses`, `start_url: "./"`, `scope: "./"`, `display: "standalone"`, `background_color` and `theme_color` matching the CSS, icons 192 and 512 (`purpose: "any maskable"` on the 512).
  - `sw.js`: `const CACHE = 'expenses-v1'` and `const ASSETS = [...]`, listing every app file with a relative path, starting with `'./'` and `'./index.html'`. On install it pre-caches `ASSETS` and calls `skipWaiting`. On activate it deletes other caches and calls `clients.claim`. On fetch (GET, same origin) it serves from the cache first, falls back to the network, and serves `./index.html` for navigations when offline. **A rule in a comment at the top of `sw.js`: bump `CACHE` whenever any app file changes.**
  - Icon: a simple ₹ glyph on a solid rounded-square colour, readable at 60px. iOS adds its own mask, so the PNGs are full-bleed squares.
- [ ] **Step 1: Write failing `tests/unit/sw-assets.test.js`.** Read `sw.js` as text and extract the `ASSETS` array. Assert that every listed path exists on disk, that every file under `src/` (excluding tests), plus `index.html`, `styles.css`, `manifest.webmanifest` and the icons, is listed, and that no entry starts with `/`.
- [ ] **Step 2: Write failing `tests/e2e/offline.test.js`** (**Review focus 4**), served under `/expense-tracker/`:
  - The manifest is fetched from `…/expense-tracker/manifest.webmanifest` with status 200, and its `start_url` resolves inside `/expense-tracker/`.
  - Wait for `navigator.serviceWorker.ready`, then add an entry. Call `context.setOffline(true)` and reload. The app renders, the entry is still there, and an entry can be added offline.
  - No request in the session gets a 404 (collect them with `page.on('response')`).
- [ ] **Step 3: Run — expect FAIL.**  **Step 4: Implement, and generate the PNGs with `node tests/e2e/make-icons.js`.**  **Step 5: Run all — expect PASS.**
- [ ] **Step 6: Commit** — `git commit -m "Make app installable and offline-capable"`.

---

### Task 10: README and deploy (controller task, not a subagent)

**Files:**
- Create: `README.md`

- [ ] **Step 1: Write `README.md`** covering: what it is; how to install it on an iPhone (open the URL in **Safari** → Share → **Add to Home Screen**); that the data lives on the phone and is lost if the icon is deleted, so use Settings → Back up regularly; how to run the tests (`npm test`, `npm run test:e2e`); and the rule to bump `CACHE` in `sw.js` on every change.
- [ ] **Step 2: Run the full verification:** `npm test && npm run test:e2e`, with every test passing. Read the output.
- [ ] **Step 3: Commit the README.**
- [ ] **Step 4: Offer the user a public repo named `expense-tracker`** (`offer_new_repository`). Once it exists, add the remote and push `main`.
- [ ] **Step 5: Enable GitHub Pages** from branch `main`, folder `/` (`gh api -X POST repos/<owner>/expense-tracker/pages -f "source[branch]=main" -f "source[path]=/"`). If that's refused, give the user the Settings → Pages steps. Wait until `https://<owner>.github.io/expense-tracker/` returns 200, and check that `manifest.webmanifest` and `sw.js` are served.
- [ ] **Step 6: Hand the user the URL and the install steps.**

Preloading the user's 144 spends is **not** part of this plan. It happens after deploy, as the spec describes: the user pastes the spends, I convert them to CSV and show them back, and they're loaded only with the user's yes, through Import.
