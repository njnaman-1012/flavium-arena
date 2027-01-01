import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import hosting from '../firebase.json';
import app from '../package.json';

const files = (folder: string): [string, string][] => (existsSync(folder)
  ? readdirSync(folder, { recursive: true, withFileTypes: true }).filter((f) => f.isFile())
    .map((f) => [`${f.parentPath}/${f.name}`, readFileSync(`${f.parentPath}/${f.name}`, 'utf8')])
  : []);

describe('the code', () => {
  test('never turns text into HTML or code', () => {
    const forbidden = /dangerouslySetInnerHTML|innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function|javascript:/;
    for (const [name, text] of files('src')) {
      expect(forbidden.test(text), name).toBe(false);
    }
  });

  test('holds no secret and does not know the real project', () => {
    const secrets = /AIza[\w-]{35}|BEGIN [A-Z ]*PRIVATE KEY|"private_key"|flavium-arena\.(firebaseapp|appspot|web\.app|firebasestorage)|projectId["']?:\s*["'`]flavium-arena/;
    const all = [...files('src'), ...files('public'), ...files('dist')];
    expect(files('dist').length, 'run "npm run build" first').toBeGreaterThan(0);
    for (const [name, text] of all) {
      expect(secrets.test(text), name).toBe(false);
    }
  });

  test('uses exact versions of few packages', () => {
    expect(Object.keys(app.dependencies)).toEqual(['firebase', 'react', 'react-dom']);
    for (const version of Object.values({ ...app.dependencies, ...app.devDependencies })) {
      expect(version).toMatch(/^\d+\.\d+\.\d+$/);
    }
  });
});

describe('the headers', () => {
  const headers = new Map(hosting.hosting.headers[0]!.headers.map((h) => [h.key, h.value]));

  test('allow only our own scripts and, in this stage, only the emulators', () => {
    const policy = new Map(headers.get('Content-Security-Policy')!.split('; ')
      .map((rule) => [rule.split(' ')[0], rule.split(' ').slice(1).join(' ')]));
    expect(policy.get('default-src')).toBe("'none'");
    expect(policy.get('script-src')).toBe("'self'");
    expect(policy.get('style-src')).toBe("'self'");
    expect(policy.get('frame-ancestors')).toBe("'none'");
    expect(policy.get('base-uri')).toBe("'none'");
    expect(policy.get('connect-src')).toBe("'self' http://127.0.0.1:8080 http://127.0.0.1:9099");
    expect(headers.get('Content-Security-Policy')).not.toMatch(/unsafe|\*/);
  });
});
