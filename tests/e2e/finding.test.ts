/** Unsent text, search, the photos of a chat and the list of devices. Runs in every browser. */
import { expect, test, type Page } from '@playwright/test';
import { createPerson, send, type TestPerson } from '../integration/people.ts';
import { signIn } from './helpers.ts';

let ann: TestPerson, ben: TestPerson, cat: TestPerson;
let chat: string;

test.beforeEach(async () => {
  const run = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  [ann, ben, cat] = await Promise.all([
    createPerson(`Ann ${run}`, { photos: 2 }),
    createPerson(`Ben ${run}`),
    createPerson(`Cat ${run}`),
  ]);
  chat = (await ann.client.post('/conversations', { immichUserId: ben.immichId })).id;
  await ann.client.post('/conversations', { immichUserId: cat.immichId });
});
test.afterEach(() => Promise.all([ann, ben, cat].map((person) => person?.remove())));

const composer = (page: Page) => page.getByRole('textbox', { name: 'Message' });
const row = (page: Page, person: TestPerson) =>
  page.getByRole('navigation', { name: 'Chats' }).getByRole('link', { name: person.name });
/** Wide screens show the list all the time. */
async function toList(page: Page) {
  const back = page.getByRole('link', { name: 'Back to chats' });
  if (await back.isVisible()) await back.click();
}
async function pick(page: Page, option: string) {
  await page.getByRole('button', { name: 'Chat options' }).click();
  await page.getByRole('button', { name: option, exact: true }).click();
}

test('unsent text waits in its chat, and goes when logging out', async ({ browser }) => {
  const { page, problems } = await signIn(browser, ann.email, 'password');
  await row(page, ben).click();
  await composer(page).fill('Half a tho');
  await toList(page);
  await row(page, cat).click();
  await expect(composer(page)).toHaveValue('');
  await toList(page);
  await expect(row(page, ben)).toContainText('Draft: Half a tho');
  await expect(row(page, cat)).not.toContainText('Draft');

  // Closing the app and opening it again.
  await page.goto('/');
  await expect(row(page, ben)).toContainText('Draft: Half a tho');
  await row(page, ben).click();
  await expect(composer(page)).toHaveValue('Half a tho');
  await composer(page).fill('A whole thought');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByRole('article')).toContainText('A whole thought');
  await expect(composer(page)).toHaveValue('');
  await page.reload();
  await expect(page.getByRole('article')).toBeVisible();
  await expect(composer(page)).toHaveValue('');

  await composer(page).fill('For nobody else');
  await toList(page);
  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect
    .poll(() => page.evaluate(() => JSON.stringify(localStorage)))
    .not.toContain('For nobody else');
  expect(problems).toEqual([]);
});

test('searching finds an old message and goes there', async ({ browser }) => {
  await send(ann, chat, { body: 'The treasure is under the old oak' });
  for (let i = 0; i < 30; i++)
    await Promise.all([ann, ben].map((who) => send(who, chat, { body: `Filler ${i}` })));
  const { page, problems } = await signIn(browser, ben.email, 'password');
  const results = page.getByRole('dialog').getByRole('listitem');
  const treasure = page.getByRole('article').filter({ hasText: 'treasure' });

  // From the list, into a chat that is not open yet. The message is not on its first page.
  await page.getByRole('button', { name: 'Search all chats' }).click();
  const box = page.getByRole('searchbox', { name: 'Search messages' });
  await expect(box).toBeFocused();
  await box.pressSequentially('zebra');
  await expect(page.getByText('Nothing found for “zebra”')).toBeVisible();
  await box.fill('OAK treasure');
  await expect(results).toHaveCount(1);
  await expect(results.locator('mark')).toHaveText(['treasure', 'oak']);
  await expect(results).toContainText(ann.name);
  await results.getByRole('button').click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(treasure).toBeInViewport();

  // Inside the chat, after going back to its end.
  await page.locator('.messages').evaluate((node) => (node.scrollTop = node.scrollHeight));
  await expect(treasure).not.toBeInViewport();
  await pick(page, 'Search');
  await box.fill('filler');
  await expect(results).toHaveCount(50);
  await results.last().scrollIntoViewIfNeeded();
  await expect(results).toHaveCount(60);
  await box.fill('treasure');
  await expect(results).toHaveCount(1);
  await results.getByRole('button').click();
  await expect(treasure).toBeInViewport();
  expect(problems).toEqual([]);
});

test('all photos of a chat are in one place', async ({ browser }) => {
  await send(ann, chat, { body: 'First one', assetIds: [ann.photos[0]!], allowSave: true });
  for (let i = 0; i < 26; i++)
    await Promise.all([ann, ben].map((who) => send(who, chat, { body: `Filler ${i}` })));
  await send(ann, chat, { body: 'Second one', assetIds: [ann.photos[1]!] });
  const { page, problems } = await signIn(browser, ben.email, 'password');
  await row(page, ann).click();
  await pick(page, 'Photos and videos');
  const overview = page.getByRole('dialog', { name: 'Photos and videos' });
  await expect(overview.getByRole('button', { name: /Open photo/ })).toHaveCount(2);
  const month = new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  await expect(overview.getByRole('heading', { level: 3 })).toHaveText([month]);

  await overview.getByRole('button', { name: 'Open photo 1' }).click();
  const viewer = page.getByRole('dialog', { name: 'Photo', exact: true });
  await expect(viewer.getByText('1 / 2')).toBeVisible();
  // Saving was allowed for the other one only.
  await expect(viewer.getByRole('button', { name: 'Save' })).toBeHidden();
  await page.keyboard.press('ArrowRight');
  await expect(viewer.getByText('2 / 2')).toBeVisible();
  await expect(viewer.getByRole('button', { name: 'Save' })).toBeVisible();
  await viewer.getByRole('button', { name: 'Show in chat' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('article').filter({ hasText: 'First one' })).toBeInViewport();
  expect(problems).toEqual([]);
});

test('another device can be signed out', async ({ browser }) => {
  const [lost, here] = [
    await signIn(browser, ann.email, 'password'),
    await signIn(browser, ann.email, 'password'),
  ];
  await row(lost.page, ben).click();
  await composer(lost.page).fill('Private note');
  const { page } = here;
  await page.getByRole('button', { name: 'Signed-in devices' }).click();
  const devices = page.getByRole('dialog').getByRole('listitem');
  // The third is the login of the test itself.
  await expect(devices).toHaveCount(3);
  await expect(devices.first()).toContainText('This device');
  await expect(devices.first()).toContainText(/Linux|Android|iPhone/);
  await expect(devices.first().getByRole('button')).toHaveCount(0);
  page.on('dialog', (dialog) => dialog.accept());
  await devices
    .nth(1)
    .getByRole('button', { name: /^Sign out/ })
    .click();
  await expect(devices).toHaveCount(2);
  await devices
    .nth(1)
    .getByRole('button', { name: /^Sign out/ })
    .click();
  await expect(devices).toHaveCount(1);

  // The lost one is sent to the login page by itself, without anything left on it.
  await expect(lost.page).toHaveURL(/\/login$/, { timeout: 25_000 });
  await expect
    .poll(() => lost.page.evaluate(() => JSON.stringify(localStorage)))
    .not.toContain('Private note');
  expect(here.problems).toEqual([]);
});
