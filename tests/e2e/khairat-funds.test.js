import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { startServer } from './server.js';

const { chromium, devices } = createRequire(import.meta.url)('playwright');

describe('entry form: five kinds', () => {
  let server, browser;
  before(async () => {
    server = await startServer();
    browser = await chromium.launch();
  });
  after(async () => {
    await browser.close();
    await server.close();
  });

  async function open(hash) {
    const context = await browser.newContext({ ...devices['iPhone 13'], timezoneId: 'Asia/Kolkata' });
    const page = await context.newPage();
    await page.goto(server.url + hash);
    return { context, page };
  }
  const tid = (page, id) => page.getByTestId(id);
  const kindLabel = (page, k) => page.locator(`label:has([data-testid=form-kind-${k}])`);

  test('all five kinds are visible and selectable by their label', async () => {
    const { context, page } = await open('#/add?date=2026-12-10');
    for (const k of ['spend', 'earning', 'investment', 'saving', 'khairat']) {
      assert.ok(await kindLabel(page, k).isVisible(), k);
      await kindLabel(page, k).click();
      assert.ok(await tid(page, `form-kind-${k}`).isChecked(), k);
    }
    await context.close();
  });

  test('khairat hint shows 1% for Salary and is hidden for Refund', async () => {
    const { context, page } = await open('#/add?date=2026-12-10');
    await kindLabel(page, 'earning').click();
    const hint = tid(page, 'form-khairat-hint');
    assert.ok(await hint.isHidden());
    await tid(page, 'form-amount').fill('85000');
    assert.equal(await hint.innerText(), '1% (₹850) goes to Khairat');
    await page.getByTestId('form-category').getByText('Refund', { exact: true }).click();
    assert.ok(await hint.isHidden());
    await page.getByTestId('form-category').getByText('Salary', { exact: true }).click();
    assert.ok(await hint.isVisible());
    await tid(page, 'form-amount').fill('');
    assert.ok(await hint.isHidden());
    await context.close();
  });

  test('?kind=khairat and ?kind=saving preselect the kind', async () => {
    for (const k of ['khairat', 'saving']) {
      const { context, page } = await open(`#/add?kind=${k}&date=2026-12-10`);
      assert.ok(await tid(page, `form-kind-${k}`).isChecked(), k);
      await context.close();
    }
  });

  test('a saved khairat entry shows the Khairat label in the month list', async () => {
    const { context, page } = await open('#/add?kind=khairat&date=2026-12-10');
    await tid(page, 'form-amount').fill('500');
    await tid(page, 'form-save').click();
    await page.waitForFunction(() => /#\/month\/2026-12/.test(location.hash));
    const row = tid(page, 'entry-row').first();
    assert.ok((await row.innerText()).includes('Khairat'));
    await context.close();
  });

  test('a saved saving entry shows the Saved label', async () => {
    const { context, page } = await open('#/add?kind=saving&date=2026-12-10');
    await tid(page, 'form-amount').fill('500');
    await tid(page, 'form-save').click();
    await page.waitForFunction(() => /#\/month\/2026-12/.test(location.hash));
    assert.ok((await tid(page, 'entry-row').first().innerText()).includes('Saved'));
    await context.close();
  });
});

describe('month cards and Khairat screen', () => {
  let server, browser;
  before(async () => {
    server = await startServer();
    browser = await chromium.launch();
  });
  after(async () => {
    await browser.close();
    await server.close();
  });

  const e = (id, kind, category, amount, date) => ({ id, kind, category, amount, date, note: '', avoidable: false, createdAt: Number(id.replace(/\D/g, '')) || 1 });
  const cats = (saving = ['General savings']) => ({
    spend: ['Food', 'Miscellaneous'], earning: ['Salary', 'Refund', 'Other'], investment: ['Other'],
    saving, khairat: ['Welfare', 'Other'],
  });
  async function open(hash, { entries, saving, fundTargets = {} }) {
    const context = await browser.newContext({ ...devices['iPhone 13'], timezoneId: 'Asia/Kolkata' });
    await context.addInitScript(([state]) => {
      if (!localStorage.getItem('expenses.v1')) localStorage.setItem('expenses.v1', JSON.stringify(state));
    }, [{ version: 2, entries, categories: cats(saving), khairatExempt: ['Refund'], fundTargets }]);
    const page = await context.newPage();
    await page.goto(server.url + hash);
    return { context, page };
  }
  const tid = (page, id) => page.getByTestId(id);
  const base = [e('a1', 'earning', 'Salary', 8500000, '2026-10-05'), e('a2', 'khairat', 'Welfare', 50000, '2026-12-10')];

  test('December shows set aside 0, given 500, balance 350; subline and Free tile', async () => {
    const { context, page } = await open('#/month/2026-12', { entries: base });
    assert.equal(await tid(page, 'khairat-month-setaside').innerText(), '₹0');
    assert.equal(await tid(page, 'khairat-month-given').innerText(), '₹500');
    assert.equal(await tid(page, 'khairat-balance').innerText(), '₹350');
    assert.equal(await tid(page, 'month-subline').innerText(), 'Saved ₹0 · Khairat set aside ₹0');
    await page.goto(server.url + '#/month/2026-10');
    assert.equal(await tid(page, 'total-free').innerText(), '₹84,150');
    assert.equal(await tid(page, 'month-subline').innerText(), 'Saved ₹0 · Khairat set aside ₹850');
    await context.close();
  });

  test('khairat card links to the screen listing Dec, Nov, Oct with Nov at zero', async () => {
    const { context, page } = await open('#/month/2026-12', { entries: base });
    await tid(page, 'khairat-card').click();
    await page.waitForFunction(() => location.hash === '#/khairat');
    assert.equal(await tid(page, 'khairat-title').innerText(), 'Khairat fund');
    assert.equal(await tid(page, 'khairat-total').innerText(), '₹350');
    const yms = await page.locator('[data-testid=khairat-month]').evaluateAll((els) => els.map((x) => x.dataset.ym));
    assert.deepEqual(yms, ['2026-12', '2026-11', '2026-10']);
    const nov = await page.locator('[data-testid=khairat-month][data-ym="2026-11"]').innerText();
    assert.ok(nov.includes('₹0') && nov.includes('₹850'), nov);
    await tid(page, 'khairat-give').click();
    await page.waitForFunction(() => location.hash === '#/add?kind=khairat');
    assert.ok(await tid(page, 'form-kind-khairat').isChecked());
    await context.close();
  });

  test('back link returns to the last month viewed', async () => {
    const { context, page } = await open('#/month/2026-12', { entries: base });
    await tid(page, 'khairat-card').click();
    await page.getByTestId('back-link').click();
    await page.waitForFunction(() => location.hash === '#/month/2026-12');
    await context.close();
  });

  test('negative balance is red with a minus sign; empty month shows hint; empty screen', async () => {
    const { context, page } = await open('#/month/2026-12', { entries: [e('a2', 'khairat', 'Welfare', 50000, '2026-12-10')] });
    const bal = tid(page, 'khairat-balance');
    assert.equal(await bal.innerText(), '−₹500');
    assert.ok(await bal.evaluate((el) => el.classList.contains('neg')));
    await page.goto(server.url + '#/month/2026-09');
    assert.ok((await tid(page, 'khairat-card').innerText()).includes('1% of your earnings will build up here.'));
    await context.close();
    const o = await open('#/khairat', { entries: [] });
    assert.ok(await tid(o.page, 'khairat-empty').isVisible());
    assert.equal(await o.page.locator('[data-testid=khairat-month]').count(), 0);
    await o.context.close();
  });

  test('funds card: tick when met, none when missed, no carried shortfall; hidden when empty', async () => {
    const entries = [
      e('s1', 'saving', 'Emergency', 40000, '2026-11-03'),
      e('s2', 'saving', 'Emergency', 100000, '2026-12-03'),
    ];
    const opts = { entries, saving: ['General savings', 'Emergency'], fundTargets: { Emergency: 100000 } };
    const { context, page } = await open('#/month/2026-11', opts);
    const row = page.locator('[data-testid=fund-row][data-fund="Emergency"]');
    assert.ok((await row.innerText()).includes('₹400 of ₹1,000'));
    assert.equal(await row.locator('[data-testid=fund-met]').count(), 0);
    await page.goto(server.url + '#/month/2026-12');
    assert.ok((await row.innerText()).includes('₹1,000 of ₹1,000'));
    assert.equal(await row.locator('[data-testid=fund-met]').count(), 1);
    await page.goto(server.url + '#/month/2027-01');
    assert.ok((await row.innerText()).includes('₹0 of ₹1,000'));
    assert.equal(await row.locator('[data-testid=fund-met]').count(), 0);
    await context.close();
    const o = await open('#/month/2026-12', { entries: base });
    assert.equal(await o.page.locator('[data-testid=funds-card]').count(), 0);
    await o.context.close();
  });

  test('fund names are escaped', async () => {
    const name = '<img src=x onerror="window.__x=1">';
    const { context, page } = await open('#/month/2026-12', {
      entries: [e('s1', 'saving', name, 1000, '2026-12-03')], saving: ['General savings', name],
    });
    const row = page.locator('[data-testid=fund-row]').first();
    assert.ok((await row.innerText()).includes(name));
    assert.equal(await row.locator('img').count(), 0);
    assert.equal(await page.evaluate(() => window.__x), undefined);
    await context.close();
  });
});
