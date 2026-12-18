# Payment Mode, Credit Cards and Card Due Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax.

**Goal:**
- Spends record **Paid with** (Account or a named card).
- A new `cardbill` kind pays a card. It lowers Free and Card due, and it is not counted in Spent.
- A Cards card on the month view, a `#/cards` screen, and a Credit cards section in Settings.

**Architecture:** This extends the existing plain-JS modules.
- `src/store.js`: the `cardbill` kind, `state.cards`, `paidWith`, the v2→v3 migration, and the card operations.
- `src/summary.js`: card sums and dues.
- `src/csv.js` and `src/importer.js`: a seventh column.
- `src/ui/*`: the form, rows, month card, a new `src/ui/cards.js` screen, and Settings.

There are no new dependencies and still no build step.

**Tech Stack:** Vanilla ES modules, `node:test` (`npm test`), Playwright e2e (`npm run test:e2e`, pre-installed; load it with `createRequire(import.meta.url)('playwright')`, iPhone 13 emulation, `timezoneId: 'Asia/Kolkata'`, server from `tests/e2e/server.js`).

**Spec:** `docs/superpowers/specs/2026-12-17-payment-modes-and-cards-design.md` (and `2026-12-17-khairat-and-funds-design.md`, which this builds on).

## Global Constraints

- **Storage**
  - The storage key stays `'expenses.v1'`.
  - Data moves from version 2 to version 3 exactly once by adding `cards: []`. Existing entries are never lost or rewritten.
  - The existing `expenses.v1-backup` rule is unchanged.
- **Money and dates**
  - Amounts are integer paise and are shown with `formatINR` (en-IN).
  - Dates are local `YYYY-MM-DD`; never `toISOString`.
- **Absent `paidWith` means Account.** Only `spend` entries keep `paidWith`. The value `'account'` is never stored: it is normalised to absent.
- **Card names** are trimmed, unique and compared case-insensitively. A matched name keeps the spelling already stored.
- **Free and Spent:**
  - Free = Earned − (Spent − cardSpent) − cardBillsPaid − Invested − Saved − Khairat set aside.
  - Spent still includes card spends. Card bills are never in Spent, Invested, Saved or Khairat.
- **Card due** is running. For each card it is the sum of that card's spends minus the sum of its bills, over all entries dated up to the end of the viewed month. A negative due is shown as "Credit ₹X" in green.
- **Safety and style**
  - Every user string goes through `escapeHtml`, or is set with `textContent`.
  - Object lookups keyed by a user-supplied name use `Object.hasOwn` or a `Map`, never `in` or a bare property read.
  - Tap targets are at least 44px and inputs at least 16px.
  - Light and dark mode are both supported.
  - Bump `CACHE` in `sw.js` to `'expenses-v6'` and add `./src/ui/cards.js` to `ASSETS`.
- **Commits** end with:
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`
  `Claude-Session: https://claude.ai/code/session_016W3HxJCc9T72cXayRYfeYe`
  Never push and never touch `main`.

## Review Focus

1. **Card spend edited after its bill was paid.** The due goes negative and is shown as "Credit ₹X". It never crashes and never shows NaN. *(Task 2 unit test.)*
2. **Card renamed with history.** Every past spend and bill follows the rename, and the due is unchanged. *(Task 1 unit test, Task 6 e2e.)*
3. **CSV from before this feature** (6 columns, no `paidWith`). It imports with every spend as Account. A 7-column file round-trips exactly. *(Task 3 unit test.)*
4. **A card name with HTML** in it, such as `<img src=x onerror=…>`. It renders as text everywhere: Settings, pills, the row tag, the Cards screen and the month card. *(Task 5 e2e.)*
5. **Editing a spend to a different kind.** `paidWith` is dropped. Switching to Card bill sets the category to the first card. *(Task 1 unit test, Task 4 e2e.)*

---

### Task 1: Store — `cardbill` kind, cards, `paidWith`, v3 migration

**Files:** Modify `src/store.js`. Test `tests/unit/store.test.js`.

**Interfaces:**
- **Produces:**
  - `KINDS = ['earning','spend','investment','saving','khairat','cardbill']`
  - `FALLBACK.cardbill` is not defined. A card bill has no fallback, and `deleteCategory` never applies to it.
  - `defaultState()` returns `version: 3, cards: []`.
  - `categoriesFor(state, kind) -> string[]`: returns `state.cards` for `cardbill`, otherwise `state.categories[kind]`. All validation of categories goes through it.
  - `addCard(state, name) -> state`: trims the name. It throws `'Enter a card name.'` if the name is empty, and `'A card with that name already exists.'` if it duplicates one case-insensitively.
  - `renameCard(state, oldName, newName) -> state`: uses the same checks, ignoring the card itself. It rewrites `paidWith` on spends and `category` on card bills.
  - `deleteCard(state, name) -> state`: throws `'Pay off this card first.'` unless that card's all-time due (its spends minus its bills, over all dates) is 0.
  - **Entries:**
    - `addEntry` and `updateEntry` accept `fields.paidWith`. On a spend, `''`, `'account'` or absent means no `paidWith` field.
    - Any other value must be in `state.cards`, unless the edit keeps the entry's existing `paidWith`.
    - Any kind other than spend never stores `paidWith`.
    - A `cardbill` gets `avoidable: false`.
  - `loadState`: data at version ≥ 2 without a `cards` array gets `cards: []`. It keeps only unique non-empty string card names, then stamps `version: 3`. `cleanEntry` accepts `cardbill` and strips `paidWith` from entries that are not spends, and strips it when empty or `'account'`. It does not add unknown card names to `cards`; removed cards stay removed.
- [ ] **Write failing unit tests:**
  - `v2 data loads as v3 with cards [] and entries unchanged`
  - `addCard rejects '' and a case-insensitive duplicate ('hdfc' vs 'HDFC')`
  - `renameCard HDFC→HDFC Regalia rewrites paidWith on 2 spends and category on 1 bill`
  - `deleteCard throws while due ≠ 0 and succeeds at due 0`: spend 600000 on HDFC, bill 600000, then delete succeeds
  - `paidWith 'account' is not stored`
  - `paidWith on an investment is dropped`
  - `updateEntry spend→investment drops paidWith`
  - `addEntry cardbill with category not in cards throws`
  - `loadState strips paidWith from a non-spend`
- [ ] Run `npm test` and expect FAIL. Implement. Run `npm test` and `npm run test:e2e` and expect PASS. The existing e2e must stay green, and the 5-kind form must still work. Commit.

### Task 2: Summary — card sums and dues

**Files:** Modify `src/summary.js`. Test `tests/unit/summary.test.js`.

**Interfaces:**
- **Consumes:** the entry shape from Task 1.
- **Produces:**
  - `summarize`, `monthSummary` and `daySummary` gain `cardSpent` and `cardBillsPaid`. `free` uses the formula in Global Constraints. All other fields are unchanged, and `cardbill` adds to nothing else.
  - `cardDues(entries, cards, uptoYm) -> { total, rows: [{ name, due, spentThisMonth, removed }] }`:
    - `rows` lists the cards in `cards` order first, then any card name found in entries but not in `cards`, with `removed: true`, sorted by name.
    - `spentThisMonth` is the sum of that card's spends in `uptoYm`.
    - Only entries with `date <= last day of uptoYm` count toward `due`.
    - Use a `Map` keyed by name.
- [ ] **Write failing unit tests.** Fixture for 2026-12:
  - earning 8000000 Salary
  - spend 1000000 Account
  - spend 600000 `paidWith: 'HDFC'`
  - cardbill 400000 HDFC
  
  Expected:
  - `monthSummary` gives spent 1600000, cardSpent 600000, cardBillsPaid 400000, khairatSetAside 80000, free 6520000.
  - `cardDues(…, ['HDFC'], '2026-12')` gives total 200000 and HDFC due 200000, spentThisMonth 600000.
  - Add a 2027-01 bill of 300000. `cardDues` up to '2027-01' gives HDFC due −100000. Up to '2026-12' it is still 200000.
  - A spend on 'Old' (not in cards) gives a row `{ name: 'Old', removed: true }` after HDFC.
  - The existing Khairat and funds expectations are unchanged.
- [ ] Run, expect FAIL. Implement. Run both suites and expect PASS. Commit.

### Task 3: CSV and import — `paidWith` column, `cardbill`

**Files:** Modify `src/csv.js` and `src/importer.js`. Tests `tests/unit/csv.test.js` and `tests/unit/importer.test.js`.

**Interfaces:**
- **Produces:**
  - `CSV_HEADER = 'date,kind,category,amount,avoidable,note,paidWith'`.
  - `toCSV` writes `paidWith`, empty for Account.
  - `parseCSV`:
    - accepts a header of the first 5, 6 or 7 columns of `CSV_HEADER`, and rows to match
    - gives each row `paidWith` (`''` when absent)
    - the kind error reads exactly `kind must be earning, spend, investment, saving, khairat or cardbill`
  - **`planImport`:**
    - card names in spends' `paidWith` and in bills' `category` are matched case-insensitively against `state.cards`, keeping the stored spelling
    - unknown names go in `plan.newCards` (a string array)
    - remove the dead `plan.totals` if nothing reads it
  - `applyImport` appends `plan.newCards` to `state.cards`.
- [ ] **Write failing tests:**
  - a 6-column legacy CSV imports with no `paidWith`
  - a 7-column round trip of `toCSV` → `parseCSV` keeps `paidWith: 'HDFC'` and a cardbill row
  - a `paidWith` of `' hdfc '` with state cards `['HDFC']` maps to `'HDFC'`, with `newCards` `[]`
  - an unknown `'Amex'` gives `newCards` `['Amex']`, and after `applyImport` cards are `['HDFC','Amex']`
  - the exact kind error text above
- [ ] Run, expect FAIL. Implement. Run both suites and expect PASS. Commit.

### Task 4: Entry form and rows

**Files:** Modify `src/ui/entry-form.js`, `src/ui/entry-row.js`, `src/ui/app.js` (the `add` route) and `styles.css`. Test: create `tests/e2e/cards.test.js`.

**Interfaces:**
- **Consumes:** `categoriesFor` and `state.cards` (Task 1).
- **Produces:**
  - The kind grid's sixth cell is `form-kind-cardbill`, labelled "Card bill".
  - **The `add` route:**
    - The `kind` whitelist adds `cardbill`.
    - It accepts `card=<name>`, which preselects that chip if it is in `state.cards`, and `amount=<paise integer>`, which prefills the amount if it is a positive integer.
  - **Paid with** (`form-paidwith`) appears under Category only when the kind is spend and `state.cards.length > 0`.
    - The pills are `paidwith-account`, then `paidwith-<index>` for each card.
    - The default is Account, and editing preselects the stored value.
    - If the stored card was removed, add it as an extra pill so the edit keeps it.
  - **Card bill:**
    - Its category chips are the card names, the avoidable switch is hidden, and there is no Paid with.
    - With no cards it shows `form-no-cards` "Add a card in Settings first" and Save is disabled.
    - Switching to Card bill selects the first card. Switching away from it selects the new kind's first category.
  - **Rows:**
    - A card spend shows a tag `row-card` with the card name.
    - A card bill's label reads `Card bill · <name>`.
    - The Card bill tint is `#5856d6` in light and `#7d7aff` in dark, using the existing per-kind tint pattern.
- [ ] **Write failing e2e tests in `cards.test.js`.** Seed state with cards `['HDFC','Amex']`.
  - The six kinds are visible. Card bill shows HDFC and Amex chips and no avoidable switch.
  - Paid with is hidden with no cards and shown with cards, defaulting to Account.
  - Save a ₹600 spend with HDFC. The day row shows the tag "HDFC".
  - Open `#/add?kind=cardbill&card=Amex&amount=50000`. Amex is selected and the amount reads 500.
  - Edit the HDFC spend to Investment and save. The stored entry has no `paidWith`.
  - With no cards, Card bill shows `form-no-cards` and Save is disabled.
  - The tap-target sweep covers the paid-with pills and the sixth kind cell.
- [ ] Run `npm run test:e2e` and expect FAIL. Implement. Run both suites and expect PASS. Screenshot the form with a spend and the Card bill form, light and dark, under `test-results/`, and look at each. Commit.

### Task 5: Month Cards card and the `#/cards` screen

**Files:** Modify `src/ui/month.js`, `src/ui/app.js` (route `cards`), `sw.js` (add `./src/ui/cards.js` to ASSETS; leave CACHE for Task 6) and `styles.css`. Create `src/ui/cards.js`. Extend `tests/e2e/cards.test.js`.

**Interfaces:**
- **Consumes:** `cardDues` and `monthSummary(...).cardSpent` (Task 2).
- **Produces:**
  - **Month view:**
    - A `cards-card` link to `#/cards?month=<ym>`.
    - It is shown when `state.cards.length > 0` or `cardDues(...).rows.length > 0`.
    - It reads "Card spends ₹X this month" (`cards-month-spent`) and "Due ₹Y" (`cards-total-due`), or "Credit ₹Y" in green when the total is negative.
  - **`#/cards` screen** (`cards-title` "Cards"):
    - The `month` query param is validated against `YYYY-MM`, defaulting to the current month.
    - There is one `card-row[data-card]` per row from `cardDues`, showing:
      - the name, plus " (removed)" when it is removed
      - `card-due`, "Due ₹X" or "Credit ₹X"
      - `card-month-spent`
      - `card-pay`: a link to `#/add?kind=cardbill&card=<encoded name>&amount=<due>`, where `&amount` is included only when the due is above 0. It is not shown for removed cards.
    - `cards-total` holds the total due.
    - `cards-empty` reads "No cards yet. Add one in Settings." with a link to `#/settings`. It shows only when there are no rows.
    - There is a back link to the month.
- [ ] **Write failing e2e tests.** Seed the Task 2 fixture with cards `['HDFC']`.
  - The month 2026-12 card shows ₹6,000 spent and Due ₹2,000. Free shows ₹65,200.
  - The Cards screen HDFC row shows Due ₹2,000. Pay bill opens the form with HDFC and 2000.
  - With a 2027-01 bill of ₹3,000, the 2027-01 card shows Credit ₹1,000 in green.
  - A removed card with entries is listed as "Old (removed)" with no Pay bill.
  - A card named `<img src=x onerror=window.__x=1>` renders as text in Settings, the pills, the row tag, the Cards screen and the month card, and `window.__x` stays undefined.
  - The empty state appears.
  - `#/cards?month=constructor` falls back to the current month.
- [ ] Run, expect FAIL. Implement. Run both suites and expect PASS. Screenshot the month view with the card and the Cards screen, light and dark, and look at each. Commit.

### Task 6: Settings — Credit cards, upgrade e2e, cache bump

**Files:** Modify `src/ui/settings.js`, `styles.css` and `sw.js` (`CACHE` → `'expenses-v6'`). Extend `tests/e2e/cards.test.js`.

**Interfaces:**
- **Consumes:** `addCard`, `renameCard`, `deleteCard` and `cardDues` (Tasks 1 and 2). `plan.newCards` (Task 3).
- **Produces:**
  - **Settings section** `cards-settings`, "Credit cards", styled like the category lists:
    - one `card-item` per card, with Rename (via `prompt`) and Remove
    - Remove is disabled while the card's all-time due is not 0, and the row reads `₹X still due`
    - an `card-add` text field plus an "Add card" button
    - errors from the store show inline with `role=alert`
  - The import preview lists `New cards: …` when `plan.newCards` is not empty, and shows a "Card bills ₹X" total.
  - **Upgrade e2e:** seed realistic version 2 data (the Khairat-era state with 3 entries, including a saving) and open the app. Check that:
    - the totals are unchanged
    - Settings shows "Credit cards" with no cards
    - storage `version` is 3 after a save, with every entry intact
- [ ] **Write failing e2e tests:**
  - add HDFC, then a duplicate "hdfc", which shows the error
  - rename HDFC→Regalia; the existing card spend's tag reads "Regalia"
  - Remove is disabled while ₹2,000 is due; after paying ₹2,000 it is enabled and removes the card
  - the upgrade test
  - the tap-target sweep covers the new rows
- [ ] Run, expect FAIL. Implement. Run both suites and expect PASS. Screenshot the Settings cards section, light and dark, and look at each. Commit.
