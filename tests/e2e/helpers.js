import { createRequire } from 'node:module';
import { startServer } from './server.js';

const { chromium, devices } = createRequire(import.meta.url)('playwright');

// Opens the app in an iPhone-13-emulated page. Each call gets its own
// server, browser and (empty-storage) context; close() tears them down.
export async function openApp({ offline = false } = {}) {
  const server = await startServer();
  const browser = await chromium.launch();
  const context = await browser.newContext({ ...devices['iPhone 13'], timezoneId: 'Asia/Kolkata' });
  const page = await context.newPage();
  await page.goto(server.url);
  if (offline) await context.setOffline(true);
  return {
    page, context, browser, server,
    async close() {
      await browser.close();
      await server.close();
    },
  };
}
