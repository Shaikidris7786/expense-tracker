import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { startServer } from './server.js';

const { chromium, devices } = createRequire(import.meta.url)('playwright');

describe('recurring: Repeat switch and ?recurring= prefill', () => {
  let server, browser;
  before(async () => {
    server = await startServer();
    browser = await chromium.launch();
    mkdirSync('test-results', { recursive: true });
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
  async function open(hash, { recurring = [], entries = [], colorScheme = 'light', seed = null, now = '2026-12-10T10:00:00+05:30' } = {}) {
    const context = await browser.newContext({ ...devices['iPhone 13'], timezoneId: 'Asia/Kolkata', colorScheme });
    await context.clock.setFixedTime(new Date(now));
    await context.addInitScript(([state]) => {
      if (!localStorage.getItem('expenses.v1')) localStorage.setItem('expenses.v1', JSON.stringify(state));
    }, [seed || { version: 4, entries, categories: cats(), khairatExempt: [], fundTargets: {}, cards: [], recurring }]);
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

  test('the prefill month is fixed when the form renders, even if the clock crosses midnight before Save', async () => {
    const { context, page } = await open('#/add?recurring=r1', { recurring: [rent()], now: '2026-12-31T23:59:00+05:30' });
    assert.equal(await tid(page, 'form-date').inputValue(), '2026-12-05');
    await context.clock.setFixedTime(new Date('2027-01-01T00:01:00+05:30'));
    await tid(page, 'form-save').click();
    await page.waitForFunction(() => location.hash.startsWith('#/month/'));
    const s = await stored(page);
    assert.equal(s.recurring[0].handledYm, '2026-12');
    assert.equal(s.entries.length, 1);
    assert.equal(s.entries[0].date, '2026-12-05');
    await context.close();
  });

  test('a stale ?recurring= link for an already handled item opens a plain add form', async () => {
    const { context, page } = await open('#/add?recurring=r1', { recurring: [rent({ handledYm: '2026-12' })] });
    assert.equal(await tid(page, 'form-amount').inputValue(), '');
    assert.equal(await page.locator('[data-testid=form-kind-spend]').isChecked(), true);
    assert.equal(await tid(page, 'form-date').inputValue(), '2026-12-10');
    assert.ok(await tid(page, 'form-repeat').isVisible());
    await context.close();
  });

  test('a failed save on Skip shows a toast; on recurring Delete shows the inline error', async () => {
    const breakStorage = (page) => page.evaluate(() => { Storage.prototype.setItem = () => { throw new Error('Storage is full'); }; });
    let { context, page } = await open('#/month/2026-12', { recurring: [rent()] });
    await breakStorage(page);
    await page.locator('[data-testid=due-skip]').click();
    await page.waitForFunction(() => /Storage is full/.test(document.querySelector('[data-testid=toast]')?.textContent || ''));
    assert.equal(await tid(page, 'due-row').count(), 1);
    await context.close();
    ({ context, page } = await open('#/settings', { recurring: [rent()] }));
    await breakStorage(page);
    page.on('dialog', (d) => d.accept());
    await page.locator('[data-action=delete-recurring]').click();
    const alert = page.locator('[data-testid=recurring-settings] [role=alert]:not([hidden])');
    assert.match(await alert.innerText(), /Storage is full/);
    assert.equal(await page.locator('[data-testid=recurring-item]').count(), 1);
    await context.close();
  });

  test('an unknown recurring id gives a plain add form', async () => {
    const { context, page } = await open('#/add?recurring=nope', { recurring: [rent()] });
    assert.equal(await tid(page, 'form-amount').inputValue(), '');
    assert.equal(await tid(page, 'form-date').inputValue(), '2026-12-10');
    assert.ok(await tid(page, 'form-repeat').isVisible());
    await context.close();
  });

  const salary = (extra = {}) => ({ id: 's1', kind: 'earning', category: 'Salary', amount: 8500000, avoidable: false, note: '', day: 1, startYm: '2026-11', handledYm: '', ...extra });

  test('Due card lists due items in day order; Skip hides one with a toast and marks it handled', async () => {
    const { context, page } = await open('#/month/2026-12', { recurring: [rent(), salary()] });
    assert.ok(await tid(page, 'due-card').isVisible());
    assert.equal(await page.locator('[data-testid=due-card] h2').innerText(), 'Due');
    const rows = page.locator('[data-testid=due-row]');
    assert.equal(await rows.count(), 2);
    assert.match(await rows.nth(0).innerText(), /Salary · ₹85,000/);
    assert.match(await rows.nth(1).innerText(), /Rent · ₹20,000/);
    assert.equal(await rows.nth(1).locator('[data-testid=due-add]').getAttribute('href'), '#/add?recurring=r1');
    await rows.nth(0).locator('[data-testid=due-skip]').click();
    await page.waitForFunction(() => document.querySelector('[data-testid=toast]')?.textContent === 'Skipped for this month');
    assert.equal(await rows.count(), 1);
    const s = await stored(page);
    assert.equal(s.recurring.find((r) => r.id === 's1').handledYm, '2026-12');
    assert.equal(s.entries.length, 0);
    await context.close();
  });

  test('Add then Save removes the item from Due', async () => {
    const { context, page } = await open('#/month/2026-12', { recurring: [rent()] });
    await page.locator('[data-testid=due-row] [data-testid=due-add]').click();
    await tid(page, 'form-save').click();
    await page.waitForFunction(() => location.hash.startsWith('#/month/'));
    assert.equal(await tid(page, 'due-card').count(), 0);
    await context.close();
  });

  test('no Due card on a past month or when nothing is due', async () => {
    let { context, page } = await open('#/month/2026-11', { recurring: [rent()] });
    assert.equal(await tid(page, 'due-card').count(), 0);
    await context.close();
    ({ context, page } = await open('#/month/2026-12', { recurring: [rent({ day: 20 }), salary({ handledYm: '2026-12' })] }));
    assert.equal(await tid(page, 'due-card').count(), 0);
    await context.close();
  });

  test('a hostile category name renders as text in Due and Settings', async () => {
    const evil = '<img src=x onerror="window.__x=1">';
    const seed = { version: 4, entries: [], categories: { ...cats(), spend: ['Food', evil, 'Miscellaneous'] }, khairatExempt: [], fundTargets: {}, cards: [], recurring: [rent({ category: evil })] };
    const { context, page } = await open('#/month/2026-12', { seed });
    assert.match(await tid(page, 'due-card').innerText(), /<img src=x onerror="window.__x=1">/);
    assert.equal(await tid(page, 'due-card').locator('img').count(), 0);
    await page.goto(server.url + '#/settings');
    assert.match(await tid(page, 'recurring-settings').innerText(), /<img src=x/);
    assert.equal(await tid(page, 'recurring-settings').locator('img').count(), 0);
    assert.equal(await page.evaluate(() => window.__x), undefined);
    await context.close();
  });

  test('Settings: edit amount and day, then delete', async () => {
    const { context, page } = await open('#/settings', { recurring: [rent()] });
    assert.ok(await tid(page, 'recurring-settings').getByRole('heading', { name: 'Recurring' }).isVisible());
    const item = page.locator('[data-testid=recurring-item]');
    assert.match(await item.innerText(), /Rent · ₹20,000 · day 5/);
    await tid(page, 'recurring-amount-0').fill('abc');
    await tid(page, 'recurring-amount-0').blur();
    assert.ok(await page.locator('[data-testid=recurring-settings] [role=alert]:not([hidden])').isVisible());
    await tid(page, 'recurring-amount-0').fill('90000');
    await tid(page, 'recurring-amount-0').blur();
    await tid(page, 'recurring-day-0').selectOption('3');
    const s = await stored(page);
    assert.equal(s.recurring[0].amount, 9000000);
    assert.equal(s.recurring[0].day, 3);
    assert.match(await item.innerText(), /Rent · ₹90,000 · day 3/);
    page.on('dialog', (d) => d.accept());
    await item.locator('[data-action=delete-recurring]').click();
    assert.equal((await stored(page)).recurring.length, 0);
    assert.equal(await page.locator('[data-testid=recurring-item]').count(), 0);
    assert.match(await tid(page, 'recurring-settings').innerText(), /Turn on Repeat every month when adding an entry\./);
    await context.close();
  });

  test('upgrade from v3: entries intact, Recurring empty, v4 after a save, v3 backup written', async () => {
    const e = (id, kind, category, amount, date, extra = {}) => ({ id, kind, category, amount, date, note: '', avoidable: false, createdAt: Number(id.replace(/\D/g, '')) || 1, ...extra });
    const entries = [
      e('u1', 'earning', 'Salary', 5000000, '2026-12-01'),
      e('u2', 'spend', 'Food', 120000, '2026-12-05', { paidWith: 'HDFC' }),
      e('u3', 'cardbill', 'HDFC', 50000, '2026-12-07'),
    ];
    const v3 = { version: 3, entries, categories: cats(), khairatExempt: [], fundTargets: {}, cards: ['HDFC'] };
    const { context, page } = await open('#/month/2026-12', { seed: v3 });
    assert.equal(await tid(page, 'total-spent').innerText(), '₹1,200');
    assert.equal(await tid(page, 'due-card').count(), 0);
    await page.goto(server.url + '#/settings');
    assert.ok(await tid(page, 'recurring-settings').isVisible());
    assert.equal(await page.locator('[data-testid=recurring-item]').count(), 0);
    await tid(page, 'card-add').fill('Amex');
    await tid(page, 'card-add-button').click();
    const st = await stored(page);
    assert.equal(st.version, 4);
    assert.deepEqual(st.recurring, []);
    assert.equal(JSON.stringify(st.entries), JSON.stringify(entries));
    assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('expenses.v3-backup'))).version, 3);
    await context.close();
  });

  test('tap-target sweep covers Due rows and Settings Recurring rows', async () => {
    const sweep = (scope) => page.evaluate((sel) => {
      const out = [];
      for (const el of document.querySelectorAll(`${sel} :is(a, button, label, input, select)`)) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) continue;
        if (el.matches('input, select') && parseFloat(getComputedStyle(el).fontSize) < 16) out.push(`font ${el.tagName}`);
        if (r.height < 43.5 || r.width < 43.5) out.push(`${el.tagName} ${(el.textContent || '').trim().slice(0, 20)} ${r.width}x${r.height}`);
      }
      return out;
    }, scope);
    let { context, page } = await open('#/month/2026-12', { recurring: [rent(), salary()] });
    assert.deepEqual(await sweep('[data-testid=due-card]'), []);
    assert.equal(await page.locator('[data-testid=due-row]').count(), 2);
    await context.close();
    ({ context, page } = await open('#/settings', { recurring: [rent(), salary()] }));
    assert.deepEqual(await sweep('[data-testid=recurring-settings]'), []);
    assert.equal(await page.locator('[data-testid=recurring-item]').count(), 2);
    await context.close();
  });

  test('screenshots: month with Due card and Settings Recurring, light and dark', async () => {
    const entries = [{ id: 'x1', kind: 'earning', category: 'Salary', amount: 8000000, date: '2026-12-01', note: '', avoidable: false, createdAt: 1 }];
    for (const scheme of ['light', 'dark']) {
      let { context, page } = await open('#/month/2026-12', { recurring: [rent(), salary()], entries, colorScheme: scheme });
      await page.waitForTimeout(150);
      await page.screenshot({ path: `test-results/month-due-${scheme}.png` });
      await context.close();
      ({ context, page } = await open('#/settings', { recurring: [rent(), salary()], colorScheme: scheme }));
      await tid(page, 'recurring-settings').evaluate((n) => n.scrollIntoView({ block: 'start' }));
      await page.waitForTimeout(150);
      await page.screenshot({ path: `test-results/settings-recurring-${scheme}.png` });
      await context.close();
    }
  });
});
