import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function listedAssets() {
  const src = readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const m = src.match(/const ASSETS = (\[[\s\S]*?\]);/);
  assert.ok(m, 'sw.js must define `const ASSETS = [...]`');
  return JSON.parse(m[1].replace(/'/g, '"').replace(/,\s*\]/, ']'));
}

function walk(dir, ext) {
  return readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) => {
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) return walk(rel, ext);
    return !ext || rel.endsWith(ext) ? [rel] : [];
  });
}

test('sw.js ASSETS lists every app file, all relative and existing', () => {
  const assets = listedAssets();
  assert.equal(assets[0], './');
  assert.equal(assets[1], './index.html');
  for (const a of assets) {
    assert.ok(!a.startsWith('/'), `ASSETS entry must be relative: ${a}`);
    if (a !== './') assert.ok(existsSync(path.join(ROOT, a)), `ASSETS lists a file that does not exist: ${a}`);
  }
  assert.equal(new Set(assets).size, assets.length, 'ASSETS has duplicate entries');

  const expected = [
    './index.html', './styles.css', './manifest.webmanifest',
    ...walk('src', '.js').map((f) => `./${f}`),
    ...walk('icons').map((f) => `./${f}`),
  ];
  for (const f of expected) assert.ok(assets.includes(f), `sw.js ASSETS is missing ${f}`);
  const extra = assets.filter((a) => a !== './' && !expected.includes(a));
  assert.deepEqual(extra, [], `sw.js ASSETS lists unexpected file(s): ${extra.join(', ')}`);
});

test('manifest is valid and relative', () => {
  const m = JSON.parse(readFileSync(path.join(ROOT, 'manifest.webmanifest'), 'utf8'));
  assert.equal(m.name, 'Expenses');
  assert.equal(m.short_name, 'Expenses');
  assert.equal(m.start_url, './');
  assert.equal(m.scope, './');
  assert.equal(m.display, 'standalone');
  for (const i of m.icons) assert.ok(existsSync(path.join(ROOT, i.src)), `missing icon ${i.src}`);
});

test('sw.js precaches with cache:reload so the HTTP cache cannot fill a new cache with stale files', () => {
  const src = readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  assert.match(src, /new Request\([^)]*cache:\s*'reload'/);
  assert.doesNotMatch(src, /addAll\(ASSETS\)/);
});

test('sw.js CACHE name is well-formed (bump the number when app files change)', () => {
  const src = readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const m = src.match(/const CACHE = '([^']*)';/);
  assert.ok(m, 'sw.js must define `const CACHE = \'...\'`');
  assert.match(m[1], /^expenses-v\d+$/);
});
