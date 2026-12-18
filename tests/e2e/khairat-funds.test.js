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

describe('Settings: savings funds, Khairat switches, upgrade', () => {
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
  const v2 = (entries) => ({
    version: 2,
    entries,
    categories: {
      spend: ['Food', 'Miscellaneous'], earning: ['Salary', 'Refund', 'Other'], investment: ['Other'],
      saving: ['General savings'], khairat: ['Welfare', 'Other'],
    },
    khairatExempt: ['Refund'],
    fundTargets: {},
  });
  async function open(hash, { state, scheme = 'light' }) {
    const context = await browser.newContext({ ...devices['iPhone 13'], timezoneId: 'Asia/Kolkata', colorScheme: scheme });
    await context.addInitScript(([s]) => {
      if (!localStorage.getItem('expenses.v1')) localStorage.setItem('expenses.v1', JSON.stringify(s));
    }, [state]);
    const page = await context.newPage();
    await page.goto(server.url + hash);
    return { context, page };
  }
  const tid = (page, id) => page.getByTestId(id);
  const kindLabel = (page, k) => page.locator(`label:has([data-testid=form-kind-${k}])`);
  const rgb = (hex) => {
    const n = parseInt(hex.slice(1), 16);
    return `rgb(${n >> 16}, ${(n >> 8) & 255}, ${n & 255})`;
  };
  const sw = (page, name) => page.locator('[data-testid=khairat-settings] label', { hasText: name }).locator('input');

  test('a fund target of 5000 with 3000 saved shows "₹3,000 of ₹5,000" without a tick', async () => {
    const { context, page } = await open('#/settings', { state: v2([e('s1', 'saving', 'General savings', 300000, '2026-12-03')]) });
    await tid(page, 'fund-target-0').fill('5000');
    await tid(page, 'fund-target-0').blur();
    assert.equal(await tid(page, 'toast').innerText(), 'Saved');
    await page.goto(server.url + '#/month/2026-12');
    const row = page.locator('[data-testid=fund-row][data-fund="General savings"]');
    assert.ok((await row.innerText()).includes('₹3,000 of ₹5,000'));
    assert.equal(await row.locator('[data-testid=fund-met]').count(), 0);
    await context.close();
  });

  test('invalid target shows an inline alert and does not save; empty clears to zero', async () => {
    const { context, page } = await open('#/settings', { state: v2([]) });
    await tid(page, 'fund-target-0').fill('abc');
    await tid(page, 'fund-target-0').blur();
    assert.ok(await page.locator('[data-testid=funds-settings] [role=alert]:not([hidden])').isVisible());
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('expenses.v1')).fundTargets['General savings']), undefined);
    await tid(page, 'fund-target-0').fill('1000');
    await tid(page, 'fund-target-0').blur();
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('expenses.v1')).fundTargets['General savings']), 100000);
    assert.equal(await page.locator('[data-testid=funds-settings] [role=alert]:not([hidden])').count(), 0);
    await tid(page, 'fund-target-0').fill('');
    await tid(page, 'fund-target-0').blur();
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('expenses.v1')).fundTargets['General savings']), 0);
    await context.close();
  });

  test('adding a fund shows it in Settings and in the Saving category list; General savings cannot be deleted', async () => {
    const { context, page } = await open('#/settings', { state: v2([]) });
    await tid(page, 'fund-add').fill('Trip');
    await page.locator('[data-testid=funds-settings] form button').click();
    assert.equal(await page.locator('[data-testid=funds-settings] [data-testid^=fund-target-]').count(), 2);
    assert.equal(await page.locator('[data-testid=cat-list-saving] .cat-item[data-name="Trip"]').count(), 1);
    assert.equal(await page.locator('[data-testid=funds-settings] .cat-item[data-name="General savings"] [data-action=delete]').count(), 0);
    assert.equal(await page.locator('[data-testid=funds-settings] .cat-item[data-name="Trip"] [data-action=delete]').count(), 1);
    await context.close();
  });

  test('switching Salary off removes its 1% from the Khairat card', async () => {
    const { context, page } = await open('#/settings', { state: v2([e('a1', 'earning', 'Salary', 8500000, '2026-10-05')]) });
    assert.ok(await sw(page, 'Salary').isChecked());
    assert.ok(!(await sw(page, 'Refund').isChecked()));
    await page.goto(server.url + '#/month/2026-10');
    assert.equal(await tid(page, 'khairat-month-setaside').innerText(), '₹850');
    await page.goto(server.url + '#/settings');
    await sw(page, 'Salary').click();
    await page.goto(server.url + '#/month/2026-10');
    assert.equal(await tid(page, 'month-subline').innerText(), 'Saved ₹0 · Khairat set aside ₹0');
    assert.equal(await tid(page, 'total-free').innerText(), '₹85,000');
    await context.close();
  });

  test('Saving and Khairat category lists exist; renaming a khairat category shows in the form', async () => {
    const { context, page } = await open('#/settings', { state: v2([]) });
    assert.equal(await tid(page, 'cat-list-saving').count(), 1);
    assert.equal(await tid(page, 'cat-list-khairat').count(), 1);
    page.once('dialog', (d) => d.accept('Charity'));
    await page.locator('[data-testid=cat-list-khairat] .cat-item[data-name="Welfare"] [data-action=rename]').click();
    assert.equal(await page.locator('[data-testid=cat-list-khairat] .cat-item[data-name="Charity"]').count(), 1);
    await context.close();
  });

  test('renaming the exempt category Refund to Refunds keeps it exempt in Settings and the form hint hidden', async () => {
    const { context, page } = await open('#/settings', { state: v2([]) });
    page.once('dialog', (d) => d.accept('Refunds'));
    await page.locator('[data-testid=cat-list-earning] .cat-item[data-name="Refund"] [data-action=rename]').click();
    assert.ok(!(await sw(page, 'Refunds').isChecked()));
    assert.ok(await sw(page, 'Salary').isChecked());
    await page.goto(server.url + '#/add?date=2026-12-10');
    await kindLabel(page, 'earning').click();
    await tid(page, 'form-amount').fill('85000');
    await page.getByTestId('form-category').getByText('Refunds', { exact: true }).click();
    assert.ok(await tid(page, 'form-khairat-hint').isHidden());
    await page.getByTestId('form-category').getByText('Salary', { exact: true }).click();
    assert.ok(await tid(page, 'form-khairat-hint').isVisible());
    await context.close();
  });

  test('upgrade: realistic version 1 data keeps its entries and totals, defaults appear, version becomes 2 on save', async () => {
    const v1 = {
      version: 1,
      entries: [
        e('a1', 'earning', 'Salary', 5000000, '2026-11-01'),
        e('a2', 'spend', 'Food', 25000, '2026-11-02'),
        e('a3', 'investment', 'Other', 100000, '2026-11-03'),
      ],
      categories: {
        spend: ['Food', 'Travel', 'Going out', 'Shopping', 'Bills', 'Miscellaneous'],
        earning: ['Salary', 'Freelance', 'Other'],
        investment: ['Stocks', 'Mutual funds', 'Savings', 'Other'],
      },
    };
    const { context, page } = await open('#/month/2026-11', { state: v1 });
    assert.equal(await page.locator('[data-testid=entry-row]').count(), 3);
    assert.equal(await tid(page, 'total-free').innerText(), '₹48,250');
    await page.goto(server.url + '#/settings');
    assert.ok(await sw(page, 'Salary').isChecked());
    assert.ok(!(await sw(page, 'Refund').isChecked()));
    assert.ok(!(await sw(page, 'Loan repaid').isChecked()));
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('expenses.v1')).version), 1);
    await tid(page, 'fund-target-0').fill('100');
    await tid(page, 'fund-target-0').blur();
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('expenses.v1')).version), 2);
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('expenses.v1-backup')).version), 1);
    await page.goto(server.url + '#/month/2026-11');
    assert.equal(await page.locator('[data-testid=entry-row]').count(), 3);
    assert.equal(await tid(page, 'total-free').innerText(), '₹48,250');
    await context.close();
  });

  test('every Settings tap target is at least 44px, including funds and switches', async () => {
    const { context, page } = await open('#/settings', { state: v2([]) });
    const bad = await page.evaluate(() => {
      const out = [];
      for (const el of document.querySelectorAll('a, button, label, input:not([type=file]), .switch-row')) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) continue;
        const fs = parseFloat(getComputedStyle(el).fontSize);
        const isSwitch = el.matches('.switch-row input');
        if (el.matches('input') && !isSwitch && fs < 16) out.push(`font ${el.tagName} ${fs}`);
        if (isSwitch) continue;
        if (r.height < 43.5) out.push(`${el.tagName}.${el.className} ${(el.textContent || '').trim().slice(0, 20)} ${r.width}x${r.height}`);
      }
      return out;
    });
    assert.deepEqual(bad, []);
    await context.close();
  });

  test('selected saving and khairat kind cells are tinted (light)', async () => {
    const { context, page } = await open('#/add?date=2026-12-10', { state: v2([]) });
    const color = (loc) => loc.evaluate((el) => getComputedStyle(el).color);
    await kindLabel(page, 'saving').click();
    assert.equal(await color(kindLabel(page, 'saving').locator('span')), rgb('#0a7d8c'));
    await kindLabel(page, 'khairat').click();
    assert.equal(await color(kindLabel(page, 'khairat').locator('span')), rgb('#b25000'));
    await context.close();
  });

  test('saving and khairat amounts in the entry list use the kind colours', async () => {
    const { context, page } = await open('#/month/2026-12', { state: v2([e('s1', 'saving', 'General savings', 1000, '2026-12-03'), e('k1', 'khairat', 'Welfare', 1000, '2026-12-03')]) });
    const color = (sel) => page.locator(sel).first().evaluate((el) => getComputedStyle(el).color);
    assert.equal(await color('.amt.saving'), rgb('#0a7d8c'));
    assert.equal(await color('.amt.khairat'), rgb('#b25000'));
    await context.close();
  });

  test('import preview shows Saved and Khairat totals, never NaN', async () => {
    const { context, page } = await open('#/settings', { state: v2([]) });
    await tid(page, 'import-text').fill('date,kind,category,amount,avoidable,note\n2026-12-01,saving,General savings,500,,\n2026-12-02,khairat,Welfare,200,,');
    await page.getByRole('button', { name: 'Preview' }).click();
    const t = await tid(page, 'import-preview').innerText();
    assert.ok(t.includes('Saved ₹500') && t.includes('Khairat given ₹200'), t);
    assert.ok(!t.includes('NaN'), t);
    await context.close();
  });
  test('a saving category named "constructor" shows an empty target and no NaN in Settings or the month', async () => {
    const st = v2([e('s1', 'saving', 'constructor', 100000, '2026-12-03')]);
    st.categories.saving = ['General savings', 'constructor'];
    const { context, page } = await open('#/settings', { state: st });
    assert.equal(await tid(page, 'fund-target-1').inputValue(), '');
    assert.ok(!(await page.locator('[data-testid=funds-settings]').innerText()).includes('NaN'));
    await page.goto(server.url + '#/month/2026-12');
    const text = await page.locator('[data-testid=funds-card]').innerText();
    assert.ok(text.includes('constructor') && !text.includes('NaN'), text);
    await context.close();
  });
});
