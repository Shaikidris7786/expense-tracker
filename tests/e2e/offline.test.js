import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { startServer } from './server.js';

const { chromium, devices } = createRequire(import.meta.url)('playwright');

describe('installable and offline', () => {
  let server, browser;
  before(async () => {
    server = await startServer();
    browser = await chromium.launch();
  });
  after(async () => {
    await browser.close();
    await server.close();
  });

  const tid = (page, id) => page.getByTestId(id);

  async function addSpend(page, amount, note) {
    await tid(page, 'add-button').click();
    await tid(page, 'form-amount').fill(amount);
    await tid(page, 'form-note').fill(note);
    await tid(page, 'form-save').click();
    await tid(page, 'entry-row').filter({ hasText: note }).first().waitFor();
  }

  test('manifest loads and the app works offline after the first visit', async () => {
    const context = await browser.newContext({ ...devices['iPhone 13'], timezoneId: 'Asia/Kolkata' });
    const page = await context.newPage();
    const responses = [];
    const failed = [];
    page.on('response', (r) => responses.push({ url: r.url(), status: r.status() }));
    page.on('requestfailed', (r) => failed.push(`${r.url()} ${r.failure()?.errorText}`));

    await page.goto(server.url);
    await tid(page, 'add-button').waitFor();

    // Headless Chromium does not fetch the manifest on its own, so request the linked URL.
    const manifestHref = await page.locator('link[rel=manifest]').getAttribute('href');
    const manifestRes = await page.request.get(new URL(manifestHref, page.url()).href);
    assert.equal(manifestRes.status(), 200, 'manifest.webmanifest should load with 200');
    const manifest = await manifestRes.json();
    const startUrl = new URL(manifest.start_url, `${server.url}manifest.webmanifest`);
    assert.ok(startUrl.pathname.startsWith('/expense-tracker/'), `start_url ${startUrl.pathname}`);
    const touch = await page.locator('link[rel=apple-touch-icon]').getAttribute('href');
    assert.equal(touch, './icons/icon-180.png');
    assert.equal((await page.request.get(new URL(touch, server.url).href)).status(), 200);

    await page.evaluate(() => navigator.serviceWorker.ready);
    if (!(await page.evaluate(() => !!navigator.serviceWorker.controller))) {
      await page.reload();
      await tid(page, 'add-button').waitFor();
    }
    assert.ok(await page.evaluate(() => !!navigator.serviceWorker.controller), 'page should be SW-controlled');

    await addSpend(page, '120', 'online lunch');

    // Everything fetched while online must be 200 and must not have failed.
    const bad = responses.filter((r) => r.status >= 400);
    assert.deepEqual(bad, [], 'no 404s or errors while online');
    assert.deepEqual(failed, [], 'no failed requests while online');

    await context.setOffline(true);
    await page.reload();
    await tid(page, 'add-button').waitFor();
    await tid(page, 'total-spent').waitFor();
    assert.equal(await tid(page, 'total-spent').innerText(), '₹120');

    await addSpend(page, '80', 'offline tea');
    await page.reload();
    await tid(page, 'total-spent').waitFor();
    assert.equal(await tid(page, 'total-spent').innerText(), '₹200');
    await context.close();
  });
});
