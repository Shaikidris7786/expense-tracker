import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { startServer } from './server.js';

const { chromium, devices } = createRequire(import.meta.url)('playwright');

describe('entry form: payment mode and card bill', () => {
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

  const e = (id, kind, category, amount, date, extra = {}) => ({ id, kind, category, amount, date, note: '', avoidable: false, createdAt: Number(id.replace(/\D/g, '')) || 1, ...extra });
  const cats = () => ({
    spend: ['Food', 'Miscellaneous'], earning: ['Salary', 'Refund', 'Other'], investment: ['Other'],
    saving: ['General savings'], khairat: ['Welfare', 'Other'],
  });
  async function open(hash, { cards = ['HDFC', 'Amex'], entries = [], colorScheme = 'light' } = {}) {
    const context = await browser.newContext({ ...devices['iPhone 13'], timezoneId: 'Asia/Kolkata', colorScheme });
    await context.addInitScript(([state]) => {
      if (!localStorage.getItem('expenses.v1')) localStorage.setItem('expenses.v1', JSON.stringify(state));
    }, [{ version: 3, entries, categories: cats(), khairatExempt: ['Refund'], fundTargets: {}, cards }]);
    const page = await context.newPage();
    await page.goto(server.url + hash);
    return { context, page };
  }
  const tid = (page, id) => page.getByTestId(id);
  const kindLabel = (page, k) => page.locator(`label:has([data-testid=form-kind-${k}])`);
  const stored = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('expenses.v1')));

  test('six kinds visible; Card bill shows card chips and no avoidable switch', async () => {
    const { context, page } = await open('#/add?date=2026-12-10');
    for (const k of ['spend', 'earning', 'investment', 'saving', 'khairat', 'cardbill']) {
      assert.ok(await kindLabel(page, k).isVisible(), k);
    }
    assert.equal(await kindLabel(page, 'cardbill').innerText(), 'Card bill');
    await kindLabel(page, 'cardbill').click();
    const chips = await page.locator('[data-testid=form-category] .chip').allInnerTexts();
    assert.deepEqual(chips, ['HDFC', 'Amex']);
    assert.ok(await page.locator('[data-testid=form-category] input:checked').evaluate((i) => i.value === 'HDFC'));
    assert.ok(await tid(page, 'form-avoidable').isHidden());
    assert.ok(await tid(page, 'form-paidwith').isHidden());
    await context.close();
  });

  test('Paid with is hidden with no cards, shown with cards defaulting to Account', async () => {
    let { context, page } = await open('#/add?date=2026-12-10', { cards: [] });
    assert.ok(await tid(page, 'form-paidwith').isHidden());
    await context.close();
    ({ context, page } = await open('#/add?date=2026-12-10'));
    assert.ok(await tid(page, 'form-paidwith').isVisible());
    assert.ok(await tid(page, 'paidwith-account').isChecked());
    assert.ok(await tid(page, 'paidwith-0').count() === 1 && await tid(page, 'paidwith-1').count() === 1);
    await kindLabel(page, 'earning').click();
    assert.ok(await tid(page, 'form-paidwith').isHidden());
    await context.close();
  });

  test('a card spend saves with paidWith and shows the card tag on the day row', async () => {
    const { context, page } = await open('#/add?date=2026-12-10&from=day');
    await tid(page, 'form-amount').fill('600');
    await page.locator('label:has([data-testid=paidwith-0])').click();
    await tid(page, 'form-save').click();
    await page.waitForFunction(() => location.hash === '#/day/2026-12-10');
    assert.equal(await tid(page, 'row-card').innerText(), 'HDFC');
    assert.equal((await stored(page)).entries[0].paidWith, 'HDFC');
    await context.close();
  });

  test('?kind=cardbill&card=Amex&amount=50000 preselects Amex and prefills 500', async () => {
    const { context, page } = await open('#/add?kind=cardbill&card=Amex&amount=50000&date=2026-12-10');
    assert.ok(await tid(page, 'form-kind-cardbill').isChecked());
    assert.ok(await page.locator('[data-testid=form-category] input:checked').evaluate((i) => i.value === 'Amex'));
    assert.equal(await tid(page, 'form-amount').inputValue(), '500');
    await tid(page, 'form-save').click();
    await page.waitForFunction(() => /#\/month\//.test(location.hash));
    const en = (await stored(page)).entries[0];
    assert.equal(en.kind, 'cardbill'); assert.equal(en.category, 'Amex'); assert.equal(en.amount, 50000);
    await context.close();
  });

  test('bad card or amount params are ignored', async () => {
    const { context, page } = await open('#/add?kind=cardbill&card=constructor&amount=-5&date=2026-12-10');
    assert.ok(await page.locator('[data-testid=form-category] input:checked').evaluate((i) => i.value === 'HDFC'));
    assert.equal(await tid(page, 'form-amount').inputValue(), '');
    await context.close();
  });

  test('editing a card spend to Investment drops paidWith; to Card bill picks the first card', async () => {
    const entries = [e('a1', 'spend', 'Food', 60000, '2026-12-10', { paidWith: 'Amex' })];
    let { context, page } = await open('#/edit/a1?from=day', { entries });
    assert.ok(await tid(page, 'paidwith-1').isChecked());
    await kindLabel(page, 'investment').click();
    await tid(page, 'form-save').click();
    await page.waitForFunction(() => location.hash === '#/day/2026-12-10');
    const en = (await stored(page)).entries[0];
    assert.equal(en.kind, 'investment');
    assert.ok(!('paidWith' in en) || en.paidWith === undefined);
    await context.close();
    ({ context, page } = await open('#/edit/a1?from=day', { entries }));
    await kindLabel(page, 'cardbill').click();
    assert.ok(await page.locator('[data-testid=form-category] input:checked').evaluate((i) => i.value === 'HDFC'));
    await kindLabel(page, 'earning').click();
    assert.ok(await page.locator('[data-testid=form-category] input:checked').evaluate((i) => i.value === 'Salary'));
    await context.close();
  });

  test('a removed card stays as an extra pill when editing', async () => {
    const entries = [e('a1', 'spend', 'Food', 60000, '2026-12-10', { paidWith: 'Old' })];
    const { context, page } = await open('#/edit/a1', { entries });
    assert.ok(await tid(page, 'paidwith-2').isChecked());
    assert.equal(await page.locator('label:has([data-testid=paidwith-2])').innerText(), 'Old');
    await context.close();
  });

  test('card bill row label and card names render as text', async () => {
    const evil = '<img src=x onerror=window.__x=1>';
    const entries = [
      e('a1', 'cardbill', 'HDFC', 10000, '2026-12-10'),
      e('a2', 'spend', 'Food', 5000, '2026-12-10', { paidWith: evil }),
    ];
    const { context, page } = await open('#/day/2026-12-10', { entries, cards: ['HDFC', evil] });
    const rows = await tid(page, 'entry-row').allInnerTexts();
    assert.ok(rows.some((r) => r.includes('Card bill · HDFC')), rows.join('|'));
    assert.equal(await tid(page, 'row-card').innerText(), evil);
    assert.equal(await page.evaluate(() => window.__x), undefined);
    await context.close();
  });

  test('with no cards Card bill shows a notice and Save is disabled', async () => {
    const { context, page } = await open('#/add?date=2026-12-10', { cards: [] });
    await kindLabel(page, 'cardbill').click();
    assert.equal(await tid(page, 'form-no-cards').innerText(), 'Add a card in Settings first');
    assert.ok(await tid(page, 'form-save').isDisabled());
    assert.ok(Number(await tid(page, 'form-save').evaluate((b) => getComputedStyle(b).opacity)) < 1);
    await kindLabel(page, 'spend').click();
    assert.ok(await tid(page, 'form-save').isEnabled());
    assert.ok(await tid(page, 'form-no-cards').isHidden());
    await context.close();
  });

  test('tap targets: paid-with pills and sixth kind cell are at least 44px', async () => {
    const { context, page } = await open('#/add?date=2026-12-10');
    for (const sel of ['label:has([data-testid=paidwith-account]) span', 'label:has([data-testid=paidwith-0]) span', 'label:has([data-testid=form-kind-cardbill]) span']) {
      const box = await page.locator(sel).boundingBox();
      assert.ok(box.height >= 44 && box.width >= 44, `${sel} ${JSON.stringify(box)}`);
    }
    await context.close();
  });

  test('card bill tint colours', async () => {
    for (const [scheme, hex] of [['light', 'rgb(88, 86, 214)'], ['dark', 'rgb(125, 122, 255)']]) {
      const { context, page } = await open('#/add?kind=cardbill&date=2026-12-10', { colorScheme: scheme });
      assert.equal(await page.locator('label:has([data-testid=form-kind-cardbill]) span').evaluate((s) => getComputedStyle(s).color), hex);
      await context.close();
    }
  });

  test('hostile card name renders as text in chips and pills, no img in form', async () => {
    const evil = '<img src=x onerror=window.__x=1>';
    const { context, page } = await open('#/add?date=2026-12-10', { cards: [evil] });
    assert.equal(await page.locator('[data-testid=form-paidwith] .chip').nth(1).innerText(), evil);
    await kindLabel(page, 'cardbill').click();
    assert.deepEqual(await page.locator('[data-testid=form-category] .chip').allInnerTexts(), [evil]);
    assert.equal(await page.locator('form img').count(), 0);
    assert.equal(await page.evaluate(() => window.__x), undefined);
    await context.close();
  });

  test('switching to Card bill picks the first card even when one shares the spend category name', async () => {
    const { context, page } = await open('#/add?date=2026-12-10', { cards: ['HDFC', 'Food'] });
    await page.getByTestId('form-category').getByText('Food', { exact: true }).click();
    await kindLabel(page, 'cardbill').click();
    assert.ok(await page.locator('[data-testid=form-category] input:checked').evaluate((i) => i.value === 'HDFC'));
    await context.close();
  });

  test('editing a card bill whose card was removed keeps Save enabled and the category', async () => {
    for (const cards of [['Amex'], []]) {
      const entries = [e('a1', 'cardbill', 'Gone', 10000, '2026-12-10')];
      const { context, page } = await open('#/edit/a1?from=day', { entries, cards });
      assert.ok(await tid(page, 'form-save').isEnabled());
      assert.ok(await page.locator('[data-testid=form-category] input:checked').evaluate((i) => i.value === 'Gone'));
      await tid(page, 'form-save').click();
      await page.waitForFunction(() => location.hash === '#/day/2026-12-10');
      assert.equal((await stored(page)).entries[0].category, 'Gone');
      await context.close();
    }
  });

  test('screenshots', async () => {
    for (const scheme of ['light', 'dark']) {
      let { context, page } = await open('#/add?date=2026-12-10', { colorScheme: scheme });
      await page.locator('label:has([data-testid=paidwith-0])').click();
      await page.screenshot({ path: `test-results/form-spend-${scheme}.png` });
      await context.close();
      ({ context, page } = await open('#/add?kind=cardbill&card=Amex&amount=50000&date=2026-12-10', { colorScheme: scheme }));
      await page.screenshot({ path: `test-results/form-cardbill-${scheme}.png` });
      await context.close();
    }
  });
});
