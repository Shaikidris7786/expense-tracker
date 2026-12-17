import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { startServer } from './server.js';
import { todayISO } from '../../src/dates.js';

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
const HEADER = 'date,kind,category,amount,avoidable,note';
// Line 1 header, 2-4 valid, 5 bad, 6 duplicates seeded entry 'a'.
const FIXTURE = [
  HEADER,
  '2026-12-10,spend,Food,100,no,tea',
  '2026-12-11,earning,Salary,2000,no,',
  '2026-12-12,spend,Gym,500,no,',
  '2026-12-13,spend,Food,abc,no,',
  '2026-12-03,spend,Food,300,yes,lunch',
].join('\n');

describe('settings: categories, export, import', () => {
  let server, browser;
  before(async () => {
    server = await startServer();
    browser = await chromium.launch();
  });
  after(async () => {
    await browser.close();
    await server.close();
  });

  async function open(hash = '#/settings', { noShare = false } = {}) {
    const context = await browser.newContext({ ...devices['iPhone 13'], timezoneId: 'Asia/Kolkata', acceptDownloads: true });
    if (noShare) await context.addInitScript(() => { delete Navigator.prototype.share; delete Navigator.prototype.canShare; });
    await context.addInitScript(([en, cat]) => {
      if (!localStorage.getItem('expenses.v1')) {
        localStorage.setItem('expenses.v1', JSON.stringify({ version: 1, entries: en, categories: cat }));
      }
    }, [ENTRIES, CATS]);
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

  test('adding a category shows it as a chip in the add form', async () => {
    const { context, page } = await open();
    await tid(page, 'cat-add-spend').fill('Gym');
    await page.getByTestId('cat-add-spend-button').click();
    assert.ok((await tid(page, 'cat-list-spend').innerText()).includes('Gym'));
    await page.goto(server.url + '#/add?kind=spend');
    assert.ok((await tid(page, 'form-category').innerText()).includes('Gym'));
    await context.close();
  });

  test('duplicate category name shows an inline error', async () => {
    const { context, page } = await open();
    await tid(page, 'cat-add-spend').fill('food');
    await page.getByTestId('cat-add-spend-button').click();
    const alert = page.locator('[data-testid=cat-section-spend] [role=alert]');
    assert.ok((await alert.innerText()).includes('already exists'));
    await context.close();
  });

  test('renaming Food to Groceries renames its entries', async () => {
    const { context, page } = await open();
    page.once('dialog', (d) => { assert.equal(d.message(), 'Rename category'); d.accept('Groceries'); });
    await page.locator('[data-testid=cat-list-spend] [data-name=Food] [data-action=rename]').click();
    assert.ok((await tid(page, 'cat-list-spend').innerText()).includes('Groceries'));
    assert.equal((await stored(page)).entries.find((x) => x.id === 'a').category, 'Groceries');
    await page.goto(server.url + '#/month/2026-12');
    assert.equal(await page.locator('[data-testid=cat-row][data-category=Groceries]').count(), 1);
    assert.equal(await page.locator('[data-testid=cat-row][data-category=Food]').count(), 0);
    await context.close();
  });

  test('deleting Travel moves entries to Miscellaneous; Miscellaneous has no Delete', async () => {
    const { context, page } = await open();
    assert.equal(await page.locator('[data-testid=cat-list-spend] [data-name=Miscellaneous] [data-action=delete]').count(), 0);
    assert.equal(await page.locator('[data-testid=cat-list-earning] [data-name=Other] [data-action=delete]').count(), 0);
    page.once('dialog', (d) => { assert.equal(d.message(), 'Delete "Travel"? Its entries move to Miscellaneous.'); d.accept(); });
    await page.locator('[data-testid=cat-list-spend] [data-name=Travel] [data-action=delete]').click();
    const s = await stored(page);
    assert.ok(!s.categories.spend.includes('Travel'));
    assert.equal(s.entries.find((x) => x.id === 'c').category, 'Miscellaneous');
    await context.close();
  });

  test('export downloads a CSV with the seeded rows', async () => {
    const { context, page } = await open('#/settings', { noShare: true });
    const [download] = await Promise.all([page.waitForEvent('download'), tid(page, 'export-button').click()]);
    assert.equal(download.suggestedFilename(), `expenses-${todayISO()}.csv`);
    const { readFile } = await import('node:fs/promises');
    const text = await readFile(await download.path(), 'utf8');
    assert.ok(text.startsWith(HEADER));
    assert.ok(text.includes('2026-12-03,spend,Food,300,yes,lunch'));
    assert.ok(text.includes('2026-12-05,investment,Stocks,2000,no,'));
    await context.close();
  });

  test('paste import: preview, nothing saved until confirm, then totals include rows', async () => {
    const { context, page } = await open();
    await tid(page, 'import-text').fill(FIXTURE);
    await page.getByRole('button', { name: 'Preview' }).click();
    const preview = await tid(page, 'import-preview').innerText();
    assert.ok(preview.includes('3 to add'), preview);
    assert.ok(preview.includes('1 likely duplicate'), preview);
    assert.ok(/Line 5: /.test(preview), preview);
    assert.ok(preview.includes('Gym (spend)'), preview);
    assert.equal((await stored(page)).entries.length, 4);
    assert.equal(await tid(page, 'import-confirm').innerText(), 'Add 3 entries');
    await tid(page, 'import-confirm').click();
    assert.equal((await stored(page)).entries.length, 7);
    assert.ok((await page.locator('[data-testid=import-status]').innerText()).includes('Added 3 entries'));
    assert.equal(await tid(page, 'import-text').inputValue(), '');
    assert.equal(await tid(page, 'import-preview').count(), 0);
    await page.goto(server.url + '#/month/2026-12');
    await expectText(page, 'total-earned', '₹87,000');
    await expectText(page, 'total-spent', '₹1,020.50');
    await context.close();
  });

  test('include-duplicates switch gives Add 4 entries', async () => {
    const { context, page } = await open();
    await tid(page, 'import-text').fill(FIXTURE);
    await page.getByRole('button', { name: 'Preview' }).click();
    assert.equal(await tid(page, 'import-include-dupes').isChecked(), false);
    await tid(page, 'import-include-dupes').click({ force: true });
    assert.equal(await tid(page, 'import-confirm').innerText(), 'Add 4 entries');
    await tid(page, 'import-confirm').click();
    assert.equal((await stored(page)).entries.length, 8);
    await context.close();
  });

  test('file import with BOM and CRLF works; editing the text clears a stale preview', async () => {
    const { context, page } = await open();
    const body = '\ufeff' + FIXTURE.replace(/\n/g, '\r\n') + '\r\n';
    await tid(page, 'import-file').setInputFiles({ name: 'b.csv', mimeType: 'text/csv', buffer: Buffer.from(body, 'utf8') });
    await tid(page, 'import-preview').waitFor({ timeout: 3000 });
    assert.ok((await tid(page, 'import-preview').innerText()).includes('3 to add'));
    await tid(page, 'import-text').fill('x');
    assert.equal(await tid(page, 'import-preview').count(), 0);
    await context.close();
  });

  test('markup in an imported category name is shown as text in preview, list and form', async () => {
    const { context, page } = await open();
    const name = '<img src=x onerror="window.__xss=1">';
    await tid(page, 'import-text').fill(`${HEADER}\n2026-12-01,spend,"${name.replace(/"/g, '""')}",5,no,`);
    await page.getByRole('button', { name: 'Preview' }).click();
    assert.ok((await tid(page, 'import-preview').innerText()).includes('<img src=x'));
    assert.equal(await page.locator('img').count(), 0);
    await tid(page, 'import-confirm').click();
    assert.ok((await tid(page, 'cat-list-spend').innerText()).includes('<img src=x'));
    await page.goto(server.url + '#/add?kind=spend');
    assert.ok((await tid(page, 'form-category').innerText()).includes('<img src=x'));
    await page.waitForTimeout(300);
    assert.equal(await page.locator('img').count(), 0);
    assert.equal(await page.evaluate(() => window.__xss), undefined);
    await context.close();
  });

  test('all-error import cannot be confirmed', async () => {
    const { context, page } = await open();
    await tid(page, 'import-text').fill(`${HEADER}\n2026-12-01,bogus,Food,5,no,`);
    await page.getByRole('button', { name: 'Preview' }).click();
    assert.equal(await tid(page, 'import-confirm').isDisabled(), true);
    await context.close();
  });

  test('a rejected category name stays typed and focused; other inputs keep their text', async () => {
    const { context, page } = await open();
    await tid(page, 'cat-add-earning').fill('Gy');
    await tid(page, 'cat-add-spend').fill('food');
    await page.getByTestId('cat-add-spend-button').click();
    assert.ok((await page.locator('[data-testid=cat-section-spend] [role=alert]').innerText()).includes('already exists'));
    assert.equal(await tid(page, 'cat-add-spend').inputValue(), 'food');
    assert.equal(await tid(page, 'cat-add-earning').inputValue(), 'Gy');
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.testid), 'cat-add-spend');
    await tid(page, 'cat-add-spend').fill('Gym');
    await page.getByTestId('cat-add-spend-button').click();
    assert.equal(await tid(page, 'cat-add-spend').inputValue(), '');
    assert.equal(await tid(page, 'cat-add-earning').inputValue(), 'Gy');
    await context.close();
  });
});
