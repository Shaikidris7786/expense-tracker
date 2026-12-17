# Khairat Fund and Savings Funds Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Add two new entry kinds to the existing Expenses app.
- **`khairat`:** spending from a Khairat fund that is fed automatically by 1% of each earning.
- **`saving`:** money put into named savings funds, each with an optional monthly target and no carry-over.

It also adds the Refund, Loan repaid and Loan given categories, and a safe upgrade of existing data from version 1 to version 2.

**Architecture:** This extends the existing plain-JS modules.
- `src/store.js`: kinds, migration, targets and the exempt list.
- `src/summary.js`: the new maths.
- `src/csv.js` and `src/importer.js`: the new kinds.
- `src/ui/*`: new cards, a new `#/khairat` screen, and new Settings sections.

There are no new dependencies and still no build step.

**Tech Stack:** Vanilla ES modules, `node:test`, Playwright e2e (pre-installed; `createRequire(import.meta.url)('playwright')`).

**Spec:** `docs/superpowers/specs/2026-12-17-khairat-and-funds-design.md`

## Global Constraints

- The storage key stays `'expenses.v1'`. Data moves from version 1 to version 2 exactly once, and existing entries are never lost.
- Kinds are exactly `['earning', 'spend', 'investment', 'saving', 'khairat']`.
- `FALLBACK = { spend: 'Miscellaneous', earning: 'Other', investment: 'Other', saving: 'General savings', khairat: 'Other' }`.
- Default categories:
  - earning: `['Salary', 'Freelance', 'Refund', 'Loan repaid', 'Other']`
  - spend: `['Food', 'Travel', 'Going out', 'Shopping', 'Bills', 'Loan given', 'Miscellaneous']`
  - investment: unchanged
  - saving: `['General savings']`
  - khairat: `['Welfare', 'Needy', 'Mosque', 'Other']`
- `state.khairatExempt` defaults to `['Refund', 'Loan repaid']`. `state.fundTargets` defaults to `{}` and holds integer paise per saving category name.
- Khairat set aside per earning is `Math.round(amount / 100)` paise, or 0 if the category is exempt. It is always computed, never stored.
- Free = earned − spent − invested − saved − khairatSetAside. Spent counts `spend` only. Khairat given never touches Spent or Free.
- Khairat balance after month M is Σ set aside − Σ given over all entries dated on or before the last day of M. It may be negative, and is shown in red with `−`.
- Savings targets have no carry-over: each month is saved-in-that-month against the target.
- All earlier constraints still hold:
  - relative URLs only
  - `escapeHtml` on every user string
  - tap targets ≥ 44px and inputs ≥ 16px
  - light and dark mode
  - `formatINR` for money
  - every new `src/` file listed in `sw.js` ASSETS
  - `CACHE` in `sw.js` bumped once on this branch (`expenses-v4` → `expenses-v5`, done in Task 6)
- Existing tests keep passing. Update a test only where this plan deliberately changes the behaviour it pins, and say so in the report.

## Review Focus

1. **Upgrading real version 1 data** (only the 3 old kinds and old category lists): entries are unchanged, the new categories appear, and version becomes 2. A second load doesn't re-add a category the user deleted. Pinned in Task 1.
2. **Rounding:** 1% of ₹1,250.50 (125050 paise) is 1251 paise. 1% of ₹0.49 (49 paise) is 0. Pinned in Task 2.
3. **Exempt category renamed** (Refund → Refunds): it stays exempt. Pinned in Task 1 and Task 2.
4. **Khairat given above the balance** gives a negative balance, shown in red with `−`. Pinned in Task 2 (maths) and Task 5 (UI).
5. **A CSV containing khairat and saving rows** round-trips through export and import. Pinned in Task 3.

---

### Task 1: Store — kinds, migration, targets, exempt list

**Files:** Modify `src/store.js`, `tests/unit/store.test.js`

**Interfaces:**
- **Produces:**
  - Updated `KINDS` and `FALLBACK`.
  - `defaultState()` returns `{ version: 2, entries: [], categories, khairatExempt: ['Refund', 'Loan repaid'], fundTargets: {} }`.
  - `loadState(storage)` upgrades version 1 data, or data with no version, as the spec describes, and returns `version: 2`.
  - `setFundTarget(state, name, paise): State`. It throws if `name` isn't a saving category, or `paise` isn't an integer ≥ 0.
  - `setKhairatExempt(state, name, exempt: boolean): State`. It throws if `name` isn't an earning category.
  - `renameCategory` and `deleteCategory` also update `khairatExempt` and `fundTargets`.
  - The `validate` error message lists all five kinds.
  - `loadState` also cleans `khairatExempt` (strings only) and `fundTargets` (non-negative integers only), never throws on bad shapes, and never writes `STORAGE_KEY`.
- [ ] Write failing unit tests for:
  - `defaultState` shape.
  - Upgrading a version 1 fixture with the old default lists and three entries:
    - entries are identical
    - earning categories become `['Salary', 'Freelance', 'Refund', 'Loan repaid', 'Other']`
    - spend categories include `Loan given` before `Miscellaneous`
    - `saving` and `khairat` lists are added
    - `khairatExempt` and `fundTargets` are present
    - `version` is 2
  - Upgrading a version 1 fixture whose user had custom earning categories `['Salary', 'Bonus', 'Other']`: Refund and Loan repaid are inserted before Other, and Bonus is kept.
  - A version 2 state with `Refund` deleted loads without Refund coming back.
  - `setFundTarget` happy path and throws.
  - `setKhairatExempt` adds and removes the name, without duplicates.
  - Renaming `Refund` → `Refunds` keeps it exempt.
  - Renaming a saving fund keeps its target, and deleting it drops the target.
  - `addEntry` accepts the `saving` and `khairat` kinds and forces `avoidable` to false for both.
- [ ] Run `npm test` and expect FAIL. Implement. Run `npm test` and expect PASS. Commit.

### Task 2: Summary maths

**Files:** Modify `src/summary.js`, `tests/unit/summary.test.js`

**Interfaces:**
- **Consumes:** state shape (Task 1).
- **Produces:**
  - `khairatShare(entry, khairatExempt: string[]): number`. Returns paise. It is 0 for non-earnings and for exempt categories, and `Math.round(amount / 100)` otherwise.
  - `summarize(entries, khairatExempt = [])` returns the existing fields plus `saved`, `khairatSetAside` and `khairatGiven`. `free` uses the new formula. `byCategory` stays spends-only.
  - `monthSummary(entries, ym, khairatExempt = [])` and `daySummary(entries, iso, khairatExempt = [])` pass the list through. Their callers in `src/ui/*` are updated in Task 4. Keep the old two-argument calls working, with the default empty exempt list.
  - `khairatHistory(entries, khairatExempt, uptoYm): { balance: number, months: { ym, setAside, given, balanceAfter }[] }`. Months run newest first, from the first month with any Khairat activity (set aside > 0 or given > 0) through `uptoYm`, and include months in between that have zero activity. `balance` is the balance after `uptoYm`. If there's no activity, it returns `{ balance: 0, months: [] }`.
  - `fundProgress(state, ym): { name, target, savedThisMonth, savedTotal, met: boolean }[]`. There's one row per saving category that has a target > 0 or any saving entry, in category-list order. `met` is `target > 0 && savedThisMonth >= target`. `savedTotal` covers all entries up to the end of `ym`.
- [ ] Write failing tests:
  - Rounding: 125050 → 1251, 49 → 0, 50 → 1, 8500000 → 85000.
  - Exempt Refund gives a share of 0.
  - The Free formula, using a fixture with all five kinds.
  - Khairat given is excluded from Spent and from Free.
  - `khairatHistory`:
    - an October earning, nothing in November, and a December Khairat entry larger than the fund gives three months with a negative `balanceAfter` in December
    - a gap month is included at zero
  - `fundProgress`:
    - target met
    - target missed, where the next month's target is not increased (no carry-over)
    - a fund with no target but with entries is listed with `met: false`
- [ ] Run `npm test` and expect FAIL. Implement. Run `npm test` and expect PASS. Commit.

### Task 3: CSV and import for new kinds

**Files:** Modify `src/csv.js`, `src/importer.js`, and their unit tests.

**Interfaces:**
- **Consumes:** `KINDS` from store.
- **Produces:**
  - `parseCSV` accepts `saving` and `khairat` (case-insensitive). The kind error reason becomes `"kind must be earning, spend, investment, saving or khairat"`.
  - `planImport` creates unknown saving and khairat categories as new categories, like the other kinds.
  - `toCSV` exports all kinds.
- [ ] Write failing tests:
  - a round trip of khairat and saving rows
  - a new saving category from a CSV ends up in `newCategories` and is added by `applyImport`
  - a bad kind gives the new reason text
- [ ] Run `npm test` and expect FAIL. Implement. Run `npm test` and expect PASS. Commit.

### Task 4: Entry form and rows for five kinds

**Files:** Modify `src/ui/entry-form.js`, `src/ui/entry-row.js`, every `src/ui/*` caller of `monthSummary`/`daySummary` (pass `state.khairatExempt`), `styles.css`, and add `tests/e2e/khairat-funds.test.js`.

**Interfaces:**
- **Consumes:** Tasks 1–2.
- **Produces:**
  - **Kind selector:** a radio grid (3 columns, 2 rows) with Spend, Earning, Investment, Saving and Khairat.
    - Keep the existing testids `form-kind-spend`, `form-kind-earning` and `form-kind-investment`, and add `form-kind-saving` and `form-kind-khairat`.
    - Kind tints in light/dark:
      - Earning: `#1a7f37` / `#34c759`
      - Investment: `#8e44ad` / `#bf5af2`
      - Saving: `#0a7d8c` / `#64d2ff`
      - Khairat: `#b25000` / `#ff9f0a`
    - The selected cell gets a tinted ring and bold text. Every cell is at least 44px tall.
  - **Khairat hint:** for an earning whose category isn't exempt and whose amount is valid, the form shows `form-khairat-hint` with the text `"1% (₹X) goes to Khairat"`, using `formatINR`. It updates live as the amount or category changes, and is hidden otherwise.
  - `#/add?kind=khairat` and `#/add?kind=saving` preselect that kind.
  - **Entry rows:** saving rows show the small label "Saved" and khairat rows "Khairat", like the existing "Invested" label.
- [ ] Write failing e2e tests:
  - all five kind options are visible and selectable by clicking the visible label
  - the hint shows ₹850 for an ₹85,000 Salary, and is hidden for Refund
  - `?kind=khairat` preselects Khairat
  - a saved khairat entry shows the "Khairat" label in the month list
  - the tap-target sweep (≥ 44px) covers the kind grid
- [ ] Update existing e2e tests that assumed the 3-segment control, and list them in the report.
- [ ] Run `npm run test:e2e` and expect FAIL. Implement. Run both suites and expect PASS. Commit.

### Task 5: Month view cards and the Khairat screen

**Files:** Modify `src/ui/month.js`, `src/ui/app.js` (route `khairat`), `styles.css`. Create `src/ui/khairat.js`. Extend `tests/e2e/khairat-funds.test.js`.

**Interfaces:**
- **Consumes:** `monthSummary`, `khairatHistory`, `fundProgress` (Task 2).
- **Produces:**
  - **Line under the tiles:** `month-subline` reading "Saved ₹A · Khairat set aside ₹B".
  - **Khairat card** (`khairat-card`, a link to `#/khairat`). Rows:
    - `khairat-month-setaside`: set aside this month
    - `khairat-month-given`: given this month
    - `khairat-balance`: fund balance, shown in red with `−` if negative
    
    It's shown whenever the fund has any history up to this month, and otherwise shows "1% of your earnings will build up here."
  - **Savings funds card** (`funds-card`): one `fund-row[data-fund]` per fund from `fundProgress`. Each shows "₹saved of ₹target" (or "₹saved" with no target), a progress bar (min-width 4px when saved > 0), and a ✓ (`fund-met`) when the target is met. The card is hidden when `fundProgress` is empty.
  - **`#/khairat` screen:**
    - `khairat-title` reads "Khairat fund".
    - `khairat-total` shows the balance up to the current month.
    - One `khairat-month[data-ym]` row per month from `khairatHistory`, each showing set aside, given and balance after.
    - A "Give Khairat" button (`khairat-give`) opens `#/add?kind=khairat`.
    - A back link returns to the last month viewed.
    - If there's no history, it shows the empty state `khairat-empty`.
- [ ] Write failing e2e tests:
  - with seed data of an ₹85,000 Oct salary and a ₹500 Dec Khairat, December shows set aside ₹0, given ₹500 and balance ₹350, and `#/khairat` lists Dec, Nov and Oct with Nov at zero
  - the Free tile reflects the new formula
  - a negative balance is shown in red with `−`
  - the funds card shows ✓ when the target is met and none when it's missed, and the next month doesn't show a carried shortfall
  - user text in fund names is escaped
- [ ] Run `npm run test:e2e` and expect FAIL. Implement. Run both suites and expect PASS. Commit.

### Task 6: Settings — savings funds and Khairat switches, upgrade e2e, cache bump

**Files:** Modify `src/ui/settings.js`, `styles.css`, `sw.js` (`CACHE` → `expenses-v5`, add `./src/ui/khairat.js` to ASSETS if Task 5 didn't). Extend `tests/e2e/khairat-funds.test.js`.

**Interfaces:**
- **Consumes:** `setFundTarget`, `setKhairatExempt`, and the category ops (Task 1).
- **Produces:**
  - **Savings funds section** (`funds-settings`):
    - one row per saving category: its name, a ₹ target input (`fund-target-<index>`, `inputmode=decimal`, parsed with `parseAmount`, with empty meaning 0), and Rename/Delete buttons (Delete is hidden for General savings)
    - an add-fund field (`fund-add`) plus a button
    - target changes save when the input changes or loses focus, and show a toast "Saved"
    - invalid input shows an inline error, `role=alert`
  - **Khairat section** (`khairat-settings`): one switch per earning category (`khairat-switch-<index>`, the existing iOS switch style, labelled with the category name). On means 1% goes to Khairat. The defaults show Refund and Loan repaid off.
  - The Categories card gains the Saving and Khairat lists, reusing the existing per-kind list UI. Renaming in either place shows up in the other.
  - **Upgrade e2e:** seed a realistic version 1 state (the old category lists plus 3 entries) under `expenses.v1`, open the app, and check:
    - the entries are still shown with the same totals
    - Settings shows Refund off and Salary on
    - storage `version` is 2 after a save
- [ ] Write failing e2e tests:
  - setting the General savings target to 5000 and saving ₹3,000 shows "₹3,000 of ₹5,000" without ✓
  - switching Salary off removes its 1% from the Khairat card
  - the upgrade test
  - the tap-target sweep covers the new Settings rows
- [ ] Run `npm run test:e2e` and expect FAIL. Implement. Run both suites and expect PASS. Take screenshots (month with both cards, Khairat screen, form with Khairat selected, Settings funds section) in light and dark under `test-results/` and look at each one. Commit.
