# Recurring Entries Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Monthly recurring entries that the app prompts for. They are added only when the user taps Add, and Add allows editing.

**Architecture:**
- New pure module `src/recurring.js` holds the due logic and item operations.
- `src/store.js` handles the v3→v4 migration, keeping items consistent on category and card rename or delete, and validation.
- In the UI:
  - the form gets a Repeat switch and `?recurring=` prefill
  - the month view gets a Due card
  - Settings gets a Recurring section

**Tech Stack:** vanilla ES modules, `node:test` (`npm test`), and Playwright e2e (`npm run test:e2e`) with iPhone 13 emulation and Asia/Kolkata. Seed state through localStorage `'expenses.v1'`; see `tests/e2e/cards.test.js` for the pattern.

**Spec:** `docs/superpowers/specs/2026-12-18-recurring-entries-design.md`

## Global Constraints

**Storage**
- The storage key stays `'expenses.v1'`.
- v3 → v4 adds `recurring: []`.
- The write-once raw copy goes to `'expenses.v3-backup'` (export `V3_BACKUP_KEY`).
- loadState never writes STORAGE_KEY.
- No entry is lost or changed.

**Data handling**
- Amounts are integer paise.
- Dates are local `YYYY-MM-DD`, never `toISOString`.
- Every user string goes through `escapeHtml`.
- Lookups keyed by a user name use `Object.hasOwn`, an array or a Map.

**UI**
- Tap targets are at least 44px and inputs at least 16px.
- Light and dark mode.
- The add form never logs anything by itself. Only Save on the form creates an entry.

**Release and process**
- Bump `CACHE` in `sw.js` to `'expenses-v9'`, and add `./src/recurring.js` to ASSETS.
- Screenshots are viewport-size only, never fullPage.
- Commit trailers:
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`
  `Claude-Session: https://claude.ai/code/session_016W3HxJCc9T72cXayRYfeYe`
- Never push. Never touch main.

## Review Focus

1. **Day 31 in a 30-day month, and day 29–31 in February.** The item is due on the last day of the month. *(Task 1 unit test.)*
2. **The user cancels the Add form.** The item is still due. *(Task 2 e2e.)*
3. **A card named in a recurring spend is removed, or its category is deleted.** The item becomes Account or the fallback category, and it never breaks the form. *(Task 1 unit test.)*
4. **A category name with HTML in it** renders as text in the Due card and in Settings. *(Task 3 e2e.)*
5. **Upgrade from real v3 data:** entries are intact, `recurring: []`, and the v3 backup is written. *(Task 1 unit test, Task 3 e2e.)*

---

### Task 1: Data — `src/recurring.js` and store v4

**Files:**
- Create `src/recurring.js`.
- Modify `src/store.js`.
- Tests: `tests/unit/recurring.test.js`, `tests/unit/store.test.js`.

**Interfaces — Produces:**
- `src/recurring.js`:
  - `dueDate(item, ym) -> 'YYYY-MM-DD'`, where the day is clamped to the month's length
  - `dueRecurring(state, todayIso) -> item[]`, using the spec's Due rule, ordered by `day` and then by insertion
  - `RECURRING_KINDS = ['earning','spend','investment','saving','khairat']`
- `src/store.js`:
  - `defaultState()` returns `version: 4, recurring: []`
  - `addRecurring(state, fields) -> state`:
    - validates as an entry would: kind in `RECURRING_KINDS`, category in the kind's list, `amount > 0`, `paidWith` rules, and `day` an integer from 1 to 31
    - assigns `id` and `startYm`
    - sets `handledYm` to `fields.handledYm || ''`
  - `updateRecurring(state, id, { amount?, day? })`
  - `deleteRecurring(state, id)`
  - `markRecurringHandled(state, id, ym)`
  - `renameCategory` and `deleteCategory` rewrite or move recurring items the same way they treat entries
  - `renameCard` rewrites `paidWith`
  - `deleteCard` drops `paidWith` on recurring items, so they become Account
  - `loadState`:
    - `version < 4` gives `recurring: []`, plus the write-once `V3_BACKUP_KEY` copy when the version is 3
    - invalid recurring items are dropped
    - stamps `version: 4`
- **Steps:**
  - [ ] Write failing tests.
    - `dueDate`: day 31 in 2026-11 → `'2026-11-30'`; day 30 in 2027-02 → `'2027-02-28'`; day 29 in 2028-02 → `'2028-02-29'`.
    - `dueRecurring`: an item with day 5 and handledYm `''`, startYm `'2026-12'`:
      - not due on 2026-12-04, due on 2026-12-05
      - not due once handledYm is `'2026-12'`
      - due again on 2027-01-05
      - an item whose startYm is `'2027-01'` is not due in 2026-12
    - Upgrade: v3 data loads as v4 with `recurring []` and entries deep-equal; `expenses.v3-backup` equals the raw v3 string; a second load does not overwrite it; STORAGE_KEY is unchanged.
    - Category and card changes: rename category Food→Meals updates the item; delete category moves the item to Miscellaneous; renameCard updates `paidWith`; deleteCard (due 0) leaves the item with no `paidWith`.
    - Validation: `addRecurring` with kind cardbill throws, and with day 0 or 32 throws.
  - [ ] Run `npm test` and expect FAIL. Implement. Run both suites and expect PASS. Commit.

### Task 2: Form — Repeat switch and `?recurring=` prefill

**Files:**
- Modify `src/ui/entry-form.js`, `src/ui/app.js` (the `add` route accepts `recurring=<id>`, checked by exact id match against `state.recurring`), and `styles.css`.
- Test: create `tests/e2e/recurring.test.js`.

**Interfaces:**
- **Consumes** from Task 1: `addRecurring`, `markRecurringHandled` and `dueDate`.
- **Produces:**
  - The switch `form-repeat`, labelled "Repeat every month". It is shown only when adding (not editing) and when the kind is not cardbill.
  - Saving with the switch on calls `addEntry` and then `addRecurring`, with `handledYm` set to the entry's month and `day` set to the entry's day of month. Both go in one `commit`.
  - `#/add?recurring=<id>`:
    - prefills kind, category, amount, paidWith, avoidable and note
    - sets the date to `dueDate(item, monthOf(today))`
    - on Save, adds the entry and marks the item handled for the month of today, in one commit
    - on Cancel, changes nothing
    - an unknown id gives a plain add form
- **Steps:**
  - [ ] Write failing e2e tests:
    - Add ₹85,000 Salary on 2026-12-01 with Repeat on. Storage then has one recurring item with day 1, startYm and handledYm `'2026-12'`, and one entry.
    - The Repeat switch is hidden when the kind is Card bill and when editing.
    - Seed an item (Rent ₹20,000, day 5, handledYm `''`) and open `#/add?recurring=<id>`. The form shows 20000, Rent, and date 2026-12-05 (pin today with `page.clock`, or by seeding the current month). Change the amount to 21000 and save. The entry is ₹21,000 and the item is handled.
    - Open the prefill and press Cancel. The item is still unhandled.
  - [ ] Run, expect FAIL. Implement. Run both suites and expect PASS. Commit.

### Task 3: Month Due card, Settings → Recurring, upgrade e2e, cache

**Files:**
- Modify `src/ui/month.js`, `src/ui/settings.js`, `styles.css` and `sw.js` (`CACHE` → `'expenses-v9'`, add `./src/recurring.js` to ASSETS).
- Extend `tests/e2e/recurring.test.js`.

**Interfaces:**
- **Consumes:** `dueRecurring` and the store functions from Task 1.
- **Produces:**
  - **Month view.** Only when viewing the current month and `dueRecurring` is non-empty, a `due-card` titled "Due" appears above the Khairat card.
    - It has one `due-row[data-id]` per item: "Salary · ₹85,000", the date, `due-add` (a link to `#/add?recurring=<id>`) and a `due-skip` button.
    - Skip calls `markRecurringHandled` and shows the toast "Skipped for this month".
  - **Settings section `recurring-settings` ("Recurring").**
    - One `recurring-item` per item, reading "<category> · ₹X · day N", with:
      - an amount input `recurring-amount-<i>` (inputmode decimal, `parseAmount`, saved on change, inline `role=alert` on invalid input)
      - a day select `recurring-day-<i>` (1–31)
      - Delete (with a confirm)
    - The empty text is "Turn on Repeat every month when adding an entry."
  - **Upgrade e2e.** Seed real v3 data (cards plus entries) and open the app. Totals are unchanged, Settings shows Recurring empty, storage is version 4 after a save, and `expenses.v3-backup` exists.
- **Steps:**
  - [ ] Write failing e2e tests:
    - The Due card shows a due item. Skip hides it and shows the toast.
    - Add → Save removes it from Due.
    - The card is not shown on a past month, or when nothing is due.
    - A hostile category name renders as text and `window.__x` stays undefined.
    - Settings changes the amount to 90000 and the day to 3, and storage reflects both. Delete removes the item.
    - The upgrade test.
    - The tap-target sweep covers the Due rows and the Settings rows.
  - [ ] Run, expect FAIL. Implement. Run both suites and expect PASS. Take screenshots of the month view with the Due card and of the Settings Recurring section, light and dark, under `test-results/`, and look at each. Commit.
