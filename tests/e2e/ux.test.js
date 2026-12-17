import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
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
  e('a', '2026-12-03', 'spend', 'Food', 30000, { avoidable: true, note: 'lunch' }),
  e('b', '2026-12-03', 'earning', 'Salary', 8500000),
  e('c', '2026-12-02', 'spend', 'Travel', 12050),
  e('d', '2026-12-05', 'investment', 'Stocks', 200000),
  e('f', '2026-12-06', 'earning', 'Freelance', 500000),
  // Tiny spend next to a huge one: its bar share rounds to 0%.
  e('g', '2026-12-07', 'spend', 'Shopping', 100),
  e('h', '2026-12-08', 'spend', 'Bills', 5000000),
];

describe('UX polish', () => {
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

  async function open(hash = '#/month/2026-12', { entries = ENTRIES, scheme = 'light' } = {}) {
    const context = await browser.newContext({ ...devices['iPhone 13'], timezoneId: 'Asia/Kolkata', colorScheme: scheme });
    await context.addInitScript(([en, cat]) => {
      if (!localStorage.getItem('expenses.v1')) {
        localStorage.setItem('expenses.v1', JSON.stringify({ version: 1, entries: en, categories: cat }));
      }
    }, [entries, CATS]);
    const page = await context.newPage();
    await page.goto(server.url + hash);
    return { context, page };
  }
  const tid = (page, id) => page.getByTestId(id);
  const kindLabel = (page, k) => page.locator(`label:has([data-testid=form-kind-${k}])`);
  const color = (loc) => loc.evaluate((el) => getComputedStyle(el).color);
  const rgb = (hex) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;
  async function waitHash(page, re) {
    await page.waitForFunction((s) => new RegExp(s).test(location.hash), re.source);
  }

  test('1 kind and category are visible-labelled radio groups, tappable without force, arrow keys work', async () => {
    const { context, page } = await open('#/add?date=2026-12-10');
    for (const k of ['spend', 'earning', 'investment', 'saving', 'khairat']) {
      assert.equal(await tid(page, `form-kind-${k}`).getAttribute('type'), 'radio');
    }
    const groups = page.getByRole('radiogroup');
    assert.equal(await groups.count(), 2);
    for (const name of ['Kind', 'Category']) {
      const g = page.getByRole('radiogroup', { name });
      assert.equal(await g.count(), 1, name);
    }
    assert.ok(await page.getByText('Kind', { exact: true }).isVisible());
    await kindLabel(page, 'earning').click();
    assert.ok(await tid(page, 'form-kind-earning').isChecked());
    await page.getByTestId('form-category').getByText('Freelance', { exact: true }).click();
    assert.ok(await page.getByRole('radio', { name: 'Freelance' }).isChecked());
    // Arrow keys move the selection within the group.
    await tid(page, 'form-kind-earning').focus();
    await page.keyboard.press('ArrowRight');
    assert.ok(await tid(page, 'form-kind-investment').isChecked());
    // Focus ring on the visible segment.
    const outline = await kindLabel(page, 'investment').locator('span').evaluate((el) => getComputedStyle(el).outlineStyle);
    assert.notEqual(outline, 'none');
    await context.close();
  });

  test('1 selected kind segment is tinted by kind', async () => {
    const { context, page } = await open('#/add?date=2026-12-10');
    const span = (k) => kindLabel(page, k).locator('span');
    await kindLabel(page, 'earning').click();
    assert.equal(await color(span('earning')), rgb('#1a7f37'));
    await kindLabel(page, 'investment').click();
    assert.equal(await color(span('investment')), rgb('#8e44ad'));
    await kindLabel(page, 'spend').click();
    const text = await page.evaluate(() => getComputedStyle(document.body).color);
    assert.equal(await color(span('spend')), text);
    await context.close();
  });

  test('1 earning tint in dark mode keeps the bright green', async () => {
    const { context, page } = await open('#/add?date=2026-12-10', { scheme: 'dark' });
    await kindLabel(page, 'earning').click();
    assert.equal(await color(kindLabel(page, 'earning').locator('span')), rgb('#34c759'));
    await context.close();
  });

  test('1 light mode: earning text and ring are accessible on white', async () => {
    const { context, page } = await open('#/add?date=2026-12-10');
    await kindLabel(page, 'earning').click();
    const r = await kindLabel(page, 'earning').locator('span').evaluate((el) => {
      const lum = ([r, g, b]) => [r, g, b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
      const cs = getComputedStyle(el);
      const text = cs.color.match(/\d+/g).slice(0, 3).map(Number);
      const ring = cs.boxShadow.match(/rgb\((\d+), (\d+), (\d+)\)[^,]*inset|inset[^,]*rgb\((\d+), (\d+), (\d+)\)/);
      const ringRgb = ring ? ring.slice(1, 7).filter(Boolean).map(Number) : null;
      const white = lum([255, 255, 255]);
      const c = (rgbv) => (white + 0.05) / (lum(rgbv) + 0.05);
      return { text: c(text), ring: ringRgb ? c(ringRgb) : null, bg: cs.backgroundColor };
    });
    assert.equal(r.bg, 'rgb(255, 255, 255)');
    assert.ok(r.text >= 4.5, `text ${r.text}`);
    assert.ok(r.ring !== null, 'ring inset box-shadow with an rgb colour not found');
    assert.ok(r.ring >= 3, `ring ${r.ring}`);
    await context.close();
  });

  test('2 amount field has a non-editable rupee prefix, placeholder 0', async () => {
    const { context, page } = await open('#/add?date=2026-12-10');
    const prefix = page.getByTestId('form-amount-prefix');
    assert.equal((await prefix.innerText()).trim(), '₹');
    assert.equal(await tid(page, 'form-amount').getAttribute('placeholder'), '0');
    const [p, i] = await Promise.all([prefix.boundingBox(), tid(page, 'form-amount').boundingBox()]);
    assert.ok(p.x + p.width <= i.x + 1, 'prefix sits left of the input');
    assert.ok(Math.abs((p.y + p.height / 2) - (i.y + i.height / 2)) <= 3, 'vertically aligned');
    const fs = await tid(page, 'form-amount').evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    assert.ok(fs >= 24);
    await context.close();
  });

  test('3 save and delete show a status toast that fades and clears the Add bar', async () => {
    const { context, page } = await open('#/month/2026-12');
    await tid(page, 'add-button').click();
    await tid(page, 'form-amount').fill('50');
    await tid(page, 'form-save').click();
    const toast = tid(page, 'toast');
    await toast.waitFor();
    assert.equal(await toast.getAttribute('role'), 'status');
    await page.waitForFunction(() => document.querySelector('[data-testid=toast]')?.textContent === 'Saved');
    const [t, f, vp] = await Promise.all([toast.boundingBox(), tid(page, 'add-button').boundingBox(), page.viewportSize()]);
    assert.ok(t.y + t.height <= vp.height - 8, 'above the bottom edge');
    const overlap = t.x < f.x + f.width && t.x + t.width > f.x && t.y < f.y + f.height && t.y + t.height > f.y;
    assert.ok(!overlap, 'toast does not cover the Add bar');
    await page.waitForFunction(() => !document.querySelector('[data-testid=toast]'), null, { timeout: 4000 });
    // Delete.
    page.on('dialog', (d) => d.accept());
    await tid(page, 'entry-row').first().click();
    await tid(page, 'form-delete').click();
    await tid(page, 'toast').waitFor();
    await page.waitForFunction(() => document.querySelector('[data-testid=toast]')?.textContent === 'Deleted');
    await context.close();
  });

  test('4 empty month and empty day show friendly cards', async () => {
    const { context, page } = await open('#/month/2026-01');
    assert.equal((await tid(page, 'empty-month').innerText()).trim(), 'No entries this month yet. Tap Add to add one.');
    await page.goto(server.url + '#/day/2026-01-15');
    assert.equal((await tid(page, 'empty-day').innerText()).trim(), 'Nothing logged on this day.');
    await page.goto(server.url + '#/day/2026-12-03');
    assert.equal(await tid(page, 'empty-day').count(), 0);
    await page.goto(server.url + '#/month/2026-12');
    assert.equal(await tid(page, 'empty-month').count(), 0);
    await context.close();
  });

  test('5 month: jump-to-day button opens date input and navigates', async () => {
    const { context, page } = await open('#/month/2026-12');
    const jump = tid(page, 'month-jump');
    const box = await jump.boundingBox();
    assert.ok(box.width >= 44 && box.height >= 44);
    assert.equal(await tid(page, 'month-day-picker').getAttribute('type'), 'date');
    assert.match((await jump.getAttribute('aria-label')) || (await tid(page, 'month-day-picker').getAttribute('aria-label')) || '', /Go to a day/);
    await tid(page, 'month-day-picker').fill('2026-11-15');
    await waitHash(page, /#\/day\/2026-11-15/);
    assert.equal(await tid(page, 'day-title').innerText(), 'Sun 15 Nov');
    await context.close();
  });

  test('5 month: day heading total only when spent > 0; tiny bars stay visible; the Add bar never covers the last row', async () => {
    const { context, page } = await open('#/month/2026-12');
    const group = (d) => page.locator(`[data-testid=day-group][data-date="${d}"]`);
    // 6 Dec has only an earning: heading has no amount.
    assert.equal(await group('2026-12-06').locator('.day-head > span').count(), 1);
    assert.equal(await group('2026-12-03').locator('.day-head > span').count(), 2);
    const w = await page.locator('[data-testid=cat-row][data-category=Shopping] .bar-fill').boundingBox();
    assert.ok(w.width >= 4, `bar width ${w.width}`);
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const last = await tid(page, 'entry-row').last().boundingBox();
    const fab = await tid(page, 'add-button').boundingBox();
    assert.ok(last.y + last.height <= fab.y, `last row bottom ${last.y + last.height} vs Add bar top ${fab.y}`);
    await context.close();
  });

  test('6 day header is one row with a month link underneath and a calendar button', async () => {
    const { context, page } = await open('#/day/2026-12-03');
    const [prev, title, next] = await Promise.all(['day-prev', 'day-title', 'day-next'].map((i) => tid(page, i).boundingBox()));
    const mid = (b) => b.y + b.height / 2;
    assert.ok(Math.abs(mid(prev) - mid(title)) < 30 && Math.abs(mid(next) - mid(title)) < 30, 'same row');
    const vp = page.viewportSize();
    assert.ok(Math.abs(title.x + title.width / 2 - vp.width / 2) <= 4, `title centre ${title.x + title.width / 2} vs ${vp.width / 2}`);
    const link = tid(page, 'day-back');
    assert.equal((await link.innerText()).trim(), 'December 2026');
    const lb = await link.boundingBox();
    assert.ok(lb.y >= title.y + title.height - 2, 'link below the title');
    assert.equal(await page.getByText('Jump to date').count(), 0);
    const jump = await tid(page, 'day-jump').boundingBox();
    assert.ok(jump.width >= 44 && jump.height >= 44);
    await tid(page, 'day-picker').fill('2026-11-15');
    await waitHash(page, /#\/day\/2026-11-15/);
    await link.click();
    await waitHash(page, /#\/month\/2026-11/);
    await context.close();
  });

  test('6 first row of the day list has no top border', async () => {
    const { context, page } = await open('#/day/2026-12-03');
    const top = (i) => tid(page, 'entry-row').nth(i).evaluate((el) => getComputedStyle(el).borderTopWidth);
    assert.equal(await top(0), '0px');
    assert.equal(await top(1), '1px');
    await context.close();
  });

  test('7 settings Back returns to the month last viewed', async () => {
    const { context, page } = await open('#/month/2026-10');
    await tid(page, 'settings-link').click();
    await tid(page, 'back-link').click();
    await waitHash(page, /#\/month\/2026-10/);
    assert.equal(await tid(page, 'month-title').innerText(), 'October 2026');
    // Default: current month.
    const fresh = await open('#/settings');
    await fresh.page.getByTestId('back-link').click();
    await fresh.page.waitForSelector('[data-testid=month-title]');
    await fresh.context.close();
    await context.close();
  });

  test('7 settings Back ignores fallback routes', async () => {
    const { context, page } = await open('#/month/2025-01');
    await page.goto(server.url + '#/day/garbage');
    await page.waitForSelector('[data-testid=month-title]');
    await tid(page, 'settings-link').click();
    await tid(page, 'back-link').click();
    await waitHash(page, /#\/month\/2025-01/);
    assert.equal(await tid(page, 'month-title').innerText(), 'January 2025');
    await context.close();
  });

  async function checkTargets(page, label) {
    const bad = await page.evaluate(() => {
      const out = [];
      const sel = 'a, button, label.chip, .segmented label, .segmented span, .switch-row, .jump';
      for (const el of document.querySelectorAll(sel)) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) continue;
        const icon = el.matches('.nav, .jump') && !el.classList.contains('text');
        if (r.height < 44 - 0.5 || (icon && r.width < 44 - 0.5)) out.push(`${el.tagName}.${el.className} ${el.textContent.trim().slice(0, 20)} ${r.width}x${r.height}`);
      }
      return out;
    });
    assert.deepEqual(bad, [], label);
  }

  test('8 every tap target is at least 44px', async () => {
    const { context, page } = await open('#/month/2026-12');
    await checkTargets(page, 'month');
    await page.goto(server.url + '#/day/2026-12-03');
    await checkTargets(page, 'day');
    await page.goto(server.url + '#/add?date=2026-12-10');
    await checkTargets(page, 'add form');
    await tid(page, 'form-kind-earning').evaluate((el) => el.closest('label').click());
    await checkTargets(page, 'add form earning');
    await page.goto(server.url + '#/edit/a');
    await checkTargets(page, 'edit form');
    await page.goto(server.url + '#/settings');
    await checkTargets(page, 'settings');
    await context.close();
  });

  test('9 dark mode: text is readable on cards, selection is obvious', async () => {
    const { context, page } = await open('#/month/2026-12', { scheme: 'dark' });
    const contrast = (loc) => loc.evaluate((el) => {
      const parse = (s) => s.match(/[\d.]+/g).map(Number);
      const lum = ([r, g, b]) => [r, g, b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
      let bg = el;
      let b = [0, 0, 0, 0];
      while (bg) { b = parse(getComputedStyle(bg).backgroundColor); if (b.length < 4 || b[3] > 0.5) break; bg = bg.parentElement; }
      const a = lum(parse(getComputedStyle(el).color)); const c = lum(b);
      return (Math.max(a, c) + 0.05) / (Math.min(a, c) + 0.05);
    });
    for (const sel of ['.row .cat', '.tile .value', '.tile .label', '.day-head', '.cat-head span']) {
      assert.ok(await contrast(page.locator(sel).first()) >= 4.5, sel);
    }
    await page.goto(server.url + '#/add?date=2026-12-10');
    await kindLabel(page, 'earning').click();
    const sel = kindLabel(page, 'earning').locator('span');
    assert.ok(await contrast(sel) >= 3, 'selected segment text');
    // Selected vs unselected segment must differ visibly (ring or fill).
    const style = (el) => el.evaluate((n) => { const s = getComputedStyle(n); return s.backgroundColor + '|' + s.boxShadow; });
    assert.notEqual(await style(sel), await style(kindLabel(page, 'spend').locator('span')));
    const chip = page.getByTestId('form-category').locator('label').first().locator('span');
    assert.ok(await contrast(chip) >= 4.5, 'selected chip');
    assert.ok(await contrast(page.getByTestId('form-category').locator('label').nth(1).locator('span')) >= 4.5, 'unselected chip');
    await context.close();
  });

  test('screenshots', async () => {
    const shot = async (page, name) => page.screenshot({ path: `test-results/ux-${name}.png`, fullPage: true });
    let { context, page } = await open('#/month/2026-12');
    await shot(page, 'month-light');
    await context.close();
    ({ context, page } = await open('#/month/2026-12', { scheme: 'dark' }));
    await shot(page, 'month-dark');
    await context.close();
    ({ context, page } = await open('#/day/2026-12-03'));
    await shot(page, 'day');
    await context.close();
    ({ context, page } = await open('#/add?date=2026-12-10'));
    await shot(page, 'form-spend');
    await kindLabel(page, 'earning').click();
    await shot(page, 'form-earning');
    await kindLabel(page, 'investment').click();
    await shot(page, 'form-investment');
    await context.close();
    ({ context, page } = await open('#/add?date=2026-12-10', { scheme: 'dark' }));
    await kindLabel(page, 'earning').click();
    await shot(page, 'form-earning-dark');
    await context.close();
    ({ context, page } = await open('#/settings'));
    await shot(page, 'settings');
    await context.close();
  });

  test('8 Add bar: text is exactly Add, spans the screen width, >= 44 high', async () => {
    const { context, page } = await open('#/month/2026-12');
    const btn = tid(page, 'add-button');
    const text = (await btn.innerText()).trim();
    assert.equal(text, 'Add');
    assert.ok(!text.includes('+'));
    const [b, vp] = await Promise.all([btn.boundingBox(), page.viewportSize()]);
    assert.ok(b.x <= 24, `left ${b.x}`);
    assert.ok(vp.width - (b.x + b.width) <= 24, `right gap ${vp.width - (b.x + b.width)}`);
    assert.ok(b.height >= 44, `height ${b.height}`);
    assert.ok(b.y + b.height <= vp.height, 'inside viewport');
    await context.close();
  });

  const centred = async (page, tileSel) => {
    const tiles = page.locator(tileSel);
    const n = await tiles.count();
    const res = [];
    for (let i = 0; i < n; i++) {
      res.push(await tiles.nth(i).evaluate((tile) => {
        const t = tile.getBoundingClientRect();
        return ['.label', '.value'].map((s) => {
          const r = document.createRange();
          r.selectNodeContents(tile.querySelector(s));
          const b = r.getBoundingClientRect();
          return Math.abs((b.left + b.right) / 2 - (t.left + t.right) / 2);
        });
      }));
    }
    return res;
  };

  test('9 month tiles: label and value are horizontally centred', async () => {
    const { context, page } = await open('#/month/2026-12');
    const res = await centred(page, '.tiles .tile');
    assert.equal(res.length, 4);
    for (const [l, v] of res) { assert.ok(l <= 2, `label off by ${l}`); assert.ok(v <= 2, `value off by ${v}`); }
    await context.close();
  });

  test('9 day tiles: label and value are horizontally centred', async () => {
    const { context, page } = await open('#/day/2026-12-03');
    const res = await centred(page, '.tiles .tile');
    assert.equal(res.length, 3);
    for (const [l, v] of res) { assert.ok(l <= 2, `label off by ${l}`); assert.ok(v <= 2, `value off by ${v}`); }
    await context.close();
  });

  test('10 huge amount does not overflow its tile on a 320px viewport', async () => {
    const context = await browser.newContext({ ...devices['iPhone SE'], viewport: { width: 320, height: 568 }, timezoneId: 'Asia/Kolkata' });
    const big = [e('z', '2026-12-03', 'spend', 'Food', 1000000050)];
    await context.addInitScript(([en, cat]) => {
      localStorage.setItem('expenses.v1', JSON.stringify({ version: 1, entries: en, categories: cat }));
    }, [big, CATS]);
    const page = await context.newPage();
    await page.goto(server.url + '#/month/2026-12');
    const v = tid(page, 'total-spent');
    assert.equal((await v.innerText()).trim(), '₹1,00,00,000.50');
    const r = await v.evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth, tile: el.parentElement.scrollWidth - el.parentElement.clientWidth }));
    assert.ok(r.sw <= r.cw, `value ${r.sw} > ${r.cw}`);
    assert.ok(r.tile <= 0, 'tile overflow');
    await context.close();
  });
});
