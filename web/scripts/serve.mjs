// Shows the finished app on this computer, with the headers and rewrites of firebase.json.
//   npm run build && npm run serve        then open http://127.0.0.1:5000
//
// Why not the Hosting emulator: on Windows it turns the pattern "**" into "\**" and then sends
// none of the headers (firebase-tools 15.33), so the security settings could not be tested.
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, matchesGlob, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const { hosting } = JSON.parse(readFileSync(join(root, 'firebase.json'), 'utf8'));
const folder = join(root, hosting.public);
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8',
};

createServer((request, response) => {
  let path;
  try {
    path = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname);
  } catch {
    response.writeHead(400).end();
    return;
  }
  for (const rule of hosting.headers) {
    if (matchesGlob(path.slice(1) || 'index.html', rule.source.replace(/^\//, ''))) {
      rule.headers.forEach(({ key, value }) => response.setHeader(key, value));
    }
  }
  let file = normalize(join(folder, path));
  if (!file.startsWith(folder + sep) || !existsSync(file) || !statSync(file).isFile()) {
    file = join(folder, hosting.rewrites[0].destination);
  }
  response.setHeader('Content-Type', TYPES[extname(file)] ?? 'application/octet-stream');
  createReadStream(file).pipe(response);
}).listen(5000, '127.0.0.1', () => console.log('http://127.0.0.1:5000'));
