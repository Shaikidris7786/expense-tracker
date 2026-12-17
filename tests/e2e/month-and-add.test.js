import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { startServer } from './server.js';
import { todayISO, monthOf, shiftMonth, formatMonthHeading } from '../../src/dates.js';

const { chromium, devices } = createRequire(import.meta.url)('playwright');

describe('month view and add form', () => {
  let server, browser;
  before(async () => {
    server = await startServer();
    browser = await chromium.launch();
  });
  after(async () => {
    await browser.close();
    await server.close();
  });

  async function fresh(extra = {}) {
    const context = await browser.newContext({ ...devices['iPhone 13'], timezoneId: 'Asia/Kolkata', ...extra });
    const page = await context.newPage();
    await page.goto(server.url);
    return { context, page };
  }
  const tid = (page, id) => page.getByTestId(id);
  // Navigation is async (hashchange), so poll instead of reading once.
  async function expectText(page, id, expected) {
    await page.waitForFunction(([i, t]) => document.querySelector(`[data-testid=${i}]`)?.innerText === t, [id, expected], { timeout: 3000 })
      .catch(async () => {
        assert.equal(await tid(page, id).innerText(), expected, id);
      });
  }

  async function add(page, { kind, amount, category, avoidable, note }) {
    await tid(page, 'add-button').click();
    if (kind !== 'spend') await page.locator(`label:has([data-testid=form-kind-${kind}])`).click();
    await tid(page, 'form-amount').fill(amount);
    if (category) await page.getByTestId('form-category').getByText(category, { exact: true }).click();
    if (avoidable) await tid(page, 'form-avoidable').click();
    if (note) await tid(page, 'form-note').fill(note);
    await tid(page, 'form-save').click();
  }

  const thisMonth = monthOf(todayISO());

  test('home shows current month with zero totals', async () => {
    const { context, page } = await fresh();
    await expectText(page, 'month-title', formatMonthHeading(thisMonth));
    for (const id of ['total-earned', 'total-spent', 'total-invested', 'total-free']) {
      assert.equal(await tid(page, id).innerText(), '₹0', id);
    }
    await context.close();
  });

  test('add an avoidable spend', async () => {
    const { context, page } = await fresh();
    await add(page, { kind: 'spend', amount: '1,250', category: 'Food', avoidable: true });
    await expectText(page, 'total-spent', '₹1,250');
    await expectText(page, 'total-avoidable', '₹1,250');
    await expectText(page, 'total-free', '−₹1,250');
    assert.equal(await page.locator('[data-testid=cat-row][data-category=Food]').count(), 1);
    await context.close();
  });

  test('earning and investment give free money; avoidable hidden for earning', async () => {
    const { context, page } = await fresh();
    await add(page, { kind: 'spend', amount: '1,250' });
    await tid(page, 'add-button').click();
    await page.locator('label:has([data-testid=form-kind-earning])').click();
    assert.equal(await tid(page, 'form-avoidable').isVisible(), false);
    await tid(page, 'form-amount').fill('85000');
    await page.getByTestId('form-category').getByText('Salary', { exact: true }).click();
    await tid(page, 'form-save').click();
    await add(page, { kind: 'investment', amount: '20000' });
    await expectText(page, 'total-free', '₹63,750');
    await expectText(page, 'total-earned', '₹85,000');
    await expectText(page, 'total-invested', '₹20,000');
    await context.close();
  });

  test('invalid amount shows an error and saves nothing', async () => {
    const { context, page } = await fresh();
    await tid(page, 'add-button').click();
    await tid(page, 'form-amount').fill('abc');
    await tid(page, 'form-save').click();
    assert.match(await tid(page, 'form-error').innerText(), /Enter an amount greater than 0/);
    await page.goBack();
    await expectText(page, 'total-spent', '₹0');
    assert.equal(await page.getByTestId('entry-row').count(), 0);
    await context.close();
  });

  test('entries survive a reload', async () => {
    const { context, page } = await fresh();
    await add(page, { kind: 'spend', amount: '300', category: 'Travel', note: 'auto' });
    await page.reload();
    await expectText(page, 'total-spent', '₹300');
    assert.equal(await page.getByTestId('entry-row').count(), 1);
    await context.close();
  });

  test('month-prev and month-next navigate', async () => {
    const { context, page } = await fresh();
    await add(page, { kind: 'spend', amount: '300' });
    await tid(page, 'month-prev').click();
    await expectText(page, 'month-title', formatMonthHeading(shiftMonth(thisMonth, -1)));
    await expectText(page, 'total-spent', '₹0');
    await tid(page, 'month-next').click();
    await expectText(page, 'month-title', formatMonthHeading(thisMonth));
    await expectText(page, 'total-spent', '₹300');
    await context.close();
  });

  test('invalid routes fall back; settings placeholder renders', async () => {
    const { context, page } = await fresh();
    await page.goto(server.url + '#/month/2026-13');
    await expectText(page, 'month-title', formatMonthHeading(thisMonth));
    for (const bad of ['nonsense', 'constructor', 'toString', '__proto__', 'hasOwnProperty']) {
      await page.goto(server.url + '#/month/2025-01');
      await expectText(page, 'month-title', 'January 2025');
      await page.goto(server.url + '#/' + bad);
      await expectText(page, 'month-title', formatMonthHeading(thisMonth));
    }
    await tid(page, 'settings-link').click();
    await page.getByRole('heading', { name: 'Settings' }).waitFor({ timeout: 3000 });
    await context.close();
  });

  test('avoidable is a real switch: styled, tappable without force', async () => {
    const { context, page } = await fresh();
    await tid(page, 'add-button').click();
    const sw = tid(page, 'form-avoidable');
    assert.equal(await sw.evaluate((el) => getComputedStyle(el).appearance), 'none');
    const box = await sw.boundingBox();
    assert.ok(box.height >= 31 && box.width >= 44, JSON.stringify(box));
    const hit = await sw.locator('xpath=..').boundingBox();
    assert.ok(hit.height >= 44, 'hit area');
    await page.screenshot({ path: 'test-results/form-switch-off.png' });
    await sw.click();
    assert.equal(await sw.isChecked(), true);
    assert.equal(await sw.getAttribute('aria-checked'), 'true');
    await page.waitForTimeout(350); // let the transition finish
    assert.equal(await sw.evaluate((el) => getComputedStyle(el).backgroundColor), 'rgb(52, 199, 89)');
    await page.screenshot({ path: 'test-results/form-switch-on.png' });
    await sw.click();
    assert.equal(await sw.isChecked(), false);
    assert.equal(await sw.getAttribute('aria-checked'), 'false');
    await context.close();
  });

  test('screenshot of month view', async () => {
    const { context, page } = await fresh({ deviceScaleFactor: 1 });
    await add(page, { kind: 'earning', amount: '85000', category: 'Salary' });
    await add(page, { kind: 'spend', amount: '1250.50', category: 'Food', avoidable: true, note: 'dinner' });
    await add(page, { kind: 'spend', amount: '400', category: 'Travel' });
    await add(page, { kind: 'investment', amount: '20000', category: 'Stocks' });
    await page.screenshot({ path: 'test-results/month.png' });
    await context.close();
  });
});
