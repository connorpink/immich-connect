/** Links, new messages, editing, answering one photo and saving several. Runs in every browser. */
import { expect, test, type Page } from '@playwright/test';
import { raw, sdk } from '../integration/helpers.ts';
import { createPerson, send, type TestPerson } from '../integration/people.ts';
import { choose, signIn } from './helpers.ts';

let ann: TestPerson, ben: TestPerson;
let chat: string;

// eslint-disable-next-line no-empty-pattern
test.beforeEach(async ({}, { title }) => {
  const run = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  [ann, ben] = await Promise.all([
    createPerson(`Ann ${run}`, { photos: /photo/.test(title) ? 6 : 0 }),
    createPerson(`Ben ${run}`),
  ]);
  chat = (await ann.client.post('/conversations', { immichUserId: ben.immichId })).id;
});
test.afterEach(() => Promise.all([ann, ben].map((person) => person?.remove())));

const composer = (page: Page) => page.getByRole('textbox', { name: 'Message' });
const message = (page: Page, text: string) => page.getByRole('article').filter({ hasText: text });
const latest = (page: Page) => page.getByRole('button', { name: /^Go to the latest message/ });
const viewer = (page: Page) => page.getByRole('dialog', { name: 'Photo', exact: true });
/** Pretends that the app went to the background or came back. */
const show = (page: Page, state: 'visible' | 'hidden') =>
  page.evaluate((value) => {
    Object.defineProperty(document, 'visibilityState', { value, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  }, state);

test('web addresses can be opened, and nothing else becomes a link', async ({ browser }) => {
  await send(ann, chat, {
    body: 'See https://example.com/x, or javascript:alert(1) <b>not bold</b>\nNext line',
  });
  const { page, problems } = await signIn(browser, ben.email, 'password');
  await page.goto(`/c/${chat}`);
  const link = page.getByRole('article').getByRole('link');
  await expect(link).toHaveCount(1);
  await expect(link).toHaveText('https://example.com/x');
  await expect(link).toHaveAttribute('href', 'https://example.com/x');
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toHaveAttribute('rel', /noopener noreferrer/);
  const bubble = page.getByRole('article').locator('.bubble');
  expect(await bubble.evaluate((node) => node.textContent)).toBe(
    'See https://example.com/x, or javascript:alert(1) <b>not bold</b>\nNext line',
  );

  await page
    .context()
    .route('https://example.com/**', (route) =>
      route.fulfill({ body: 'Outside', contentType: 'text/html' }),
    );
  const [outside] = await Promise.all([page.waitForEvent('popup'), link.click()]);
  await expect(outside.getByText('Outside')).toBeVisible();
  expect(await outside.evaluate(() => [document.referrer, window.opener])).toEqual(['', null]);
  await expect(page).toHaveURL(new RegExp(`/c/${chat}$`));
  expect(problems).toEqual([]);
});

test('a chat opens where the new messages start', async ({ browser }) => {
  for (let i = 1; i <= 5; i++) await send(ben, chat, { body: `Old ${i}` });
  // More than one page of new ones.
  for (let i = 1; i <= 52; i++) await send(ann, chat, { body: `New number ${i}.` });
  const { page, problems } = await signIn(browser, ben.email, 'password');
  await page.goto(`/c/${chat}`);
  const line = page.getByText('New messages', { exact: true });
  await expect(line).toBeInViewport();
  await expect(message(page, 'New number 1.')).toBeInViewport();
  await expect(message(page, 'New number 52.')).not.toBeInViewport();
  // The line is between the last old and the first new message.
  const order = await page.locator('.messages').evaluate((node) => node.textContent!);
  expect(order.indexOf('Old 5')).toBeLessThan(order.indexOf('New messages'));
  expect(order.indexOf('New messages')).toBeLessThan(order.indexOf('New number 1.'));

  await expect(latest(page)).toHaveAccessibleName('Go to the latest message, 52 new');
  await latest(page).click();
  await expect(message(page, 'New number 52.')).toBeInViewport();
  await expect(latest(page)).toBeHidden();

  // At the end, the chat follows what arrives, instead of going back up to the line.
  for (const body of ['Followed once', 'Followed twice']) {
    await send(ann, chat, { body });
    await expect(message(page, body)).toBeInViewport();
    await page.waitForTimeout(300);
    await expect(message(page, body)).toBeInViewport();
  }

  // What arrives while looking is not marked. Further up, the button counts it.
  await page.locator('.messages').evaluate((node) => (node.scrollTop = 0));
  await expect(latest(page)).toHaveAccessibleName('Go to the latest message');
  await send(ann, chat, { body: 'Just now' });
  await expect(latest(page)).toHaveAccessibleName('Go to the latest message, 1 new');
  await latest(page).click();
  await expect(message(page, 'Just now')).toBeInViewport();
  await expect(line).toHaveCount(1);

  // Coming back to the app moves the line to what was missed.
  await show(page, 'hidden');
  await expect(line).toBeHidden();
  await show(page, 'visible');
  await page.waitForTimeout(300);
  await send(ann, chat, { body: 'Seen at once' });
  await expect(message(page, 'Seen at once')).toBeInViewport();
  await expect(line).toBeHidden();
  await show(page, 'hidden');
  await send(ann, chat, { body: 'While away' });
  await expect(message(page, 'While away')).toBeAttached();
  await show(page, 'visible');
  await expect(line).toBeInViewport();
  await composer(page).fill('Answered');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(line).toBeHidden();

  await page.reload();
  await expect(message(page, 'Answered')).toBeInViewport();
  await expect(line).toBeHidden();
  expect(problems).toEqual([]);
});

test('a sent message can be changed', async ({ browser }) => {
  const first = await send(ann, chat, { body: 'Dinner at sevn' });
  await send(ben, chat, { body: 'Fine by me', replyTo: first.id });
  const [a, b] = await Promise.all(
    [ann, ben].map((person) => signIn(browser, person.email, 'password')),
  );
  await Promise.all([a!, b!].map(({ page }) => page.goto(`/c/${chat}`)));
  const mine = a!.page.locator(`#message-${first.id}`);
  await composer(a!.page).fill('Unfinished');
  await choose(mine, 'Edit');
  await expect(composer(a!.page)).toHaveValue('Dinner at sevn');
  await expect(composer(a!.page)).toBeFocused();
  await composer(a!.page).fill('');
  await expect(a!.page.getByRole('button', { name: 'Save change' })).toBeDisabled();
  await composer(a!.page).fill('Dinner at seven');
  await a!.page.getByRole('button', { name: 'Save change' }).click();
  // The text being written before comes back.
  await expect(composer(a!.page)).toHaveValue('Unfinished');
  for (const { page } of [a!, b!]) {
    const original = page.locator(`#message-${first.id}`);
    await expect(original).toContainText('Dinner at seven');
    await expect(original).toContainText('Edited');
    await expect(message(page, 'Fine by me').locator('.quoted')).toContainText('Dinner at seven');
    await expect(message(page, 'Fine by me')).not.toContainText('Edited');
  }
  await choose(mine, 'Edit');
  await composer(a!.page).fill('Changed my mind');
  await a!.page.keyboard.press('Escape');
  await expect(composer(a!.page)).toHaveValue('Unfinished');
  await expect(mine).toContainText('Dinner at seven');
  // Not for the messages of others.
  await b!.page.locator(`#message-${first.id}`).hover();
  await b!.page
    .locator(`#message-${first.id}`)
    .getByRole('button', { name: 'Message options' })
    .click();
  await expect(b!.page.getByRole('button', { name: 'Reply' })).toBeVisible();
  await expect(b!.page.getByRole('button', { name: 'Edit' })).toBeHidden();
  for (const { problems } of [a!, b!]) expect(problems).toEqual([]);
});

test('a reply can be about one photo of many', async ({ browser }) => {
  const album = await send(ann, chat, { body: 'Our trip', assetIds: ann.photos });
  const { photos } = await ben.client.json(`/messages/${album.id}/photos`);
  const { page, problems } = await signIn(browser, ben.email, 'password');
  await page.goto(`/c/${chat}`);
  await page.getByRole('button', { name: 'Show all 6' }).click();
  await page.getByRole('button', { name: 'Open photo 6' }).click();
  await viewer(page).getByRole('button', { name: 'Reply' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const answering = page.getByRole('group', { name: 'Replying to' });
  await expect(answering.locator('img')).toHaveAttribute('src', new RegExp(photos[5].id));
  await expect(composer(page)).toBeFocused();
  await composer(page).fill('This one!');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(answering).toBeHidden();

  // The reply opens that same photo, and closing it goes straight back to the chat.
  const quote = message(page, 'This one!').getByRole('button', { name: 'Photo' });
  await expect(quote.locator('img')).toHaveAttribute('src', new RegExp(photos[5].id));
  await quote.click();
  await expect(viewer(page).getByText('6 / 6')).toBeVisible();
  await expect(viewer(page).locator('.current img')).toHaveAttribute(
    'src',
    new RegExp(photos[5].id),
  );
  await viewer(page).getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // The same for a message with few photos, answered from the overview of the chat.
  await send(ann, chat, { body: 'Two more', assetIds: ann.photos.slice(0, 2) });
  await expect(message(page, 'Two more')).toBeVisible();
  await page.getByRole('button', { name: 'Chat options' }).click();
  await page.getByRole('button', { name: 'Photos and videos' }).click();
  await page.getByRole('button', { name: 'Open photo 2' }).click();
  await viewer(page).getByRole('button', { name: 'Reply' }).click();
  await composer(page).fill('And this');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await message(page, 'And this').getByRole('button', { name: 'Photo' }).click();
  await expect(viewer(page).getByText('2 / 2')).toBeVisible();
  await viewer(page).getByRole('button', { name: 'Show in chat' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(message(page, 'Two more')).toBeInViewport();
  expect(problems).toEqual([]);
});

test('several photos can be saved to an album at once', async ({ browser }) => {
  await send(ann, chat, { body: 'Look only', assetIds: ann.photos.slice(0, 1) });
  await send(ann, chat, { body: 'Take them', assetIds: ann.photos.slice(1), allowSave: true });
  const { page, problems } = await signIn(browser, ben.email, 'password');
  await page.goto(`/c/${chat}`);
  await page.getByRole('button', { name: 'Chat options' }).click();
  await page.getByRole('button', { name: 'Photos and videos' }).click();
  await page.getByRole('button', { name: 'Select' }).click();
  // The last one is the oldest, which may not be saved.
  await expect(page.getByRole('button', { name: 'Photo 6' })).toBeDisabled();
  const save = page.getByRole('button', { name: 'Save', exact: true });
  await expect(save).toBeDisabled();
  for (const n of [1, 2, 4]) await page.getByRole('button', { name: `Photo ${n}` }).click();
  await page.getByRole('button', { name: 'Photo 2' }).click();
  await expect(page.getByRole('heading', { name: '2 selected' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Photo 1' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await save.click();
  const dialog = page.getByRole('dialog', { name: 'Save to my Immich' });
  await dialog.getByLabel('New album').check();
  await dialog.getByLabel('Album name').fill('Favourites');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog.getByRole('status')).toContainText('Saved 2 items to your library.');
  await dialog.getByRole('button', { name: 'Done' }).click();
  // Back to normal.
  await expect(page.getByRole('heading', { name: 'Photos and videos' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open photo 1' })).toBeVisible();

  const albums = await sdk.getAllAlbums({}, raw(ben.immich.token));
  expect(albums).toMatchObject([{ albumName: 'Favourites', assetCount: 2 }]);
  expect(problems).toEqual([]);
});

/** Requests that pass through the service worker cannot be held up in every browser. */
const direct = { serviceWorkers: 'block' } as const;

test('what is written while a message is being sent is kept', async ({ browser }) => {
  const { page, problems } = await signIn(browser, ben.email, 'password', direct);
  await page.goto(`/c/${chat}`);
  const hold = async (method: string) => {
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(/\/messages(\/[^/]+)?$/, async (route) => {
      if (route.request().method() === method) await held;
      await route.fallback();
    });
    return release;
  };
  const sent = await hold('POST');
  await composer(page).fill('First');

  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await composer(page).focus();
  await page.keyboard.type(' and more');
  sent();
  await expect(message(page, 'First')).toBeVisible();
  await expect(composer(page)).toHaveValue('and more');

  const saved = await hold('PATCH');
  await choose(message(page, 'First'), 'Edit');
  await composer(page).fill('Second');
  await page.getByRole('button', { name: 'Save change' }).click();
  await composer(page).fill('Second thought');
  saved();
  await expect(message(page, 'Second')).toContainText('Edited');
  await expect(composer(page)).toHaveValue('Second thought');
  await page.keyboard.press('Escape');
  await expect(composer(page)).toHaveValue('and more');
  expect(problems).toEqual([]);
});

test('answering before the missed messages have loaded leaves no gap', async ({ browser }) => {
  await send(ann, chat, { body: 'Before' });
  const { page } = await signIn(browser, ben.email, 'password', direct);
  await page.goto(`/c/${chat}`);
  await expect(message(page, 'Before')).toBeVisible();
  const load = /\/conversations\/[^/]+\/messages(\?|$)/;
  await page.route(load, (route) =>
    route.request().method() === 'GET' ? route.abort() : route.fallback(),
  );
  // More than one page.
  for (let i = 1; i <= 53; i++) await send(ann, chat, { body: `Missed ${i}.` });
  // The answer itself arrives, but loading the others keeps failing.
  await composer(page).fill('Here I am');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(message(page, 'Here I am')).toBeVisible();
  await expect(message(page, 'Missed 1.')).toHaveCount(0);
  await page.unroute(load);
  await send(ann, chat, { body: 'Welcome back' });
  await expect(message(page, 'Welcome back')).toBeVisible();
  await expect(message(page, 'Missed')).toHaveCount(53);
});
