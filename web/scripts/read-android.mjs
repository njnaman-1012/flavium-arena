// Writes down what the Android app shows on every visitor screen, for e2e/android.spec.ts.
//   node scripts/read-android.mjs text      every line of every screen -> e2e/android-screens.json
//   node scripts/read-android.mjs pictures  screenshots -> pictures/android/
// Needs the Firebase emulators, and an Android emulator with a debug build in which
// firebase_emulator_host is 127.0.0.1 and seed_dev_data is false (app/src/debug). It empties
// the data of the app on that Android emulator.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'vite';

const ADB = process.env.ADB ?? 'C:/Android/Sdk/platform-tools/adb.exe';
const APP = 'in.flavium.arena';
const pictures = process.argv[2] === 'pictures';
const only = process.argv[3]; // names with commas, the beginning of one, or nothing for all that are missing
process.env.EMULATED_PROJECT = 'flavium-arena';

const adb = (...args) => execFileSync(ADB, ['-e', ...args], { maxBuffer: 64 << 20 });
const shell = (command) => adb('shell', command).toString();
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const unescape = (text) => text.replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(code))
  .replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&apos;', "'")
  .replaceAll('&amp;', '&');

/** A text with " in it is written between two '. */
const TEXT = / text=(?:"([^"]*)"|'([^']*)')/;

/** Everything with text on the screen: [text, x, y of its middle]. */
async function read() {
  for (let tries = 0; tries < 8; tries++) {
    const xml = shell('uiautomator dump /sdcard/screen.xml >/dev/null 2>&1; cat /sdcard/screen.xml; rm -f /sdcard/screen.xml');
    if (!xml.trimEnd().endsWith('</hierarchy>')) {
      await wait(500);
      continue; // the screen was still moving
    }
    const nodes = [...xml.matchAll(/<node [^>]*>/g)].map(([node]) => node)
      .filter((node) => node.includes(`package="${APP}"`) && TEXT.test(node) && /bounds="\[/.test(node));
    if (nodes.length > 0) {
      return nodes.map((node) => {
        const [x1, y1, x2, y2] = /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(node).slice(1).map(Number);
        return [unescape(TEXT.exec(node).slice(1).join('')), (x1 + x2) / 2, (y1 + y2) / 2];
      }).filter(([text]) => text);
    }
    await wait(500);
  }
  throw new Error('The app shows nothing.');
}

/** Where a button was the last time, by the taps that lead to it: reading a screen is slow. */
const places = new Map();

async function tap(text, way = '') {
  if (places.has(way)) {
    shell(places.get(way));
    await wait(1000);
    return;
  }
  for (let tries = 0; tries < 10; tries++) {
    const found = (await read()).filter(([shown]) => shown === text);
    if (found.length > 0) {
      // Words of the bottom bar are also headings on some tabs: the lowest one is the tab.
      const [, x, y] = ['Discover', 'Matches', 'More'].includes(text) ? found.at(-1) : found[0];
      const press = `input tap ${Math.round(x)} ${Math.round(y)}`;
      if (way && !pictures) {
        places.set(way, press);
      }
      shell(press);
      await wait(700);
      return;
    }
    if (pictures) {
      shell('input swipe 540 1700 540 900 300');
    }
    await wait(500);
  }
  throw new Error(`"${text}" is not on the screen.`);
}

const vite = await createServer({ server: { middlewareMode: true, watch: null }, appType: 'custom' });
const { startFestival } = await vite.ssrLoadModule('/e2e/server.ts');
const { addDemoFestival } = await vite.ssrLoadModule('/tests/demoFestival.ts');
const { SCREENS, lines } = await vite.ssrLoadModule('/e2e/screens.ts');
await startFestival(addDemoFestival);

for (const port of ['8080', '9099']) {
  adb('reverse', `tcp:${port}`, `tcp:${port}`);
}
// A very tall screen with small letters shows every line without scrolling.
shell(pictures ? 'wm size reset; wm density reset' : 'wm size 1080x16000; wm density 200');
shell(`pm clear ${APP}`);
const start = () => shell(`am start -S -W -n ${APP}/.ui.main.MainActivity`);
start();
await wait(3000);
const FILE = 'e2e/android-screens.json';
const result = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : {};
if (!pictures) {
  result.onboarding = lines((await read()).map(([text]) => text).join('\n'));
}
const wanted = ({ name }) => (only ? only.split(',').some((part) => name === part || (!only.includes(',') && name.startsWith(part)))
  : pictures ? !existsSync(`pictures/android/${name}.png`) : !result[name]);
if (pictures) {
  mkdirSync('pictures/android', { recursive: true });
  writeFileSync('pictures/android/onboarding.png', adb('exec-out', 'screencap', '-p'));
}
await tap('Explore the festival');
for (let tries = 0; !(await read()).some(([text]) => text === 'Full medal table' || / medals?$/.test(text)); tries++) {
  if (tries === 30) {
    throw new Error('The festival did not arrive.');
  }
  await wait(1000);
}
for (const { name, taps } of SCREENS.filter(wanted)) {
  const began = Date.now();
  start();
  await wait(800);
  for (const [i, text] of taps.entries()) {
    await tap(text, taps.slice(0, i + 1).join(' > '));
  }
  if (pictures) {
    writeFileSync(`pictures/android/${name}.png`, adb('exec-out', 'screencap', '-p'));
  } else {
    result[name] = lines((await read()).map(([text]) => text).join('\n'));
    writeFileSync(FILE, `${JSON.stringify(result, null, 1)}\n`);
  }
  console.log(name, `${Math.round((Date.now() - began) / 1000)} s`);
}
shell('wm size reset; wm density reset');
await vite.close();
