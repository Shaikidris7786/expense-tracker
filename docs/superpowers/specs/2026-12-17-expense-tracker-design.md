# Expense Tracker — Design

Date: 2026-12-17
Status: approved by user 2026-12-17

## Intent

A personal money log for one person on an iPhone. Each day they log what came
in (earnings), what went out (spends) and what they set aside (investments).
The app adds it up per day and per month and tells them, for any month: how
much they earned, spent and invested, how much is left free, where the spend
went by category, and how much of it was avoidable.

It must be free and installed without the App Store: a web app added to the
iPhone Home Screen from Safari ("Add to Home Screen"), opening full-screen and
working offline.

## Goals

- Log an entry in a couple of taps, with today's date filled in.
- Three entry kinds: **Earning**, **Spend**, **Investment**. Each entry has
  amount, date, kind, category (for its kind), optional note.
- Every **Spend** additionally has an **Avoidable** on/off switch (default
  off). The user chose this over making "Avoidable" a category, so a spend
  keeps its real category and can also be flagged.
- **Day view:** pick any day, see everything logged that day and that day's
  totals.
- **Month view (home screen):** for the selected month, with ‹ › to move
  between months:
  - Earned, Spent, Invested, **Free** = Earned − Spent − Invested
  - Spend broken down by category (amount and bar)
  - Avoidable total (sum of spends flagged avoidable)
  - List of the month's entries grouped by day, newest first
- Edit and delete any entry.
- Data stored on the phone only; works with no signal.
- **Export** all entries to CSV, and **Import** a CSV (restore a backup, or
  load the user's existing history).

## Non-goals

- No sync between devices, no accounts, no server.
- No bank connections, no receipts/photos, no budgets or alerts (not asked for).
- No native app.

## Anti-goals

- Logging that feels slower than a notes app — then it won't get used.
- Losing data silently. Storage lives only on the phone, so export must be
  easy to find and import must never silently drop rows.
- Investments counted as spending: they are a separate line.

## Constraints

- iPhone Safari / Home Screen web app. Must be served over HTTPS → hosted free
  on GitHub Pages from this repo.
- Built on a Linux machine; no Mac/Xcode available.
- Data in the Home Screen app's own storage is separate from Safari's and is
  lost if the app icon is deleted — hence export/import.

## Approaches considered

1. **Plain HTML/CSS/JavaScript, no build step (chosen).** ES modules served
   as-is; data in on-device storage; a service worker for offline; GitHub
   Pages hosting; logic tested with Node's built-in test runner. Least upkeep,
   nothing to rebuild.
2. Small framework (Preact + Vite). Tidier UI code but a build step and
   dependencies to maintain; more than this app needs.
3. Hosted database (Firebase/Supabase). Only route to cross-device sync, but
   needs accounts and puts financial data on a third party. Ruled out.

User picked 1. The user also asked why not a native app: App Store/TestFlight
needs a $99/yr developer account; free sideloading needs a Mac and expires
every 7 days. The web app is the only free, lasting option.

## Decided by the user

- Home Screen web app, not native.
- Entry kinds earning / spend / investment, logged day by day, totalled monthly.
- Free = what remains after spends and investments (proposed, not objected to).
- Avoidable is a per-spend switch (option B), not a category.
- Spend categories include Travel, Food, Going out, Miscellaneous.
- Approach 1.
- Hosting: public GitHub repo `expense-tracker` on the user's account, served
  by GitHub Pages at `https://<username>.github.io/expense-tracker/`. All app
  paths (manifest `start_url`/`scope`, service worker scope, asset URLs) must
  be relative so they work under that sub-path. The address must not change
  once the user installs the app.
- Currency ₹ (India), Indian digit grouping.
- Starting categories as listed below (approved).
- The 144 spends will be pasted as text after the build.

## Builder's calls (stated, user may correct)

- **Starting categories (approved by user).**
  Spend: Food, Travel, Going out, Shopping, Bills, Miscellaneous.
  Earning: Salary, Freelance, Other.
  Investment: Stocks, Mutual funds, Savings, Other.
  Categories are editable in Settings (add / rename / delete; deleting a
  category in use moves its entries to Miscellaneous/Other).
- **Currency (decided by user): Indian rupees, ₹.** Amounts use Indian digit
  grouping (₹1,00,000, via `en-IN` formatting). Stored as integer paise to
  avoid rounding errors; paise shown only when non-zero. No currency setting
  or first-launch prompt.
- **Storage:** IndexedDB if needed, but localStorage holding one JSON document
  is acceptable at this scale (thousands of entries). Data versioned for
  future migrations.
- **Month** = calendar month in the phone's local time zone. Dates stored as
  `YYYY-MM-DD` strings (no time), so entries never shift days.
- **CSV format** (export and import):
  `date,kind,category,amount,avoidable,note` — `date` as `YYYY-MM-DD`,
  `kind` as `earning|spend|investment`, `amount` positive decimal,
  `avoidable` `yes|no` (blank = no). Unknown categories are created on import.
  Import shows a preview (row count, totals, any rows it can't read with the
  reason) and only saves after the user confirms. Import adds to existing
  data; it does not replace it. Rows that exactly match an existing entry
  (same date, kind, category, amount, note) are flagged as likely duplicates
  in the preview and skipped by default, with a switch to include them —
  never silently dropped.
- **Fallback categories:** Miscellaneous (spend) and Other (earning,
  investment) cannot be deleted, since deleted categories move their entries
  there.
- **Negative Free** is shown in red with a minus sign.
- **Day view** is reached by tapping a day heading in the month list, or a
  date picker; ‹ › moves day by day.
- **Visual style:** clean, iOS-like, light and dark mode following the phone,
  large tap targets, safe-area aware. App icon and name "Expenses".

## Preloading the existing 144 spends (1 Nov – 16 Dec)

The user has 144 spends to bring in. The data is not in this repo yet. When
the user supplies it (any format), it is converted to the CSV above, shown to
the user for confirmation, and **only loaded after they say yes**. Loading is
done through the app's Import, so no personal data needs to be baked into the
code. This step is separate from the build. The user's data file is never
committed to the repo (it may be public).

## Left to the builder

File layout, module boundaries, exact screen layout within the description
above, service worker caching strategy, test structure.
