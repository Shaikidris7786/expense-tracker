// Regenerates icons/icon-{180,192,512}.png from icons/icon.svg.
// Run: node tests/e2e/make-icons.js
import { createRequire } from 'node:module';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const ICONS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../icons');
const svg = await readFile(path.join(ICONS, 'icon.svg'), 'utf8');

const browser = await chromium.launch();
for (const size of [180, 192, 512]) {
  const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
  await page.setContent(
    `<style>html,body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`,
  );
  await writeFile(path.join(ICONS, `icon-${size}.png`), await page.screenshot({ type: 'png' }));
  await page.close();
}
await browser.close();
