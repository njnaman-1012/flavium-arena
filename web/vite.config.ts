import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import app from './package.json' with { type: 'json' };

/** Writes sw.js with the list of all files of this build. */
function serviceWorker(): Plugin {
  return {
    name: 'service-worker',
    apply: 'build',
    generateBundle(_, bundle) {
      const hash = createHash('sha256');
      const files = ['/index.html'];
      for (const [name, item] of Object.entries(bundle)) {
        hash.update(name).update(item.type === 'chunk' ? item.code : item.source);
        if (name !== 'index.html') {
          files.push(`/${name}`);
        }
      }
      for (const entry of readdirSync('public', { recursive: true, withFileTypes: true })) {
        const path = `${entry.parentPath}/${entry.name}`.replaceAll('\\', '/');
        if (entry.isFile() && entry.name !== 'robots.txt') {
          hash.update(path).update(readFileSync(path));
          files.push(path.replace(/^public/, ''));
        }
      }
      const source = readFileSync('src/serviceWorker.js', 'utf8');
      hash.update(source);
      this.emitFile({
        type: 'asset', fileName: 'sw.js',
        source: source.replace('__VERSION__', () => `app-${hash.digest('hex').slice(0, 12)}`)
          .replace('__FILES__', () => JSON.stringify(files.sort())),
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), serviceWorker()],
  define: { __APP_VERSION__: JSON.stringify(app.version) },
  // iOS 16.4 is the oldest version that is supported. Nothing is written into the page itself,
  // so the content policy can forbid scripts and styles there.
  build: { target: 'safari16.4', assetsInlineLimit: 0, modulePreload: { polyfill: false } },
  server: { port: 5173, strictPort: true, fs: { allow: ['.', '../app/src/main/assets'] } },
});
