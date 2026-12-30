import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { createPerson } from '../integration/people.ts';
import { choose, signIn } from './helpers.ts';

type SignedIn = Awaited<ReturnType<typeof signIn>>;

async function checkAccessibility(page: Page, where: string) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  const found = violations.map(({ id, nodes }) => `${where}: ${id} at ${nodes[0]?.target}`);
  expect(found).toEqual([]);
}

test('a group chats, saves photos, and people come and go', async ({ browser }) => {
  test.setTimeout(60_000);
  const run = Date.now();
  // Throwaway accounts, because saving adds photos to a library.
  const people = await Promise.all([
    createPerson(`Alice ${run}`, { photos: 3 }),
    createPerson(`Bob ${run}`),
    createPerson(`Carol ${run}`),
  ]);
  const names = people.map((person) => person.name) as [string, string, string];
  const [aliceName, bobName, carolName] = names;
  const [alice, bob, carol] = (await Promise.all(
    people.map((person) => signIn(browser, person.email, 'password')),
  )) as [SignedIn, SignedIn, SignedIn];
  const everyone = [alice, bob, carol];
  for (const { page } of everyone) page.on('dialog', (dialog) => dialog.accept());
  const title = `Trip ${run}`;

  await alice.page.getByRole('button', { name: 'New chat' }).click();
  await alice.page.getByRole('button', { name: 'New group' }).click();
  const creating = alice.page.getByRole('dialog', { name: 'New group' });
  await expect(creating.getByRole('button', { name: 'Create group' })).toBeDisabled();
  await creating.getByLabel('Group name').fill(title);
  await creating.getByRole('button', { name: bobName, exact: true }).click();
  await checkAccessibility(alice.page, 'new group');
  await creating.getByRole('button', { name: 'Create group with 1' }).click();
  await expect(alice.page.getByText(`You created “${title}”`).last()).toBeVisible();

  await bob.page.getByRole('link', { name: new RegExp(title) }).click();
  await alice.page.getByRole('button', { name: '2 people' }).click();
  const info = alice.page.getByRole('dialog');
  await checkAccessibility(alice.page, 'group details');
  await info.getByRole('button', { name: 'Add people' }).click();
  await info.getByRole('button', { name: carolName, exact: true }).click();
  await info.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(info.getByText('3 people')).toBeVisible();
  await info.getByRole('button', { name: 'Close' }).click();
  await expect(bob.page.getByText(`${aliceName} added ${carolName}`).last()).toBeVisible();
  await carol.page.getByRole('link', { name: new RegExp(title) }).click();
  await expect(carol.page.getByText(`created “${title}”`)).toBeHidden();

  // Alice shares two photos, Bob saves them to a new album.
  await alice.page.getByRole('button', { name: 'Add photos' }).click();
  const picker = alice.page.getByRole('dialog');
  await picker.getByRole('button', { name: /^Photo 1,/ }).click();
  await picker.getByRole('button', { name: /^Photo 2,/ }).click();
  await picker.getByRole('button', { name: 'Done' }).click();
  await expect(alice.page.getByLabel(/Recipients can save/)).toBeChecked();
  await alice.page.getByRole('button', { name: 'Send', exact: true }).click();
  const received = bob.page.getByRole('article').last();
  await expect(received.getByText(aliceName)).toBeVisible();
  await choose(received, 'Save to my Immich');
  const saving = bob.page.getByRole('dialog', { name: 'Save to my Immich' });
  await saving.getByLabel('New album').check();
  await saving.getByLabel('Album name').fill(title);
  await checkAccessibility(bob.page, 'save');
  await saving.getByRole('button', { name: 'Save' }).click();
  await expect(saving.getByRole('status')).toContainText(/2 items/);
  await saving.getByRole('button', { name: 'Done' }).click();
  await bob.page.getByRole('button', { name: 'Add photos' }).click();
  await bob.page.getByRole('tab', { name: 'Albums' }).click();
  await expect(
    bob.page.getByRole('dialog').getByRole('button', { name: `${title} 2` }),
  ).toBeVisible();
  await checkAccessibility(bob.page, 'albums');
  await bob.page.getByRole('button', { name: 'Close' }).click();

  // The choice not to allow saving is respected and remembered.
  await alice.page.getByRole('button', { name: 'Add photos' }).click();
  await picker.getByRole('button', { name: /^Photo 3,/ }).click();
  await picker.getByRole('button', { name: 'Done' }).click();
  await alice.page.getByLabel(/Recipients can save/).uncheck();
  await alice.page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(bob.page.getByRole('article')).toHaveCount(2);
  await expect(bob.page.getByRole('article').last().getByLabel('Open photo')).toBeVisible();
  await bob.page.getByRole('article').last().hover();
  await bob.page.getByRole('article').last().getByLabel('Message options').click();
  const options = bob.page.getByRole('dialog', { name: 'Message options' });
  await expect(options.getByRole('button', { name: 'Reply' })).toBeVisible();
  await expect(options.getByRole('button', { name: /Save|album/ })).toHaveCount(0);
  await expect(options.getByRole('button', { name: 'Unsend' })).toHaveCount(0);
  await checkAccessibility(bob.page, 'message options');
  await bob.page.keyboard.press('Escape');

  await alice.page.getByRole('textbox', { name: 'Message' }).fill('all here?');
  await alice.page.keyboard.press('Enter');
  await expect(alice.page.getByText('· Seen', { exact: false }).last()).toBeVisible();
  await checkAccessibility(alice.page, 'chat');

  // Removing Carol closes the chat on her screen.
  await alice.page.getByRole('button', { name: '3 people' }).click();
  await info.getByRole('button', { name: `Remove ${carolName}` }).click();
  await expect(carol.page).toHaveURL(/\/$/);
  await expect(carol.page.getByRole('link', { name: new RegExp(title) })).toBeHidden();
  await info.getByRole('button', { name: 'Leave group' }).click();
  await expect(alice.page).toHaveURL(/\/$/);
  await bob.page.getByRole('button', { name: '1 person' }).click();
  await bob.page.getByRole('button', { name: 'Leave group' }).click();
  await expect(bob.page).toHaveURL(/\/$/);
  // The chat of someone who left or was removed answers "not found" while it closes.
  // Immich makes thumbnails of the photos that Bob saved a little later.
  for (const { page, problems } of everyone) {
    const expected =
      page === bob.page ? /404.*\/(messages|read|thumbnail)$/ : /404.*\/(messages|read)$/;
    expect(problems.filter((problem) => !expected.test(problem))).toEqual([]);
  }
  await Promise.all(people.map((person) => person.remove()));
});
