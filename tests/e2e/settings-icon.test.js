import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { startServer } from './server.js';

const { chromium, devices } = createRequire(import.meta.url)('playwright');

// iOS Safari gives <input type=date> an intrinsic minimum width, so the invisible
// calendar input could spill over the Settings gear and steal its taps.
describe('settings icon', () => {
  let server, browser;
  before(async () => { server = await startServer(); browser = await chromium.launch(); });
  after(async () => { await browser.close(); await server.close(); });

  async function open(iosWideDateInput) {
    const context = await browser.newContext({ ...devices['iPhone 13'], timezoneId: 'Asia/Kolkata' });
    const page = await context.newPage();
    await page.goto(server.url);
    await page.getByTestId('settings-link').waitFor();
    if (iosWideDateInput) await page.addStyleTag({ content: 'input[type=date]{min-width:220px !important;width:220px !important;}' });
    return { context, page };
  }

  for (const ios of [false, true]) {
    test(`tapping the gear opens Settings${ios ? ' even when the date input is iOS-wide' : ''}`, async () => {
      const { context, page } = await open(ios);
      const box = await page.getByTestId('settings-link').boundingBox();
      const hit = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('[data-testid]')?.dataset.testid,
        [box.x + box.width / 2, box.y + box.height / 2]);
      assert.equal(hit, 'settings-link');
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await page.waitForURL(/#\/settings/);
      await context.close();
    });
  }

  test('the gear is large with a generous tap area, apart from the calendar', async () => {
    const { context, page } = await open(false);
    const gear = await page.getByTestId('settings-link').boundingBox();
    const jump = await page.getByTestId('month-jump').boundingBox();
    assert.ok(gear.width >= 48 && gear.height >= 48, JSON.stringify(gear));
    const icon = await page.getByTestId('settings-link').locator('svg').boundingBox();
    assert.ok(icon && icon.width >= 26, 'gear drawn at least 26px');
    assert.ok(gear.x >= jump.x + jump.width, 'no overlap with the calendar button');
    await context.close();
  });
});
