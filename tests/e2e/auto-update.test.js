import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { startServer } from './server.js';

const { chromium, devices } = createRequire(import.meta.url)('playwright');

// A new service worker taking control fires `controllerchange`; the app must reload
// itself then (never mid-entry), and check for updates whenever it comes to the front.
describe('automatic update', () => {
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

  // Open the app and wait until a service worker controls the page (second load).
  async function openControlled(hash = '') {
    const context = await browser.newContext({ ...devices['iPhone 13'], timezoneId: 'Asia/Kolkata' });
    await context.addInitScript(() => {
      window.__updates = 0;
      const orig = ServiceWorkerRegistration.prototype.update;
      ServiceWorkerRegistration.prototype.update = function () { window.__updates += 1; return orig.call(this); };
    });
    const page = await context.newPage();
    await page.goto(server.url);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.goto(server.url + hash);
    await page.reload();
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await tid(page, hash.startsWith('#/add') ? 'form-save' : 'add-button').waitFor();
    return { context, page };
  }

  const fireControllerChange = (page) => page.evaluate(() => {
    window.__marker = 1;
    navigator.serviceWorker.dispatchEvent(new Event('controllerchange'));
  });

  test('a new version taking control reloads the app and says it was updated', async () => {
    const { context, page } = await openControlled();
    await Promise.all([page.waitForEvent('load'), fireControllerChange(page)]);
    assert.equal(await page.evaluate(() => window.__marker), undefined, 'page reloaded');
    await assert.doesNotReject(tid(page, 'toast').filter({ hasText: 'App updated' }).waitFor({ timeout: 3000 }));
    await context.close();
  });

  test('never reloads while an entry is being typed; reloads once the user leaves the form', async () => {
    const { context, page } = await openControlled('#/add');
    await tid(page, 'form-amount').fill('250');
    await fireControllerChange(page);
    await page.waitForTimeout(500);
    assert.equal(await page.evaluate(() => window.__marker), 1, 'no reload on the form');
    assert.equal(await tid(page, 'form-amount').inputValue(), '250');
    await Promise.all([page.waitForEvent('load'), page.evaluate(() => { location.hash = '#/'; })]);
    assert.equal(await page.evaluate(() => window.__marker), undefined, 'reloaded after leaving the form');
    await context.close();
  });

  test('the very first install does not reload the page', async () => {
    const context = await browser.newContext({ ...devices['iPhone 13'], timezoneId: 'Asia/Kolkata' });
    const page = await context.newPage();
    await page.goto(server.url);
    await tid(page, 'add-button').waitFor();
    await page.evaluate(() => { window.__marker = 1; });
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.waitForTimeout(500);
    assert.equal(await page.evaluate(() => window.__marker), 1);
    await context.close();
  });

  test('coming back to the app checks for an update', async () => {
    const { context, page } = await openControlled();
    const before = await page.evaluate(() => window.__updates);
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.waitForFunction((n) => window.__updates > n, before);
    await context.close();
  });
});
