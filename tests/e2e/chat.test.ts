import { expect, test } from '@playwright/test';
import { choose, openChat, signIn } from './helpers.ts';

test('two people chat and share photos live', async ({ browser }) => {
  const [bob, carol] = await Promise.all([
    signIn(browser, 'bob', 'sso'),
    signIn(browser, 'carol', 'password'),
  ]);
  await openChat(bob.page, 'Carol');
  await openChat(carol.page, 'Bob');

  const text = `Hi ${Date.now()}`;
  await bob.page.getByRole('textbox', { name: 'Message' }).fill(text);
  await bob.page.keyboard.press('Enter');
  await expect(carol.page.getByRole('article').filter({ hasText: text })).toBeVisible();
  await expect(bob.page.getByText('Seen')).toBeVisible();

  await bob.page.getByRole('button', { name: 'Add photos' }).click();
  const picker = bob.page.getByRole('dialog');
  await expect(picker.getByRole('button', { name: /^(Photo|Video) \d/ })).toHaveCount(9);
  await picker
    .getByRole('button', { name: /^Photo/ })
    .first()
    .click();
  await picker.getByRole('button', { name: /^Video/ }).click();
  await picker.getByRole('button', { name: 'Done' }).click();
  await bob.page.getByRole('button', { name: 'Send', exact: true }).click();

  const received = carol.page.getByRole('article').last();
  await expect(received.locator('img')).toHaveCount(2);
  for (const image of await received.locator('img').all())
    await expect
      .poll(() => image.evaluate((node: HTMLImageElement) => node.naturalWidth))
      .toBeGreaterThan(0);

  await received.getByRole('button', { name: 'Open photo' }).click();
  await expect(carol.page.getByRole('dialog').locator('.current img')).toBeVisible();
  await carol.page.keyboard.press('Escape');
  await received.getByRole('button', { name: 'Play video' }).click();
  const video = carol.page.getByRole('dialog').locator('video');
  // Headless Chromium has no H.264 decoder, so this checks that the file is served, not decoded.
  const source = await video.getAttribute('src');
  const part = await carol.page.request.get(source!, { headers: { range: 'bytes=0-99' } });
  expect(part.status()).toBe(206);
  await carol.page.getByRole('button', { name: 'Close' }).click();

  await carol.page.reload();
  await expect(carol.page.getByRole('article').filter({ hasText: text })).toBeVisible();

  bob.page.on('dialog', (dialog) => dialog.accept());
  const mine = bob.page.getByRole('article').last();
  await choose(mine, 'Unsend');
  await expect(carol.page.getByRole('article').last()).toContainText('Message unsent');

  await carol.page.getByRole('button', { name: 'Settings' }).click();
  await carol.page.getByRole('button', { name: 'Log out' }).click();
  await expect(carol.page).toHaveURL(/\/login$/);
  expect(bob.problems).toEqual([]);
  expect(carol.problems.filter((problem) => !/video|Failed to load/i.test(problem))).toEqual([]);
});

test('says why a video does not play', async ({ browser }) => {
  const { page } = await signIn(browser, 'bob', 'password');
  await openChat(page, 'Carol');
  const message = 'Only the original exists';
  await page.route('**/api/v1/media/*/video', (route) =>
    route.fulfill({ status: 403, json: { error: { code: 'forbidden', message } } }),
  );
  const sent = page.getByRole('article').filter({
    has: page.getByRole('button', { name: 'Play video' }),
  });
  if ((await sent.count()) === 0) {
    await page.getByRole('button', { name: 'Add photos' }).click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /^Video/ })
      .first()
      .click();
    await page.getByRole('button', { name: 'Done' }).click();
    await page.getByRole('button', { name: 'Send', exact: true }).click();
  }
  await sent.last().getByRole('button', { name: 'Play video' }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toHaveText(message);
});

test('works on a phone-sized screen', async ({ browser }) => {
  const { page } = await signIn(browser, 'alice', 'password');
  await page.setViewportSize({ width: 390, height: 844 });
  await openChat(page, 'Carol');
  await expect(page.getByRole('heading', { name: 'Chats' })).toBeHidden();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);
  await page.getByRole('link', { name: 'Back to chats' }).click();
  await expect(page.getByRole('heading', { name: 'Chats' })).toBeVisible();
});
