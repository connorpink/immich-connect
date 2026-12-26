/** Messages that arrive while the answer gets lost, so that sending seems to have failed. */
import { expect, test, type Page } from '@playwright/test';
import { createPerson, type TestPerson } from '../integration/people.ts';
import { signIn } from './helpers.ts';

let ann: TestPerson, ben: TestPerson;
let chat: string;

test.beforeEach(async () => {
  const run = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  [ann, ben] = await Promise.all([
    createPerson(`Ann ${run}`, { photos: 2 }),
    createPerson(`Ben ${run}`),
  ]);
  chat = (await ann.client.post('/conversations', { immichUserId: ben.immichId })).id;
});
test.afterEach(() => Promise.all([ann, ben].map((person) => person?.remove())));

const composer = (page: Page) => page.getByRole('textbox', { name: 'Message' });
const sendButton = (page: Page) => page.getByRole('button', { name: 'Send', exact: true });
const articles = (page: Page) => page.getByRole('article');
const failed = (page: Page) => page.getByRole('alert').filter({ hasText: 'cannot be reached' });
/** What the other person has, as [text, edited]. */
const received = async () =>
  (await ben.client.json(`/conversations/${chat}/messages`)).messages.map(
    ({ body, edited }: { body: string; edited: boolean }) => [body, edited],
  );

const MESSAGES = /\/conversations\/[^/]+\/messages(\?|$)/;
/** Opens the chat as Ann. Requests that pass through the service worker cannot be held up. */
async function open(browser: Parameters<typeof signIn>[0]) {
  const { page } = await signIn(browser, ann.email, 'password', { serviceWorkers: 'block' });
  await page.goto(`/c/${chat}`);
  await expect(composer(page)).toBeVisible();
  return page;
}
/** From now on messages arrive, but their answers do not. `blind`: nor does anything new. */
const loseAnswers = (page: Page, { blind }: { blind: boolean }) =>
  page.route(MESSAGES, async (route) => {
    if (route.request().method() === 'POST') await route.fetch();
    else if (!blind) return route.fallback();
    await route.abort();
  });

test('the box empties by itself when the message shows up', async ({ browser }) => {
  const page = await open(browser);
  await loseAnswers(page, { blind: false });
  await composer(page).fill('Are you there?');
  await sendButton(page).click();
  await expect(articles(page)).toHaveCount(1);
  await expect(composer(page)).toHaveValue('');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.unroute(MESSAGES);
  await composer(page).fill('Next');
  await sendButton(page).click();
  await expect(articles(page)).toHaveCount(2);
  expect(await received()).toEqual([
    ['Are you there?', false],
    ['Next', false],
  ]);
});

test('trying again does not send it twice, and corrections are kept', async ({ browser }) => {
  const page = await open(browser);
  await loseAnswers(page, { blind: true });
  await composer(page).fill('See you at 5');
  await sendButton(page).click();
  await expect(failed(page)).toBeVisible();
  await expect(composer(page)).toHaveValue('See you at 5');
  await composer(page).fill('See you at 6');
  await page.unroute(MESSAGES);
  await sendButton(page).click();
  await expect(articles(page)).toHaveCount(1);
  await expect(articles(page)).toContainText('See you at 6');
  await expect(articles(page)).toContainText('Edited');
  await expect(composer(page)).toHaveValue('');
  expect(await received()).toEqual([['See you at 6', true]]);
});

test('closing the app in between changes nothing about that', async ({ browser }) => {
  const page = await open(browser);
  await loseAnswers(page, { blind: true });
  await composer(page).fill('First');
  await sendButton(page).click();
  await expect(failed(page)).toBeVisible();
  await page.unroute(MESSAGES);
  await page.reload();
  // It is there after all, so nothing is left to send.
  await expect(articles(page)).toHaveCount(1);
  await expect(composer(page)).toHaveValue('');

  await loseAnswers(page, { blind: true });
  await composer(page).fill('Secnd');
  await sendButton(page).click();
  await expect(failed(page)).toBeVisible();
  await composer(page).fill('Second');
  await page.unroute(MESSAGES);
  await page.reload();
  await expect(articles(page)).toHaveCount(2);
  await expect(composer(page)).toHaveValue('Second');
  await sendButton(page).click();
  await expect(composer(page)).toHaveValue('');
  await expect.poll(received).toEqual([
    ['First', false],
    ['Second', true],
  ]);
});

test('a new message does not overwrite the one that was given up', async ({ browser }) => {
  const page = await open(browser);
  await loseAnswers(page, { blind: true });
  await composer(page).fill('Forget it');
  await sendButton(page).click();
  await expect(failed(page)).toBeVisible();
  await composer(page).fill('');
  await composer(page).fill('What is for dinner?');
  await page.unroute(MESSAGES);
  await sendButton(page).click();
  await expect(composer(page)).toHaveValue('');
  expect(await received()).toEqual([
    ['Forget it', false],
    ['What is for dinner?', false],
  ]);
});

test('with other photos, the person decides', async ({ browser }) => {
  const page = await open(browser);
  const pick = async (name: RegExp) => {
    await page.getByRole('button', { name: 'Add photos' }).click();
    const picker = page.getByRole('dialog', { name: 'Choose photos' });
    await picker.getByRole('button', { name }).click();
    await picker.getByRole('button', { name: 'Done' }).click();
  };
  await loseAnswers(page, { blind: true });
  await composer(page).fill('Look');
  await pick(/^Photo 1, /);
  await sendButton(page).click();
  await expect(failed(page)).toBeVisible();
  await pick(/^Photo 2, /);
  await page.unroute(MESSAGES);
  await sendButton(page).click();
  await expect(page.getByRole('alert')).toContainText('An earlier version');
  await expect(articles(page)).toHaveCount(1);
  await expect(composer(page)).toHaveValue('Look');
  const waiting = page.getByRole('list', { name: 'Photos to send' }).getByRole('listitem');
  await expect(waiting).toHaveCount(2);
  await sendButton(page).click();
  await expect(articles(page)).toHaveCount(2);
  await expect(waiting).toHaveCount(0);
  const { messages } = await ben.client.json(`/conversations/${chat}/messages`);
  expect(messages.map(({ photoCount }: { photoCount: number }) => photoCount)).toEqual([1, 2]);
});
