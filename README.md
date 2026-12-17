# Expenses

A free iPhone Home Screen app for logging what you earn, spend and invest each
day, in ₹. It shows totals for each day and month, splits spending by category,
and lets you mark any spend as **avoidable**. It works offline and needs no App
Store.

## Install on your iPhone

1. Open the app's web address in **Safari**. It must be Safari, not Chrome.
2. Tap **Share** (the square with an arrow), then **Add to Home Screen**, then **Add**.
3. Open **Expenses** from your Home Screen. It runs full-screen and works with no signal.

## Your data lives only on this phone

There's no account and no server. Your entries are saved inside the app on
this phone. **Deleting the app's icon deletes them.** Back up regularly:
**⚙︎ Settings → Back up (CSV)**, then save the file to Files or iCloud Drive.
To restore a backup, or to load older history, use **Settings → Import**. It
shows a preview and only saves once you confirm.

CSV format: `date,kind,category,amount,avoidable,note`
(`2026-12-17,spend,Food,450,yes,Swiggy dinner`).

## Development

Plain HTML, CSS and JavaScript with no build step and no dependencies.

```bash
npm test           # unit tests (node:test)
npm run test:e2e   # browser tests (Playwright, iPhone 13 emulation, served under /expense-tracker/)
npm run serve      # http://127.0.0.1:8080/expense-tracker/
```

**Whenever you change any app file, bump `CACHE` in `sw.js`** (for example
`expenses-v1` → `expenses-v2`), or installed phones will keep the old version.
A new file must also be added to `ASSETS` in `sw.js`. The unit tests check this.

Never commit a CSV containing real data: `*.csv` is git-ignored.
