import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { startServer } from './server.js';
import { todayISO, monthOf, formatMonthHeading } from '../../src/dates.js';

const { chromium, devices } = createRequire(import.meta.url)('playwright');

const CATS = {
  spend: ['Food', 'Travel', 'Going out', 'Shopping', 'Bills', 'Miscellaneous'],
  earning: ['Salary', 'Freelance', 'Other'],
  investment: ['Stocks', 'Mutual funds', 'Savings', 'Other'],
};
const e = (id, date, kind, category, amount, extra = {}) =>
  ({ id, date, kind, category, amount, avoidable: false, note: '', createdAt: 1, ...extra });
const ENTRIES = [
  e('a', '2026-12-03', 'spend', 'Food', 30000, { avoidable: true, note: 'lunch' }),
  e('b', '2026-12-03', 'earning', 'Salary', 8500000),
  e('c', '2026-12-02', 'spend', 'Travel', 12050),
  e('d', '2026-12-05', 'investment', 'Stocks', 200000),
];

describe('day view, edit and delete', () => {
  let server, browser;
  before(async () => {
    server = await startServer();
    browser = await chromium.launch();
  });
  after(async () => {
    await browser.close();
    await server.close();
  });

  async function open(entries = ENTRIES, categories = CATS, hash = '#/month/2026-12') {
    const context = await browser.newContext({ ...devices['iPhone 13'], timezoneId: 'Asia/Kolkata' });
    await context.addInitScript(([en, cat]) => {
      if (!localStorage.getItem('expenses.v1')) {
        localStorage.setItem('expenses.v1', JSON.stringify({ version: 1, entries: en, categories: cat }));
      }
    }, [entries, categories]);
    const page = await context.newPage();
    await page.goto(server.url + hash);
    return { context, page };
  }
  const tid = (page, id) => page.getByTestId(id);
  async function expectText(page, id, expected) {
    await page.waitForFunction(([i, t]) => document.querySelector(`[data-testid=${i}]`)?.innerText === t, [id, expected], { timeout: 3000 })
      .catch(async () => assert.equal(await tid(page, id).innerText(), expected, id));
  }
  const stored = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('expenses.v1')));

  test('day link shows that day only; prev and picker navigate', async () => {
    const { context, page } = await open();
    await page.locator('[data-testid=day-link]').filter({ hasText: 'Thu 3 Dec' }).click();
    await expectText(page, 'day-title', 'Thu 3 Dec');
    assert.equal(await tid(page, 'entry-row').count(), 2);
    await expectText(page, 'day-total-spent', '₹300');
    await expectText(page, 'day-total-earned', '₹85,000');
    await expectText(page, 'day-total-invested', '₹0');
    await tid(page, 'day-prev').click();
    await expectText(page, 'day-title', 'Wed 2 Dec');
    await expectText(page, 'day-total-spent', '₹120.50');
    await tid(page, 'day-next').click();
    await expectText(page, 'day-title', 'Thu 3 Dec');
    await tid(page, 'day-picker').fill('2026-11-15');
    await expectText(page, 'day-title', 'Sun 15 Nov');
    assert.equal(await tid(page, 'entry-row').count(), 0);
    await tid(page, 'day-back').click();
    await expectText(page, 'month-title', 'November 2026');
    await context.close();
  });

  test('invalid day and unknown edit id fall back to current month', async () => {
    const { context, page } = await open(ENTRIES, CATS, '#/day/2026-02-31');
    const current = formatMonthHeading(monthOf(todayISO()));
    await expectText(page, 'month-title', current);
    await page.goto(server.url + '#/month/2025-01');
    await expectText(page, 'month-title', 'January 2025');
    await page.goto(server.url + '#/edit/nope');
    await expectText(page, 'month-title', current);
    await context.close();
  });

  test('Add for this day prefills the date and returns to the day', async () => {
    const { context, page } = await open(ENTRIES, CATS, '#/day/2026-12-03');
    await tid(page, 'day-add').click();
    assert.equal(await tid(page, 'form-date').inputValue(), '2026-12-03');
    await tid(page, 'form-amount').fill('50');
    await tid(page, 'form-save').click();
    await expectText(page, 'day-title', 'Thu 3 Dec');
    await expectText(page, 'day-total-spent', '₹350');
    // Back must not land on the stale add form.
    await page.goBack();
    await page.waitForTimeout(200);
    assert.equal(await tid(page, 'form-save').count(), 0);
    await context.close();
  });

  test('edit amount updates month totals; form is prefilled', async () => {
    const { context, page } = await open();
    await page.locator('[data-testid=entry-row][data-id=a]').click();
    await page.getByRole('heading', { name: 'Edit entry' }).waitFor({ timeout: 3000 });
    assert.equal(await tid(page, 'form-amount').inputValue(), '300');
    assert.equal(await tid(page, 'form-date').inputValue(), '2026-12-03');
    assert.equal(await tid(page, 'form-note').inputValue(), 'lunch');
    assert.equal(await tid(page, 'form-avoidable').isChecked(), true);
    assert.equal(await page.locator('[data-testid=form-category] input:checked').inputValue(), 'Food');
    await tid(page, 'form-amount').fill('450');
    await tid(page, 'form-save').click();
    await expectText(page, 'total-spent', '₹570.50');
    await expectText(page, 'total-avoidable', '₹450');
    await context.close();
  });

  test('decimal amount prefills as 1250.50', async () => {
    const { context, page } = await open([e('x', '2026-12-03', 'spend', 'Food', 125050)]);
    await page.locator('[data-testid=entry-row]').click();
    assert.equal(await tid(page, 'form-amount').inputValue(), '1250.50');
    await context.close();
  });

  test('spend to investment drops avoidable and counts as invested', async () => {
    const { context, page } = await open();
    await page.locator('[data-testid=entry-row][data-id=a]').click();
    await page.locator('label:has([data-testid=form-kind-investment])').click();
    assert.equal(await page.locator('[data-testid=form-category] input:checked').inputValue(), 'Stocks');
    await tid(page, 'form-save').click();
    await expectText(page, 'total-avoidable', '₹0');
    await expectText(page, 'total-invested', '₹2,300');
    await expectText(page, 'total-spent', '₹120.50');
    await context.close();
  });

  test('editing keeps a category that no longer exists', async () => {
    const cats = { ...CATS, spend: ['Food', 'Miscellaneous'] };
    const { context, page } = await open(ENTRIES, cats);
    await page.locator('[data-testid=entry-row][data-id=c]').click();
    assert.equal(await page.locator('[data-testid=form-category] input:checked').inputValue(), 'Travel');
    await tid(page, 'form-note').fill('x');
    await tid(page, 'form-save').click();
    await expectText(page, 'total-spent', '₹420.50');
    assert.equal((await stored(page)).entries.find((x) => x.id === 'c').category, 'Travel');
    await context.close();
  });

  test('delete: dismissing keeps the entry, accepting removes it', async () => {
    const { context, page } = await open();
    await page.locator('[data-testid=entry-row][data-id=a]').click();
    page.once('dialog', (d) => { assert.equal(d.message(), 'Delete this entry?'); d.dismiss(); });
    await tid(page, 'form-delete').click();
    assert.equal(await tid(page, 'form-delete').count(), 1);
    assert.equal((await stored(page)).entries.length, 4);
    page.once('dialog', (d) => d.accept());
    await tid(page, 'form-delete').click();
    await expectText(page, 'total-spent', '₹120.50');
    assert.equal((await stored(page)).entries.length, 3);
    await context.close();
  });

  test('edit opened from a day returns to that day', async () => {
    const { context, page } = await open(ENTRIES, CATS, '#/day/2026-12-03');
    await page.locator('[data-testid=entry-row][data-id=a]').click();
    page.once('dialog', (d) => d.accept());
    await tid(page, 'form-delete').click();
    await expectText(page, 'day-title', 'Thu 3 Dec');
    assert.equal(await tid(page, 'entry-row').count(), 1);
    await context.close();
  });

  test('XSS: a note with markup is shown as text and never runs', async () => {
    const note = '<img src=x onerror="window.__xss=1">';
    const { context, page } = await open([e('x', '2026-12-03', 'spend', 'Food', 100, { note })]);
    assert.ok((await tid(page, 'entry-row').innerText()).includes(note));
    await page.goto(server.url + '#/day/2026-12-03');
    assert.ok((await tid(page, 'entry-row').innerText()).includes(note));
    await tid(page, 'entry-row').click();
    assert.equal(await tid(page, 'form-note').inputValue(), note);
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(() => window.__xss), undefined);
    assert.equal(await page.locator('img').count(), 0);
    await context.close();
  });
});
