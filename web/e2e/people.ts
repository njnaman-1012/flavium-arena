import { expect, type Page } from '@playwright/test';
import { emailOf, PASSWORD, PEOPLE, type Person } from './server';

/** What a person does on the phone to log in and out. */
export async function fillLogin(page: Page, who: Person, password = PASSWORD): Promise<void> {
  await page.goto('/login');
  await page.getByRole('button', { name: `${PEOPLE[who]} Login`, exact: false }).filter({
    has: page.getByText(`${PEOPLE[who]} Login`, { exact: true }) }).click();
  await page.getByLabel('Email').fill(emailOf(who));
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Log in' }).click();
}

export async function logIn(page: Page, who: Person, password = PASSWORD): Promise<void> {
  await fillLogin(page, who, password);
  await expect(page.getByText(`Logged in as ${PEOPLE[who]}`)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('heading', { name: /^Good / })).toBeVisible();
}

export async function logOut(page: Page): Promise<void> {
  await page.goto('/more');
  await page.getByRole('button', { name: 'Log out' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Log out' }).click();
}

/**
 * WebKit for Windows uses a connection again that the emulator has just closed, and then the
 * request fails. Node sends it instead: to the same server, with the same answer. An iPhone has
 * another network library.
 */
export async function steadyNetwork(page: Page): Promise<void> {
  await page.route(/127\.0\.0\.1:(8080|9099)/, async (route) => {
    if (route.request().method() !== 'POST') {
      await route.continue();
      return;
    }
    try {
      await route.fulfill({ response: await route.fetch({ maxRetries: 2, timeout: 20_000 }) });
    } catch {
      await route.abort().catch(() => {}); // offline, or the page was closed
    }
  });
}

/** Everything this site has stored on the phone, as text. */
export const storage = (page: Page) => page.evaluate(async () => {
  const open = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  let text = JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }) + document.cookie;
  for (const { name } of await indexedDB.databases()) {
    const db = await open(indexedDB.open(name!));
    for (const store of db.objectStoreNames) {
      const from = db.transaction(store).objectStore(store);
      text += JSON.stringify([store, await open(from.getAllKeys())]);
      text += JSON.stringify(await open(db.transaction(store).objectStore(store).getAll()));
    }
    db.close();
  }
  return text;
});

/** The text on the screen from top to bottom, with the chosen values and hints of fields. */
export const shown = (page: Page) => page.evaluate(() => {
  const text: string[] = [];
  const read = (element: Element) => {
    if (element.matches('.unseen, script, style, datalist')
      || (element instanceof HTMLDialogElement && !element.open)) {
      return;
    }
    if (element instanceof HTMLInputElement && /checkbox|date|time/.test(element.getAttribute('type') ?? '')) {
      // A switch has no text, and a date is also written as text over its field. WebKit for Windows
      // has no date fields and calls them "text", so the attribute is asked.
    } else if (element instanceof HTMLInputElement) {
      text.push(element.value || element.placeholder);
    } else if (element instanceof HTMLTextAreaElement) {
      text.push(element.value || element.placeholder);
    } else if (element instanceof HTMLSelectElement) {
      text.push(element.selectedOptions[0]?.text ?? '');
    } else if (element.children.length === 0) {
      text.push((element as HTMLElement).innerText ?? '');
    } else {
      for (const node of element.childNodes) {
        if (node instanceof Element) {
          read(node);
        } else {
          text.push(node.textContent ?? '');
        }
      }
    }
  };
  read(document.querySelector('dialog[open]') ?? document.querySelector('#app')!);
  return text.join('\n');
});
