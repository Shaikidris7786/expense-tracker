# Recurring entries: design

Date: 2026-12-18
Status: approach approved by the user on 2026-12-18 (option A, "the app asks first"). The details below are my calls, and the user can correct them.

## Intent

Some entries come back every month: salary, rent, SIPs, subscriptions, EMIs. The user wants to log them without retyping, but the amounts can change and payments can fail. So the app **asks**: on the due date it shows the entry with **Add** and **Skip**. Nothing is logged without a tap.

## Goals and non-goals

**Goals**
- Turn any new entry into a monthly recurring one when adding it ("Repeat every month").
- On the month screen, show a **Due** card listing each recurring entry that is due and not yet handled this month, with Add and Skip.
- Add opens the normal form, prefilled, so the amount can be changed before saving.
- **Settings → Recurring:** list the recurring entries, change the day or amount, and delete.

**Non-goals**
- Weekly or yearly schedules.
- Adding entries automatically.
- Notifications.
- Back-filling months that were missed.

**Anti-goal:** anything that logs money the user didn't confirm.

## Approaches

1. **(Chosen, user option A) Prompt on the due date.** Entries go in only when the user taps Add, and Add allows editing.
2. Add automatically on the date. The user rejected this: a wrong amount, or a payment that never happened, would get in unnoticed.

## Rules

### Data
`state.recurring` is an array of objects. Each object has:
- `id` (uuid)
- `kind`, any kind except `cardbill`
- `category`
- `amount` (paise, > 0)
- `paidWith` (for a spend only, same rules as entries)
- `avoidable` (for a spend only)
- `note`
- `day`: an integer from 1 to 31. If the month is shorter, the last day of the month is used.
- `startYm`: the month it was created
- `handledYm`: the last month it was added or skipped, or `''`

### Store
- The version goes from 3 to 4, which adds `recurring: []`.
- Write a write-once backup to `expenses.v3-backup` when upgrading from version 3, following the v2 rule.
- `STORAGE_KEY` is never written during load.
- Any recurring item that fails validation is dropped on load. Entries are not affected.

### Due
A recurring item is due today when all of these hold:
- `ym = monthOf(today)` is ≥ `startYm`
- `handledYm < ym`
- today's day of month ≥ min(`day`, days in `ym`)

Only the current month counts. A month the user missed is never prompted for later.

### Add and Skip
- **Add** opens `#/add?recurring=<id>`. The form is prefilled from the item, with the date set to the due date in this month.
- Saving the entry sets `handledYm = ym`.
- Cancelling the form leaves the item still due.
- **Skip** sets `handledYm = ym` straight away, with a toast "Skipped for this month".

### Creating
- The add form gains a **Repeat every month** switch. It is hidden for Card bill and when editing an existing entry.
- Saving with the switch on adds the entry as usual and creates a recurring item from it.
- The item's `day` is the entry's day of month. Its `startYm` is the entry's month and its `handledYm` is the entry's month, so this month is not prompted again.

### Rename and delete of categories and cards
These rewrite recurring items exactly as they rewrite entries:
- deleting a category moves its items to the fallback category
- removing a card is blocked only by dues, as now; recurring items naming a removed card are switched to Account

### Settings → Recurring
- One row per item, showing "Salary · ₹85,000 · day 1".
- Each row can change the amount, change the day, or Delete.
- If there are no items: "Turn on Repeat every month when adding an entry."

## Constraints

The app's existing rules apply:
- amounts in integer paise
- local dates
- every user string escaped with `escapeHtml`
- tap targets of at least 44px
- light and dark mode
- `Object.hasOwn` for objects keyed by name
- bump `CACHE` to `expenses-v9`
- no dependencies

## Left to the builder

The exact styling of the Due card, within the existing card style.
