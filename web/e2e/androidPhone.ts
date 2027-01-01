import { execFileSync } from 'node:child_process';

// The real Android app on the Android emulator, used as a person would: by what is on its screen.
// It needs a debug build in which firebase_emulator_host is 127.0.0.1 and seed_dev_data is
// false. The tests empty the data of the app on that emulator.

const ADB = process.env.ADB ?? 'C:/Android/Sdk/platform-tools/adb.exe';
const APP = 'in.flavium.arena';
const PORTS = ['8080', '9099'];

// "-e": only an emulator, never a phone that happens to be connected.
const adb = (...args: string[]) => execFileSync(ADB, ['-e', ...args], { maxBuffer: 64 << 20 });
export const shell = (command: string): string => adb('shell', command).toString();
export const picture = (): Buffer => adb('exec-out', 'screencap', '-p');
export const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const plain = (text: string) => text.replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
  .replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&apos;', "'")
  .replaceAll('&amp;', '&');

interface Part { text: string; id: string; x: number; y: number }

/** Everything of the app that is on the screen. */
export async function parts(): Promise<Part[]> {
  for (let tries = 0; tries < 12; tries++) {
    const xml = shell('uiautomator dump /sdcard/screen.xml >/dev/null 2>&1; cat /sdcard/screen.xml; rm -f /sdcard/screen.xml');
    const found = [...xml.matchAll(/<node [^>]*>/g)].map(([node]) => node)
      .filter((node) => node.includes(`package="${APP}"`)).map((node) => {
        const [x1, y1, x2, y2] = /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(node)!.slice(1).map(Number) as [number, number, number, number];
        return {
          text: plain(/ text=(?:"([^"]*)"|'([^']*)')/.exec(node)?.slice(1).join('') ?? ''),
          id: / resource-id="[^"]*\/([^"]*)"/.exec(node)?.[1] ?? '', x: (x1 + x2) / 2, y: (y1 + y2) / 2,
        };
      });
    if (found.length > 0) {
      return found;
    }
    await wait(400);
  }
  throw new Error('The Android app shows nothing.');
}

export const words = async (): Promise<string> => (await parts()).map(({ text }) => text).filter(Boolean).join('\n');

const fits = (what: string | RegExp) => ({ text, id }: Part) =>
  (typeof what === 'string' ? text === what || id === what : what.test(text));

/** Waits until something is there: a text, the id of a part, or a pattern. */
export async function see(what: string | RegExp, seconds = 25): Promise<Part> {
  const end = Date.now() + seconds * 1000;
  for (;;) {
    const found = (await parts()).filter(fits(what));
    if (found.length > 0) {
      // Words of the bottom bar are also headings: the lowest one is the tab.
      return typeof what === 'string' && ['Home', 'Discover', 'Matches', 'More'].includes(what) ? found.at(-1)! : found[0]!;
    }
    if (Date.now() > end) {
      throw new Error(`Android does not show ${what}. It shows:\n${await words()}`);
    }
    await wait(400);
  }
}

export async function gone(what: string | RegExp, seconds = 25): Promise<void> {
  const end = Date.now() + seconds * 1000;
  while ((await parts()).some(fits(what))) {
    if (Date.now() > end) {
      throw new Error(`Android still shows ${what}.`);
    }
    await wait(400);
  }
}

export async function tap(what: string | RegExp): Promise<void> {
  const { x, y } = await see(what);
  shell(`input tap ${Math.round(x)} ${Math.round(y)}`);
  await wait(700);
}

/** The same on a screen of normal size, where it may be further down. */
export async function scrollAndTap(what: string): Promise<void> {
  for (let tries = 0; tries < 6 && !(await parts()).some(fits(what)); tries++) {
    shell('input swipe 540 1700 540 900 300');
    await wait(500);
  }
  await tap(what);
}

export async function type(field: string, text: string): Promise<void> {
  await tap(field);
  const old = (await see(field)).text.length;
  shell(`input keyevent KEYCODE_MOVE_END ${'67 '.repeat(old)}; input text '${text.replaceAll(' ', '%s')}'`);
  await wait(300);
}

export const back = async (): Promise<void> => { shell('input keyevent KEYCODE_BACK'); await wait(700); };
/** The screen as it normally is, once it really is. */
export async function normalSize(): Promise<void> {
  shell('wm size reset; wm density reset');
  for (let tries = 0; picture().readUInt32BE(20) > 3000 && tries < 20; tries++) { // the height in a PNG
    await wait(300);
  }
  await wait(1200);
}
export const start = (): void => { shell(`am start -S -W -n ${APP}/.ui.main.MainActivity`); };

/** Internet on or off. The emulators of Firebase are reached through the cable, so that goes too. */
export function online(on: boolean): void {
  for (const port of PORTS) {
    if (on) {
      adb('reverse', `tcp:${port}`, `tcp:${port}`);
    } else {
      adb('reverse', '--remove', `tcp:${port}`);
    }
  }
  shell(on ? 'svc wifi enable; svc data enable' : 'svc wifi disable; svc data disable');
}

/** A new phone: nothing stored, the introduction read, the festival loaded. */
export async function fresh(tall = true): Promise<void> {
  online(true);
  // A very tall screen with small letters shows every line without scrolling.
  shell(tall ? 'wm size 1080x6000; wm density 200' : 'wm size reset; wm density reset');
  shell(`pm clear ${APP}`);
  start();
  await tap('Explore the festival');
}

export async function logIn(card: string, email: string, password: string): Promise<void> {
  await tap('More');
  await tap('Organiser login');
  await tap(card);
  await type('etEmail', email);
  await type('etPassword', password);
  await back(); // the keyboard
  await tap('btnLogin');
}
