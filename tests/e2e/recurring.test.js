import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { startServer } from './server.js';

const { chromium, devices } = createRequire(import.meta.url)('playwright');

describe('recurring: Repeat switch and ?recurring= prefill', () => {
  let server, browser;
  before(async () => {
    server = await startServer();
    browser = await chromium.launch();
  });
  after(async () => {
    await browser.close();
    await server.close();
  });

  const cats = () => ({
    spend: ['Food', 'Rent', 'Miscellaneous'], earning: ['Salary', 'Other'], investment: ['Other'],
    saving: ['General savings'], khairat: ['Other'],
  });
  const rent = (extra = {}) => ({ id: 'r1', kind: 'spend', category: 'Rent', amount: 2000000, avoidable: false, note: '', day: 5, startYm: '2026-12', handledYm: '', ...extra });
  // Today is pinned to 2026-12-10 (Asia/Kolkata) with the context clock, so due dates are deterministic.
  async function open(hash, { recurring = [], entries = [] } = {}) {
    const context = await browser.newContext({ ...devices['iPhone 13'], timezoneId: 'Asia/Kolkata' });
    await context.clock.setFixedTime(new Date('2026-12-10T10:00:00+05:30'));
    await context.addInitScript(([state]) => {
      if (!localStorage.getItem('expenses.v1')) localStorage.setItem('expenses.v1', JSON.stringify(state));
    }, [{ version: 4, entries, categories: cats(), khairatExempt: [], fundTargets: {}, cards: [], recurring }]);
    const page = await context.newPage();
    await page.goto(server.url + hash);
    return { context, page };
  }
  const tid = (page, id) => page.getByTestId(id);
  const kindLabel = (page, k) => page.locator(`label:has([data-testid=form-kind-${k}])`);
  const stored = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('expenses.v1')));

  test('Save with Repeat on stores one entry and one recurring item', async () => {
    const { context, page } = await open('#/add?kind=earning&date=2026-12-01');
    await tid(page, 'form-amount').fill('85000');
    await page.locator('[data-testid=form-category] label', { hasText: 'Salary' }).click();
    assert.equal(await page.getByText('Repeat every month').isVisible(), true);
    await tid(page, 'form-repeat').check();
    await tid(page, 'form-save').click();
    await page.waitForFunction(() => location.hash.startsWith('#/month/'));
    const s = await stored(page);
    assert.equal(s.entries.length, 1);
    assert.equal(s.entries[0].amount, 8500000);
    assert.equal(s.recurring.length, 1);
    const r = s.recurring[0];
    assert.equal(r.kind, 'earning');
    assert.equal(r.category, 'Salary');
    assert.equal(r.amount, 8500000);
    assert.equal(r.day, 1);
    assert.equal(r.startYm, '2026-12');
    assert.equal(r.handledYm, '2026-12');
    await context.close();
  });

  test('Save with Repeat off adds no recurring item', async () => {
    const { context, page } = await open('#/add?date=2026-12-01');
    await tid(page, 'form-amount').fill('100');
    await tid(page, 'form-save').click();
    await page.waitForFunction(() => location.hash.startsWith('#/month/'));
    const s = await stored(page);
    assert.equal(s.entries.length, 1);
    assert.equal(s.recurring.length, 0);
    await context.close();
  });

  test('Repeat switch is hidden for Card bill and when editing', async () => {
    const entry = { id: 'e1', kind: 'earning', category: 'Salary', amount: 100, date: '2026-12-02', note: '', avoidable: false, createdAt: 1 };
    let { context, page } = await open('#/add?date=2026-12-10', { entries: [entry] });
    assert.ok(await tid(page, 'form-repeat').isVisible());
    await kindLabel(page, 'cardbill').click();
    assert.ok(await tid(page, 'form-repeat').isHidden());
    await kindLabel(page, 'earning').click();
    assert.ok(await tid(page, 'form-repeat').isVisible());
    await context.close();
    ({ context, page } = await open('#/edit/e1', { entries: [entry] }));
    assert.ok(await tid(page, 'form-repeat').isHidden());
    await context.close();
  });

  test('?recurring=<id> prefills the form; saving adds the edited entry and marks the item handled', async () => {
    const { context, page } = await open('#/add?recurring=r1', { recurring: [rent()] });
    assert.equal(await tid(page, 'form-amount').inputValue(), '20000');
    assert.equal(await page.locator('[data-testid=form-category] input:checked').evaluate((i) => i.value), 'Rent');
    assert.equal(await tid(page, 'form-date').inputValue(), '2026-12-05');
    assert.ok(await tid(page, 'form-repeat').isHidden());
    await tid(page, 'form-amount').fill('21000');
    await tid(page, 'form-save').click();
    await page.waitForFunction(() => location.hash.startsWith('#/month/'));
    const s = await stored(page);
    assert.equal(s.entries.length, 1);
    assert.equal(s.entries[0].amount, 2100000);
    assert.equal(s.entries[0].category, 'Rent');
    assert.equal(s.entries[0].date, '2026-12-05');
    assert.equal(s.recurring.length, 1);
    assert.equal(s.recurring[0].handledYm, '2026-12');
    assert.equal(s.recurring[0].amount, 2000000);
    await context.close();
  });

  test('Cancel on the prefill leaves the item unhandled and adds nothing', async () => {
    const { context, page } = await open('#/add?recurring=r1', { recurring: [rent()] });
    assert.equal(await tid(page, 'form-amount').inputValue(), '20000');
    await tid(page, 'form-cancel').click();
    await page.waitForFunction(() => location.hash.startsWith('#/month/'));
    const s = await stored(page);
    assert.equal(s.entries.length, 0);
    assert.equal(s.recurring[0].handledYm, '');
    await context.close();
  });

  test('an unknown recurring id gives a plain add form', async () => {
    const { context, page } = await open('#/add?recurring=nope', { recurring: [rent()] });
    assert.equal(await tid(page, 'form-amount').inputValue(), '');
    assert.equal(await tid(page, 'form-date').inputValue(), '2026-12-10');
    assert.ok(await tid(page, 'form-repeat').isVisible());
    await context.close();
  });
});
