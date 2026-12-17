# Payment mode, credit cards and Card due: design

Date: 2026-12-17
Status: awaiting user approval. The user chose path A (a card spend counts as spent on the purchase day) and chose to have several named cards managed in Settings.
Builds on: `2026-12-17-khairat-and-funds-design.md`, on a branch cut from `feature/khairat-and-funds` once that branch is finished.

## Intent

The user pays some spends by credit card. A card spend is real spending on the day they buy. It is **not** money gone from their bank until they pay the card bill. They want to see:
- their true spending (Spent),
- their real main balance (Free), unaffected by unpaid card spends,
- how much they owe on each card.

## Goals, non-goals, anti-goals

**Goals**
- Each spend records **Paid with**: Account or one of the user's named cards.
- There is a **Card bill** entry, used when the user pays a card. It lowers that card's due and lowers Free. It is not counted in Spent.
- A **Cards** tile on the month view, and a **Cards** screen with the due for each card.
- A **Credit cards** section in Settings to add, rename and remove cards.

**Non-goals**
- Statement cycles, due dates, interest, credit limits, minimum due, and UPI-versus-debit-versus-cash detail. "Account" covers all non-card payment.
- Paid with on investments, savings, Khairat or earnings.

**Anti-goals**
- Any change to the existing figures for current data. Every existing entry reads as Account.
- Counting a card purchase twice (once at purchase and again at the bill).
- Changing the storage key `expenses.v1` or losing data on upgrade.

## Approaches considered

1. **(Chosen) A `paidWith` field on spends plus a new `cardbill` kind, with the card list in state.** This is the smallest change. Old entries need no rewrite (a missing `paidWith` means Account). The bill being its own kind is what prevents double counting.
2. **A separate account for each card, with transfers between them.** This is accurate double-entry, but it means a second system and a much larger UI. Too heavy for a personal tracker.
3. **Cards as spend categories.** This loses the real spend category, so it was rejected.

## Rules

### Data
- `state.cards`: an ordered array of card names, by default `[]`. The names are unique and trimmed, compared case-insensitively.
- A spend entry may carry `paidWith: <card name>`. If it is absent or `'account'`, the spend was paid from the account. Only `spend` entries carry it. The store strips it from other kinds.
- A new kind, `cardbill`. Its `category` is the card name being paid. It has no `avoidable` and no `paidWith`. It is always paid from the account.
- Store version 2 → 3 migration: add `cards: []`. Nothing else changes. The rule that the raw old JSON is copied to `expenses.v1-backup` if that key is absent also applies here. The storage key stays `expenses.v1`.

### Sums (per month, by entry date)
- `cardSpent`: the sum of spends whose `paidWith` is a card.
- `cardBillsPaid`: the sum of `cardbill` entries.
- **Spent** is unchanged. It is every spend, card or account.
- **Free** = Earned − (Spent − cardSpent) − cardBillsPaid − Invested − Saved − Khairat set aside.
- A card bill does not count toward Spent, Invested, Saved or Khairat.

### Card due (running, not monthly)
- For each card, the due up to and including a month = the sum of that card's spends − the sum of that card's bills, over all entries up to the end of that month. The home tile and the Cards screen use the month being viewed.
- The total due is the sum over all cards.
- A negative due (the user overpaid) is shown as "Credit ₹X" in green. It is not an error.
- Entries that name a card no longer in `state.cards` still count. They are grouped under their own name, marked "(removed)".

### Rename and remove (Settings)
- Renaming a card rewrites `paidWith` on its spends and `category` on its bills.
- A card can be removed only when its all-time due is ₹0. Otherwise the remove button is disabled and the row says why ("₹X still due").
- Adding a duplicate name (case-insensitive) is refused with a message.

## What the user sees

### Month view
- The tiles stay as they are: Earned, Spent, Invested, Free.
- **Cards card** (shown only when at least one card exists or the month has card entries): "Card spends this month ₹X · Due ₹Y". The whole card is one button that opens `#/cards`.

### Cards screen (`#/cards`)
- The title is "Cards".
- Each card has a row with: the name, Due (or Credit), card spends this month, and a **Pay bill** button. Pay bill opens the add form with kind `cardbill`, the card preselected, and the amount prefilled with the due when it is positive.
- A total row: Total due.
- If there are no cards: "No cards yet. Add one in Settings." with a link to Settings.

### Entry form
- The kind grid gains a sixth option, **Card bill**, in the empty sixth slot. Its chips are the card names, and it has no avoidable switch.
- For a **Spend**, if `state.cards` is not empty, there is a **Paid with** pill row under Category: Account (default) followed by each card name. Editing an existing spend preselects its value.
- If a Card bill is chosen and there are no cards, the form shows "Add a card in Settings first" and Save is disabled.

### Rows (day view)
- A card spend shows a small tag with the card name, for example "HDFC".
- A card bill row is labelled "Card bill · HDFC".

### Settings → Credit cards
- This is a list of cards with rename and remove, plus an "Add card" field. It is styled like the existing category lists.

### CSV and import
- Export adds a final column, `paidWith`, which is empty for Account.
- Import accepts files with or without this column. A missing or empty value means Account. A `paidWith` value that names a card not in the list adds that card.
- `cardbill` becomes a valid kind, and the kind error message lists all six kinds.
- The import preview totals include card bills, with no NaN.

## Constraints (unchanged from the app)

- Amounts are integer paise and the currency is formatted en-IN.
- Dates are local `YYYY-MM-DD`.
- Every user string is passed through `escapeHtml`.
- Tap targets are at least 44px and inputs at least 16px.
- Light and dark mode are both supported.
- `CACHE` is bumped, and new files are added to `ASSETS`.
- There is no build step and no npm dependencies.
- Tests: node:test for units and Playwright e2e on iPhone 13 emulation.

## Settled after the builder check (my calls unless marked)

- **Khairat and funds are unaffected.** The Khairat set-aside is computed only from earnings, and funds only from saving entries. Nothing else reads Spent or Free, so only `summarize` and the new card-due function change. *(Answered by the Khairat design.)*
- **When a bill hits Free.** A January card spend paid in February lowers Free in February only, the month the money leaves the account. *(The user's own rule: a card spend doesn't touch the main balance until the bill is paid.)* If a spend is edited or deleted after its bill was paid, the due can go negative, and it is then shown as Credit.
- **Changing kind in the edit form.** Switching a card bill to another kind resets `category` to that kind's first category. Switching to a card bill sets `category` to the first card. Switching a spend away from Spend drops `paidWith`.
- **Import matching.** A `paidWith` card name, and a card bill's `category`, are trimmed and matched case-insensitively against the existing cards, keeping the existing spelling. An unknown card name adds a new card.
- **Default card.** Choosing Card bill from the plain form preselects the first card. Pay bill preselects its own card.
- **Removed cards.** Cards with entries but no longer in Settings appear on the Cards screen and the Cards card as "<name> (removed)". The "No cards yet" message shows only when there are no cards and no card entries.

## Left to the builder

- Exact styling of the Cards card and the tag, within the existing visual language.
- Whether `paidWith` pills reuse the category-chip component (preferred).
