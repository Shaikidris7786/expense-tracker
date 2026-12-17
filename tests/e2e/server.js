import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PREFIX = '/expense-tracker/';
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

export function startServer(port = 0) {
  const server = http.createServer(async (req, res) => {
    const send = (code, body, type = 'text/plain; charset=utf-8') => {
      res.writeHead(code, { 'Content-Type': type });
      res.end(body);
    };
    try {
      const { pathname } = new URL(req.url, 'http://localhost');
      if (!pathname.startsWith(PREFIX)) return send(404, 'Not found');
      const rel = decodeURIComponent(pathname.slice(PREFIX.length)) || 'index.html';
      const file = path.resolve(ROOT, rel.endsWith('/') ? rel + 'index.html' : rel);
      if (file !== ROOT && !file.startsWith(ROOT + path.sep)) return send(404, 'Not found');
      if (file.startsWith(path.join(ROOT, '.git') + path.sep) || file.startsWith(path.join(ROOT, '.superpowers'))) {
        return send(404, 'Not found');
      }
      const body = await readFile(file);
      send(200, body, TYPES[path.extname(file)] || 'application/octet-stream');
    } catch {
      send(404, 'Not found');
    }
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      resolve({
        url: `http://127.0.0.1:${server.address().port}${PREFIX}`,
        close: () => new Promise((r) => { server.close(() => r()); server.closeAllConnections?.(); }),
      });
    });
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { url } = await startServer(8080);
  console.log(`Serving ${url}`);
}
