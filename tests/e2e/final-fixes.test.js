import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { startServer } from './server.js';

const { chromium, devices } = createRequire(import.meta.url)('playwright');

const CATS = {
  spend: ['Food', 'Travel', 'Going out', 'Shopping', 'Bills', 'Miscellaneous'],
  earning: ['Salary', 'Freelance', 'Other'],
  investment: ['Stocks', 'Mutual funds', 'Savings', 'Other'],
};
const e = (id, date, kind, category, amount, extra = {}) =>
  ({ id, date, kind, category, amount, avoidable: false, note: '', createdAt: 1, ...extra });
const ENTRIES = [
  e('a', '2026-12-03', 'spend', 'Food', 30000, { note: 'line1\nline2' }),
  e('b', '2026-12-03', 'earning', 'Salary', 8500000),
];

describe('final review fixes', () => {
  let server, browser;
  before(async () => {
    server = await startServer();
    browser = await chromium.launch();
  });
  after(async () => {
    await browser.close();
    await server.close();
  });

  async function open(hash, { failSave = false } = {}) {
    const context = await browser.newContext({ ...devices['iPhone 13'], timezoneId: 'Asia/Kolkata' });
    await context.addInitScript(([en, cat]) => {
      if (!localStorage.getItem('expenses.v1')) {
        localStorage.setItem('expenses.v1', JSON.stringify({ version: 1, entries: en, categories: cat }));
      }
    }, [ENTRIES, CATS]);
    if (failSave) {
      await context.addInitScript(() => {
        const orig = Storage.prototype.setItem;
        Storage.prototype.setItem = function (k, v) {
          if (k === 'expenses.v1') throw new DOMException('quota', 'QuotaExceededError');
          return orig.call(this, k, v);
        };
      });
    }
    const page = await context.newPage();
    await page.goto(server.url + hash);
    return { context, page };
  }
  const tid = (page, id) => page.getByTestId(id);

  test('import textarea font is at least 16px (no iOS zoom) and has autocorrect off', async () => {
    const { context, page } = await open('#/settings');
    const ta = tid(page, 'import-text');
    assert.ok(parseFloat(await ta.evaluate((el) => getComputedStyle(el).fontSize)) >= 16);
    assert.equal(await ta.getAttribute('autocorrect'), 'off');
    assert.equal(await ta.getAttribute('autocapitalize'), 'off');
    await context.close();
  });

  test('kind grid cells are at least 44px tall', async () => {
    const { context, page } = await open('#/add');
    const hs = await page.locator('.segmented span').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height));
    assert.equal(hs.length, 5);
    for (const h of hs) assert.ok(h >= 44, `height ${h}`);
    await context.close();
  });

  test('editing only the amount preserves a multi-line note', async () => {
    const { context, page } = await open('#/edit/a');
    assert.equal(await tid(page, 'form-note').inputValue(), 'line1\nline2');
    assert.ok(parseFloat(await tid(page, 'form-note').evaluate((el) => getComputedStyle(el).fontSize)) >= 16);
    await tid(page, 'form-amount').fill('400');
    await tid(page, 'form-save').click();
    await page.waitForFunction(() => location.hash.startsWith('#/month'));
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('expenses.v1')).entries.find((x) => x.id === 'a'));
    assert.equal(saved.note, 'line1\nline2');
    assert.equal(saved.amount, 40000);
    await context.close();
  });

  test('a failing save shows an error and the UI does not show unsaved data', async () => {
    const { context, page } = await open('#/add', { failSave: true });
    await tid(page, 'form-amount').fill('123');
    await tid(page, 'form-date').fill('2026-12-03');
    await tid(page, 'form-save').click();
    await page.waitForFunction(() => !document.querySelector('[data-testid=form-error]').hidden);
    assert.ok((await tid(page, 'form-error').innerText()).length > 0);
    assert.ok(page.url().includes('#/add'));
    await page.evaluate(() => { location.hash = '#/day/2026-12-03'; });
    await tid(page, 'entry-row').first().waitFor();
    assert.equal(await tid(page, 'entry-row').count(), 2);
    await context.close();
  });

  test('a failing import confirm shows an alert in the preview and adds nothing', async () => {
    const { context, page } = await open('#/settings', { failSave: true });
    await tid(page, 'import-text').fill('date,kind,category,amount,avoidable,note\n2026-12-10,spend,Food,100,no,tea');
    await page.locator('[data-action=preview]').click();
    await tid(page, 'import-confirm').click();
    const alert = page.locator('[data-testid=import-preview] [role=alert]');
    await alert.waitFor();
    assert.ok((await alert.innerText()).length > 0);
    assert.equal(await tid(page, 'import-status').isHidden(), true);
    await page.evaluate(() => { location.hash = '#/day/2026-12-10'; });
    await page.waitForTimeout(200);
    assert.equal(await tid(page, 'entry-row').count(), 0);
    await context.close();
  });
});
