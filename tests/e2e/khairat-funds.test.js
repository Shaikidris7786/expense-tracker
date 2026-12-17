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
