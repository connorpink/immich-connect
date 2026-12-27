import { expect, test } from '@playwright/test';
import { signIn, openChat } from './helpers.ts';

test('finds people and albums, and sends a large selection', async ({ browser }) => {
  test.setTimeout(60_000);
  const { page, problems } = await signIn(browser, 'alice', 'password');
  await openChat(page, 'Carol');
  await page.getByRole('button', { name: 'Add photos' }).click();
  const picker = page.getByRole('dialog', { name: 'Choose photos' });

  await picker.getByRole('tab', { name: 'People' }).click();
  await picker.getByPlaceholder('Find a person').fill('grand');
  await picker.getByRole('button', { name: 'Grandma' }).click();
  await picker.getByRole('button', { name: 'Select all' }).click();
  await expect(picker.getByText('3 selected')).toBeVisible();

  await picker.getByRole('tab', { name: 'Albums' }).click();
  await picker.getByRole('button', { name: /^Summer trip/ }).click();
  await picker.getByRole('button', { name: 'Select all' }).click();
  await expect(picker.getByText('6 selected')).toBeVisible();

  await picker.getByRole('tab', { name: 'Photos', exact: true }).click();
  await picker.getByLabel('Jump to date').fill('2020-05-17');
  await expect(picker.getByRole('button', { name: /^Photo 1, / })).toHaveAccessibleName(
    /5\/1[67]\/2020/,
  );
  await picker.getByRole('button', { name: /^Photo 1, / }).click();
  await picker.getByRole('button', { name: 'Done' }).click();
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByRole('list', { name: 'Photos to send' })).toBeHidden();

  // Other tests may write in this chat at the same time.
  const message = page
    .getByRole('article')
    .filter({ has: page.getByRole('button', { name: 'Show all 7' }) })
    .last();
  await message.getByRole('button', { name: 'Show all 7' }).click();
  const gallery = page.getByRole('dialog', { name: '7 items' });
  await expect(gallery.getByRole('button', { name: /^(Open photo|Play video)/ })).toHaveCount(7);
  await gallery.getByRole('button', { name: 'Open photo 2' }).click();
  await page.keyboard.press('ArrowRight');
  await expect(
    page.getByRole('dialog', { name: 'Photo', exact: true }).locator('.current img'),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(gallery).toBeHidden();
  expect(problems).toEqual([]);
});

test('adds a whole album with one tap', async ({ browser }) => {
  const { page, problems } = await signIn(browser, 'alice', 'password');
  await openChat(page, 'Carol');
  await page.getByRole('button', { name: 'Add photos' }).click();
  const picker = page.getByRole('dialog', { name: 'Choose photos' });
  await picker.getByRole('tab', { name: 'Albums' }).click();
  await picker.getByRole('button', { name: 'Add all of “Summer trip”' }).click();
  await expect(picker).toBeHidden();
  await expect(page.getByRole('list', { name: 'Photos to send' })).toBeVisible();

  const text = `The whole trip ${Date.now()}`;
  await page.getByRole('textbox', { name: 'Message' }).fill(text);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  const message = page.getByRole('article').filter({ hasText: text });
  await message.getByRole('button', { name: 'Show all 6' }).click();
  await expect(page.getByRole('dialog', { name: '6 items' })).toBeVisible();
  expect(problems).toEqual([]);
});

test('explains which photos of an album stay behind', async ({ browser }) => {
  const { page, problems } = await signIn(browser, 'alice', 'password');
  await openChat(page, 'Carol');
  await page.getByRole('button', { name: 'Add photos' }).click();
  const picker = page.getByRole('dialog', { name: 'Choose photos' });
  await picker.getByRole('tab', { name: 'Albums' }).click();
  // One of the four is Bob's.
  await picker.getByRole('button', { name: 'Add all of “Weekend”' }).click();
  await expect(picker.getByRole('status')).toContainText('Added 3 of 4 from “Weekend”');
  await expect(picker.getByText('3 selected')).toBeVisible();
  await picker.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('list', { name: 'Photos to send' })).toBeVisible();
  expect(problems).toEqual([]);
});

test('forgets an album when the window is closed before it was read', async ({ browser }) => {
  const { page, problems } = await signIn(browser, 'alice', 'password');
  await openChat(page, 'Carol');
  await page.getByRole('button', { name: 'Add photos' }).click();
  const picker = page.getByRole('dialog', { name: 'Choose photos' });
  await picker.getByRole('tab', { name: 'Albums' }).click();
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/library\?.*albumId=/, async (route) => {
    await held;
    await route.continue();
  });
  const answered = page.waitForResponse(/\/library\?.*albumId=/);
  await picker.getByRole('button', { name: 'Add all of “Summer trip”' }).click();
  await expect(picker.getByText('Adding…')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(picker).toBeHidden();
  release();
  await (await answered).finished();
  await page.evaluate(() => new Promise(requestAnimationFrame));
  await expect(page.getByRole('list', { name: 'Photos to send' })).toBeHidden();
  expect(problems).toEqual([]);
});
