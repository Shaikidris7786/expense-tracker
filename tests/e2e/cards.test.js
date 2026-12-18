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

  test('editing a card spend with no cards left still shows Paid with, and can switch to Account', async () => {
    const entries = [e('a1', 'spend', 'Food', 60000, '2026-12-10', { paidWith: 'Old' })];
    const { context, page } = await open('#/edit/a1?from=day', { entries, cards: [] });
    assert.ok(await tid(page, 'form-paidwith').isVisible());
    assert.ok(await tid(page, 'paidwith-0').isChecked());
    assert.equal(await page.locator('label:has([data-testid=paidwith-0])').innerText(), 'Old');
    await page.locator('label:has([data-testid=paidwith-account])').click();
    assert.ok(await tid(page, 'form-paidwith').isVisible());
    await page.locator('label:has([data-testid=paidwith-0])').waitFor();
    await tid(page, 'form-save').click();
    await page.waitForURL(/#\/day\//);
    const en = (await stored(page)).entries[0];
    assert.ok(!('paidWith' in en) || !en.paidWith);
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


  // --- Task 5: month Cards card and #/cards screen ---
  const dueFixture = () => [
    e('b1', 'earning', 'Salary', 8000000, '2026-12-01'),
    e('b2', 'spend', 'Food', 600000, '2026-12-05', { paidWith: 'HDFC' }),
    e('b3', 'cardbill', 'HDFC', 400000, '2026-12-20'),
    e('b4', 'investment', 'Other', 1000000, '2026-12-21'),
  ];

  test('month card shows card spends, due and Free; links to the Cards screen', async () => {
    const { context, page } = await open('#/month/2026-12', { cards: ['HDFC'], entries: dueFixture() });
    assert.equal(await tid(page, 'cards-month-spent').innerText(), '₹6,000');
    assert.match(await tid(page, 'cards-total-due').innerText(), /Due ₹2,000/);
    assert.equal(await tid(page, 'total-free').innerText(), '₹65,200');
    assert.equal(await tid(page, 'cards-card').getAttribute('href'), '#/cards?month=2026-12');
    await tid(page, 'cards-card').click();
    await tid(page, 'cards-title').waitFor();
    assert.equal(await tid(page, 'cards-title').innerText(), 'Cards');
    await context.close();
  });

  test('month card is hidden with no cards and no card entries', async () => {
    const { context, page } = await open('#/month/2026-12', { cards: [], entries: [e('b1', 'spend', 'Food', 100, '2026-12-05')] });
    assert.equal(await tid(page, 'cards-card').count(), 0);
    await context.close();
  });

  test('Cards screen shows the HDFC row and Pay bill opens the form prefilled', async () => {
    const { context, page } = await open('#/cards?month=2026-12', { cards: ['HDFC'], entries: dueFixture() });
    const row = page.locator('[data-testid=card-row][data-card=HDFC]');
    assert.match(await row.getByTestId('card-due').innerText(), /Due ₹2,000/);
    assert.match(await row.getByTestId('card-month-spent').innerText(), /₹6,000/);
    assert.match(await tid(page, 'cards-total').innerText(), /₹2,000/);
    assert.equal(await tid(page, 'cards-empty').count(), 0);
    assert.equal(await tid(page, 'back-link').getAttribute('href'), '#/month/2026-12');
    await row.getByTestId('card-pay').click();
    await tid(page, 'form-kind-cardbill').waitFor({ state: 'attached' });
    assert.ok(await tid(page, 'form-kind-cardbill').isChecked());
    assert.ok(await page.locator('[data-testid=form-category] input:checked').evaluate((i) => i.value === 'HDFC'));
    assert.equal(await tid(page, 'form-amount').inputValue(), '2000');
    await context.close();
  });

  test('a later bill makes the month card show Credit in green', async () => {
    const entries = [...dueFixture(), e('b5', 'cardbill', 'HDFC', 300000, '2027-01-05')];
    const { context, page } = await open('#/month/2027-01', { cards: ['HDFC'], entries });
    const due = tid(page, 'cards-total-due');
    assert.match(await due.innerText(), /Credit ₹1,000/);
    assert.equal(await due.evaluate((n) => getComputedStyle(n).color), 'rgb(26, 143, 60)');
    await context.close();
  });

  test('a removed card with entries is listed as removed with no Pay bill', async () => {
    const entries = [e('b1', 'spend', 'Food', 50000, '2026-12-05', { paidWith: 'Old' })];
    const { context, page } = await open('#/cards?month=2026-12', { cards: ['HDFC'], entries });
    const row = page.locator('[data-testid=card-row][data-card=Old]');
    assert.match(await row.innerText(), /Old \(removed\)/);
    assert.equal(await row.getByTestId('card-pay').count(), 0);
    const active = page.locator('[data-testid=card-row][data-card=HDFC]').getByTestId('card-pay');
    assert.equal(await active.count(), 1, 'active card with due 0 still shows Pay bill');
    const href = await active.getAttribute('href');
    assert.ok(href.includes('card=HDFC') && !href.includes('amount='), href);
    await context.close();
  });

  test('Cards screen credit row and total tile show Credit in green', async () => {
    const entries = [...dueFixture(), e('b5', 'cardbill', 'HDFC', 300000, '2027-01-05')];
    const { context, page } = await open('#/cards?month=2027-01', { cards: ['HDFC'], entries });
    const due = page.locator('[data-testid=card-row][data-card=HDFC]').getByTestId('card-due');
    assert.match(await due.innerText(), /Credit ₹1,000/);
    assert.equal(await due.evaluate((n) => getComputedStyle(n).color), 'rgb(26, 143, 60)');
    assert.match(await page.locator('.cards-total-tile').innerText(), /Total credit\s+₹1,000/);
    assert.equal(await tid(page, 'cards-total').evaluate((n) => getComputedStyle(n).color), 'rgb(26, 143, 60)');
    await context.close();
  });

  test('Cards screen empty-state Settings link is at least 44px tall', async () => {
    const { context, page } = await open('#/cards', { cards: [] });
    const box = await tid(page, 'cards-empty').locator('a').boundingBox();
    assert.ok(box.height >= 44, JSON.stringify(box));
    await context.close();
  });

  test('Cards screen empty state links to Settings', async () => {
    const { context, page } = await open('#/cards', { cards: [] });
    assert.equal(await tid(page, 'cards-empty').innerText(), 'No cards yet. Add one in Settings.');
    assert.equal(await tid(page, 'cards-empty').locator('a').getAttribute('href'), '#/settings');
    await context.close();
  });

  test('#/cards?month=constructor falls back to the current month', async () => {
    const { context, page } = await open('#/cards?month=constructor', { cards: ['HDFC'] });
    const ym = await page.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; });
    assert.equal(await tid(page, 'back-link').getAttribute('href'), `#/month/${ym}`);
    await context.close();
  });

  test('hostile card name renders as text on Settings, pills, row tag, Cards screen and month card', async () => {
    const evil = '<img src=x onerror=window.__x=1>';
    const entries = [e('b1', 'spend', 'Food', 50000, '2026-12-05', { paidWith: evil })];
    for (const hash of ['#/settings', '#/add?date=2026-12-10', '#/day/2026-12-05', '#/cards?month=2026-12', '#/month/2026-12']) {
      const { context, page } = await open(hash, { cards: [evil], entries });
      await page.waitForTimeout(150);
      assert.equal(await page.locator('#app img').count(), 0, hash);
      assert.equal(await page.evaluate(() => window.__x), undefined, hash);
      await context.close();
    }
    const { context, page } = await open('#/cards?month=2026-12', { cards: [evil], entries });
    assert.equal(await page.locator('[data-testid=card-row]').first().getAttribute('data-card'), evil);
    assert.ok((await tid(page, 'card-pay').getAttribute('href')).includes(encodeURIComponent(evil)));
    await context.close();
  });

  test('Khairat screen: Give button has a gap above the next card; Balance tile is full width', async () => {
    const entries = [e('k1', 'earning', 'Salary', 8000000, '2026-12-01')];
    const { context, page } = await open('#/khairat', { entries });
    const btn = await tid(page, 'khairat-give').boundingBox();
    const next = await page.locator('[data-testid=khairat-month]').first().boundingBox();
    assert.ok(next.y - (btn.y + btn.height) >= 12, `gap ${next.y - (btn.y + btn.height)}`);
    const tile = await page.locator('.khairat-total-tile').boundingBox();
    const screen = await page.locator('.screen').boundingBox();
    assert.ok(tile.width >= (screen.width - 32) * 0.9, `tile ${tile.width} of ${screen.width - 32}`);
    await context.close();
  });

  test('Cards screen: full-width total tile and gaps between rows', async () => {
    const { context, page } = await open('#/cards?month=2026-12', { cards: ['HDFC', 'Amex'], entries: dueFixture() });
    const tile = await page.locator('.cards-total-tile').boundingBox();
    const screen = await page.locator('.screen').boundingBox();
    assert.ok(tile.width >= (screen.width - 32) * 0.9, `tile ${tile.width}`);
    const rows = page.locator('[data-testid=card-row]');
    const a = await rows.nth(0).boundingBox();
    const b = await rows.nth(1).boundingBox();
    assert.ok(b.y - (a.y + a.height) >= 12);
    assert.ok(a.y - (tile.y + tile.height) >= 8);
    await context.close();
  });

  test('screenshots: month card, Cards screen, Khairat', async () => {
    for (const scheme of ['light', 'dark']) {
      for (const [name, hash, cards] of [['month-cards', '#/month/2026-12', ['HDFC', 'Amex']], ['cards-screen', '#/cards?month=2026-12', ['HDFC', 'Amex']], ['khairat-fixed', '#/khairat', ['HDFC']]]) {
        const { context, page } = await open(hash, { cards, entries: dueFixture(), colorScheme: scheme });
        await page.waitForTimeout(150);
        await page.screenshot({ path: `test-results/${name}-${scheme}.png` });
        await context.close();
      }
    }
  });

  // --- Task 6: Settings Credit cards, import preview, upgrade ---
  const cardItem = (page, name) => page.locator(`[data-testid=cards-settings] .card-item[data-name="${name}"]`);

  test('Settings: add HDFC, duplicate "hdfc" shows an inline alert, Account is reserved', async () => {
    const { context, page } = await open('#/settings', { cards: [] });
    assert.ok(await tid(page, 'cards-settings').getByRole('heading', { name: 'Credit cards' }).isVisible());
    await tid(page, 'card-add').fill('HDFC');
    await tid(page, 'card-add-button').click();
    assert.equal(await page.locator('[data-testid=cards-settings] .card-item').count(), 1);
    assert.deepEqual((await stored(page)).cards, ['HDFC']);
    await tid(page, 'card-add').fill('hdfc');
    await tid(page, 'card-add-button').click();
    assert.equal(await tid(page, 'cards-settings').getByRole('alert').innerText(), 'A card with that name already exists.');
    assert.equal(await tid(page, 'card-add').inputValue(), 'hdfc');
    await tid(page, 'card-add').fill('account');
    await tid(page, 'card-add-button').click();
    assert.equal(await tid(page, 'cards-settings').getByRole('alert').innerText(), 'That name is reserved.');
    assert.deepEqual((await stored(page)).cards, ['HDFC']);
    await context.close();
  });

  test('Settings: rename HDFC to Regalia; the existing card spend tag reads Regalia', async () => {
    const entries = [e('a1', 'spend', 'Food', 200000, '2026-12-10', { paidWith: 'HDFC' })];
    const { context, page } = await open('#/settings', { cards: ['HDFC'], entries });
    page.once('dialog', (d) => d.accept('Regalia'));
    await cardItem(page, 'HDFC').getByTestId('card-rename').click();
    assert.equal(await cardItem(page, 'Regalia').count(), 1);
    const st = await stored(page);
    assert.deepEqual(st.cards, ['Regalia']);
    assert.equal(st.entries[0].paidWith, 'Regalia');
    await page.goto(server.url + '#/day/2026-12-10');
    assert.equal(await tid(page, 'row-card').innerText(), 'Regalia');
    await context.close();
  });

  test('Settings: Remove is disabled while Rs 2,000 is due; after paying it removes the card', async () => {
    const entries = [e('a1', 'spend', 'Food', 200000, '2026-12-10', { paidWith: 'HDFC' })];
    let { context, page } = await open('#/settings', { cards: ['HDFC'], entries });
    const item = cardItem(page, 'HDFC');
    assert.ok(await item.getByTestId('card-remove').isDisabled());
    assert.equal(await item.getByTestId('card-due-note').innerText(), '₹2,000 still due');
    await context.close();
    ({ context, page } = await open('#/settings', { cards: ['HDFC'], entries: [...entries, e('a2', 'cardbill', 'HDFC', 200000, '2026-12-11')] }));
    const paid = cardItem(page, 'HDFC');
    assert.ok(await paid.getByTestId('card-remove').isEnabled());
    assert.equal(await paid.getByTestId('card-due-note').count(), 0);
    page.once('dialog', (d) => d.accept());
    await paid.getByTestId('card-remove').click();
    assert.equal(await page.locator('[data-testid=cards-settings] .card-item').count(), 0);
    const st = await stored(page);
    assert.deepEqual(st.cards, []);
    assert.equal(st.entries.length, 2);
    await context.close();
  });

  test('Settings: a card with a bill in a later month still blocks Remove (all-time due)', async () => {
    const entries = [e('a1', 'spend', 'Food', 200000, '2031-05-10', { paidWith: 'HDFC' })];
    const { context, page } = await open('#/settings', { cards: ['HDFC'], entries });
    assert.ok(await cardItem(page, 'HDFC').getByTestId('card-remove').isDisabled());
    await context.close();
  });

  test('Settings: a credit balance (overpaid) blocks Remove and shows a credit note', async () => {
    const entries = [e('a1', 'cardbill', 'HDFC', 50000, '2026-12-11')];
    const { context, page } = await open('#/settings', { cards: ['HDFC'], entries });
    const item = cardItem(page, 'HDFC');
    assert.ok(await item.getByTestId('card-remove').isDisabled());
    assert.equal(await item.getByTestId('card-due-note').innerText(), 'Credit ₹500');
    assert.ok(await item.getByTestId('card-due-note').evaluate((n) => n.classList.contains('credit')));
    assert.ok(!(await item.innerText()).includes('NaN'));
    await context.close();
  });

  test('Settings: import preview lists new cards and a Card bills total', async () => {
    const { context, page } = await open('#/settings', { cards: ['HDFC'] });
    const csv = 'date,kind,category,amount,avoidable,note,paidWith\n2026-12-05,cardbill,HDFC,1500,,,\n2026-12-06,spend,Food,300,,,Amex\n';
    await tid(page, 'import-text').fill(csv);
    await page.locator('[data-action=preview]').click();
    const text = await tid(page, 'import-preview').innerText();
    assert.match(text, /Card bills ₹1,500/);
    assert.match(text, /New cards: Amex/);
    assert.ok(!text.includes('NaN'), text);
    await context.close();
  });

  test('Settings: hostile card name is text in the Settings list and the alert', async () => {
    const evil = '<img src=x onerror=window.__x=1>';
    const { context, page } = await open('#/settings', { cards: [] });
    await tid(page, 'card-add').fill(evil);
    await tid(page, 'card-add-button').click();
    assert.equal(await cardItem(page, evil).locator('.cat-name').innerText(), evil);
    assert.equal(await page.locator('#app img').count(), 0);
    assert.equal(await page.evaluate(() => window.__x), undefined);
    await context.close();
  });

  test('upgrade: version 2 data keeps totals, shows Credit cards with none, saves as version 3', async () => {
    const v2 = {
      version: 2,
      entries: [
        e('u1', 'earning', 'Salary', 5000000, '2026-12-01'),
        e('u2', 'spend', 'Food', 120000, '2026-12-05'),
        e('u3', 'saving', 'General savings', 500000, '2026-12-07'),
      ],
      categories: cats(),
      khairatExempt: ['Refund'],
      fundTargets: { 'General savings': 1000000 },
    };
    const before = JSON.stringify(v2.entries);
    const context = await browser.newContext({ ...devices['iPhone 13'], timezoneId: 'Asia/Kolkata' });
    await context.addInitScript(([state]) => {
      if (!localStorage.getItem('expenses.v1')) localStorage.setItem('expenses.v1', JSON.stringify(state));
    }, [v2]);
    const page = await context.newPage();
    await page.goto(server.url + '#/month/2026-12');
    assert.equal(await tid(page, 'total-spent').innerText(), '₹1,200');
    assert.equal(await tid(page, 'total-free').innerText(), '₹43,300');
    assert.equal(await tid(page, 'cards-card').count(), 0);
    await page.goto(server.url + '#/settings');
    assert.ok(await tid(page, 'cards-settings').getByRole('heading', { name: 'Credit cards' }).isVisible());
    assert.equal(await page.locator('[data-testid=cards-settings] .card-item').count(), 0);
    await tid(page, 'card-add').fill('HDFC');
    await tid(page, 'card-add-button').click();
    const st = await stored(page);
    assert.equal(st.version, 3);
    assert.deepEqual(st.cards, ['HDFC']);
    assert.equal(JSON.stringify(st.entries), before);
    assert.deepEqual(st.fundTargets, { 'General savings': 1000000 });
    const backup = await page.evaluate(() => localStorage.getItem('expenses.v2-backup'));
    assert.equal(JSON.parse(backup).version, 2);
    await context.close();
  });

  test('tap-target sweep covers the Credit cards rows and add form', async () => {
    const entries = [e('a1', 'spend', 'Food', 200000, '2026-12-10', { paidWith: 'HDFC' })];
    const { context, page } = await open('#/settings', { cards: ['HDFC', 'Amex'], entries });
    const bad = await page.evaluate(() => {
      const out = [];
      for (const el of document.querySelectorAll('[data-testid=cards-settings] :is(a, button, label, input)')) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) continue;
        if (el.matches('input') && parseFloat(getComputedStyle(el).fontSize) < 16) out.push(`font ${el.tagName}`);
        if (r.height < 43.5) out.push(`${el.tagName} ${(el.textContent || '').trim().slice(0, 20)} ${r.width}x${r.height}`);
      }
      return out;
    });
    assert.deepEqual(bad, []);
    assert.ok(await page.locator('[data-testid=cards-settings] .card-item').count() === 2);
    await context.close();
  });

  test('screenshots: Settings Credit cards, light and dark', async () => {
    const entries = [e('a1', 'spend', 'Food', 200000, '2026-12-10', { paidWith: 'HDFC' })];
    for (const scheme of ['light', 'dark']) {
      const { context, page } = await open('#/settings', { cards: ['HDFC', 'Amex'], entries, colorScheme: scheme });
      await tid(page, 'cards-settings').scrollIntoViewIfNeeded();
      await tid(page, 'cards-settings').evaluate((n) => n.scrollIntoView({ block: 'start' }));
      await page.waitForTimeout(150);
      await page.screenshot({ path: `test-results/settings-cards-${scheme}.png` });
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
