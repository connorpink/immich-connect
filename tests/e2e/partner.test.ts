import { expect, test } from '@playwright/test';
import { openChat, signIn } from './helpers.ts';

test("comments on a partner's photo", async ({ browser }) => {
  // The seeded Carol shares her timeline with Alice, but not the other way around.
  const [alice, carol] = await Promise.all([
    signIn(browser, 'alice', 'password'),
    signIn(browser, 'carol', 'password'),
  ]);
  await openChat(carol.page, 'Alice');
  await carol.page.getByRole('button', { name: 'Add photos' }).click();
  await expect(carol.page.getByRole('tab')).toHaveText([
    'Photos',
    'People',
    'Albums',
    'From Immich',
  ]);
  await carol.page.keyboard.press('Escape');

  await openChat(alice.page, 'Bob');
  await alice.page.getByRole('button', { name: 'Add photos' }).click();
  await expect(alice.page.getByRole('tab', { name: 'From Immich' })).toBeVisible();
  await alice.page.waitForLoadState('networkidle');
  await expect(alice.page.getByRole('tab', { name: 'Carol’s photos' })).toBeHidden();
  await alice.page.keyboard.press('Escape');

  await openChat(alice.page, 'Carol');
  await alice.page.getByRole('button', { name: 'Add photos' }).click();
  const picker = alice.page.getByRole('dialog', { name: 'Choose photos' });
  await picker.getByRole('tab', { name: 'Carol’s photos' }).click();
  await expect(picker.getByRole('button', { name: /^Photo \d/ })).toHaveCount(8);
  await picker.getByRole('button', { name: /^Photo 1, / }).click();
  await picker.getByRole('button', { name: 'Done' }).click();
  await expect(alice.page.getByText('Recipients can save the originals')).toBeHidden();
  const text = `Beautiful ${Date.now()}`;
  await alice.page.getByRole('textbox', { name: 'Message' }).fill(text);
  await alice.page.keyboard.press('Enter');

  for (const [person, note] of [
    [alice, 'Carol’s photo'],
    [carol, 'Your photo'],
  ] as const) {
    const message = person.page.getByRole('article').filter({ hasText: text });
    await expect(message.getByText(note, { exact: true })).toBeVisible();
    await expect
      .poll(() => message.locator('img').evaluate((node: HTMLImageElement) => node.naturalWidth))
      .toBeGreaterThan(0);
    await expect(message.getByRole('button', { name: 'Save' })).toHaveCount(0);
    expect(person.problems).toEqual([]);
  }
});

test('shows a shared album completely', async ({ browser }) => {
  const { page, problems } = await signIn(browser, 'alice', 'password');
  await openChat(page, 'Carol');
  await page.getByRole('button', { name: 'Add photos' }).click();
  const picker = page.getByRole('dialog', { name: 'Choose photos' });
  await picker.getByRole('tab', { name: 'Albums' }).click();
  await expect(picker.getByRole('heading', { level: 3 })).toHaveText([
    'Your albums',
    'Shared with you',
  ]);
  await picker.getByRole('button', { name: /^Weekend/ }).click();
  const photos = picker.getByRole('button', { name: /^Photo \d/ });
  await expect(photos).toHaveCount(4);
  // Bob's photo cannot be sent to Carol.
  await expect(picker.getByText(/^Dimmed photos/)).toBeVisible();
  await picker.getByRole('button', { name: 'Select all' }).click();
  await expect(picker.getByText('3 selected')).toBeVisible();
  await picker.getByLabel('Only mine').check();
  await expect(photos).toHaveCount(1);
  await expect(picker.getByText(/^Dimmed photos/)).toBeHidden();
  expect(problems).toEqual([]);
});
