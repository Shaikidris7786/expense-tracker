# Khairat fund, money-back earnings and savings funds — Design

Date: 2026-12-17
Status: approved by user 2026-12-17. The user confirmed the Khairat rules, and invoked the build after my stated proposals for refunds, loans and savings funds.

## Intent

The user is a Muslim professional in India who wants:
- **Khairat (charity):** 1% of their income set aside automatically into a separate fund. They spend it on welfare and helping the poor, and they track it month by month.
- **Savings funds:** their own funds with a monthly target, so they can see how much they saved against it each month.
- **Money back:** refunds and loans repaid logged as money in, without adding to Khairat.

## Rules

### Kinds
There are five entry kinds: `earning`, `spend`, `investment`, `saving` and `khairat`.

### Khairat set aside
- Every earning sets aside `round(amount × 1%)` into the Khairat fund. Amounts are in integer paise, rounded to the nearest paisa with half going up (`Math.round(amount / 100)`).
- The exception is earnings whose category is in `state.khairatExempt`. That list defaults to `['Refund', 'Loan repaid']`.
- The amount set aside is always **computed from the entries**, never stored. Editing or deleting an earning changes it.
- The set-aside amount belongs to the earning's month.

### Khairat given
- A `khairat` entry is money given. It lowers the Khairat fund.
- It is **not** counted in Spent and does **not** change Free, because Free already excluded that money when it was set aside.

### Khairat fund balance
- The balance at the end of a month is Σ set aside − Σ given, over all entries up to and including that month.
- It may go negative. If it does, it is shown in red with a minus sign.

### Savings funds
- A savings fund is a category of kind `saving` with an optional monthly target, kept in `state.fundTargets[name]` in paise (0 means no target).
- A `saving` entry is money put into that fund. It leaves Free, the same way investments do.
- **No carry-over (user choice A).** Each month shows saved/target for that month only. A shortfall never adds to the next month's target.
- Each fund also shows its all-time total saved.
- The default saving category is `General savings`, which is also the fallback.

### Free and Spent
- **Free** = Earned − Spent − Invested − Saved − Khairat set aside.
- **Spent** counts `spend` entries only.

### Categories
- **Default categories:**
  - Earning: Salary, Freelance, Refund, Loan repaid, Other
  - Spend: the existing list plus `Loan given`, inserted before Miscellaneous
  - Saving: General savings
  - Khairat: Welfare, Needy, Mosque, Other
- **Fallbacks:**
  - Spend: Miscellaneous
  - Earning, investment and khairat: Other
  - Saving: General savings

### Migration
- Stored data with `version` 1 (or missing) is upgraded once to `version: 2`.
- The upgrade adds, only where missing:
  - `Refund` and `Loan repaid` to the earning categories, before Other
  - `Loan given` to the spend categories
  - the new `saving` and `khairat` lists
  - `khairatExempt: ['Refund', 'Loan repaid']`
  - `fundTargets: {}`
- Version 2 data is never re-seeded, so a category the user deletes stays deleted.
- The storage key stays `expenses.v1`. **It must never change**, because existing data lives under it.

### Renames and deletes
- Renaming a category also renames it in `khairatExempt` and `fundTargets`.
- Deleting a category removes it from both and moves its entries to the fallback, as today.

### CSV
- `kind` also accepts `saving` and `khairat`.
- Fund targets and the exempt list are not in the CSV. They are settings, like category lists today.

## Screens (current visual style; the enterprise redesign is the next project)

### Add / edit form
- The kind choice becomes a radio grid of five options: Spend, Earning, Investment, Saving and Khairat.
- Each kind has its own tint, and every option is at least 44px tall.
- Avoidable shows for Spend only.
- When an earning category sets aside Khairat, the form shows a hint: "1% (₹X) goes to Khairat".

### Month view
- **Tiles:** Earned, Spent, Invested, Free, as today (centred). Free uses the new formula. A small line under the tiles reads "Saved ₹A · Khairat set aside ₹B".
- **Khairat card:** shows this month's set-aside amount, this month's given amount, and the fund balance after this month. Tapping it opens `#/khairat`.
- **Savings funds card:** one row per fund with this month's saved / target, a progress bar, and a ✓ when the target is met. Funds with no target show saved only. The card is hidden if no saving entries exist and no targets are set.

### Khairat screen (`#/khairat`)
- Shows the fund balance now, then a month-by-month history, newest first, from the first month that has Khairat activity: set aside, given, and the balance after.
- Has a "Give Khairat" button that opens `#/add?kind=khairat`.

### Settings
- **Savings funds section:** each fund with its monthly target, editable as a ₹ amount, plus add, rename and delete.
- **Khairat section:** lists the earning categories and lets the user switch the 1% on or off per category, using switches that are on for Khairat. Defaults: off for Refund and Loan repaid, on for everything else.
- The Khairat categories appear in the existing Categories card as a fourth list.

### Entry rows
- Saving rows show "Saved" and khairat rows show "Khairat", styled like the existing "Invested" label.

## Non-goals
- The enterprise redesign (next project).
- A changeable Khairat rate (fixed at 1%).
- Withdrawals from savings funds.
- Loan tracking per friend.

## Constraints
- Everything in the original spec still applies: relative URLs, `escapeHtml`, ≥ 44px tap targets, ≥ 16px inputs, light and dark mode, offline use, and bumping `CACHE` in `sw.js`.
- Existing data must survive. An e2e test loads version 1 data and checks it after the upgrade.
