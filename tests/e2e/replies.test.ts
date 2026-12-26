import { expect, test } from '@playwright/test';
import { createPerson, send } from '../integration/people.ts';
import { choose, signIn } from './helpers.ts';

test('two people answer and react live', async ({ browser }) => {
  const run = Date.now();
  const [ann, ben] = await Promise.all([
    createPerson(`Ann ${run}`, { photos: 1 }),
    createPerson(`Ben ${run}`),
  ]);
  const { id: chat } = await ann.client.post('/conversations', { immichUserId: ben.immichId });
  const first = await send(ann, chat, { body: 'The very first', assetIds: ann.photos });
  // More than one page, so the first message is not loaded at once.
  for (let i = 0; i < 55; i++) await send(i % 2 ? ann : ben, chat, { body: `Line ${i}` });
  await send(ben, chat, { body: 'Still true', replyTo: first.id });

  const [a, b] = await Promise.all(
    [ann, ben].map((person) => signIn(browser, person.email, 'password')),
  );
  await Promise.all([a!, b!].map(({ page }) => page.goto(`/c/${chat}`)));
  const message = (page: typeof a, text: string) =>
    page!.page.getByRole('article').filter({ hasText: text });

  // Reactions of both, seen by both. The newest message stays in view although it grows.
  await choose(message(a, 'Still true'), 'Fire');
  await choose(message(b, 'Still true'), 'Fire');
  for (const [person, names] of [
    [a, `${ben.name}, You|You, ${ben.name}`],
    [b, `${ann.name}, You|You, ${ann.name}`],
  ] as const) {
    const fire = message(person, 'Still true').getByRole('button', { name: new RegExp(names) });
    await expect(fire).toHaveText('🔥2');
    await expect(message(person, 'Still true').locator('.reactions')).toBeInViewport({ ratio: 1 });
  }

  // From the reply to the message it is about, however far back.
  const original = a!.page.locator(`#message-${first.id}`);
  await expect(original).toHaveCount(0);
  await message(a, 'Still true')
    .getByRole('button', { name: /The very first/ })
    .click();
  await expect(original).toBeInViewport();
  await expect(original).toContainText('The very first');

  // Unsending empties the reply on the other screen as well, even though it was sent long ago.
  await expect(message(b, 'Still true')).toContainText('The very first');
  a!.page.on('dialog', (dialog) => dialog.accept());
  await choose(original, 'Unsend');
  await expect(message(b, 'Still true')).toContainText('Message unsent');
  await expect(message(b, 'Still true')).not.toContainText('The very first');

  // A reply being written is dropped when its message disappears.
  await choose(message(a, 'Line 54'), 'Reply');
  const answering = a!.page.getByRole('group', { name: 'Replying to' });
  await expect(answering).toContainText('Line 54');
  await expect(a!.page.getByRole('textbox', { name: 'Message' })).toBeFocused();
  b!.page.on('dialog', (dialog) => dialog.accept());
  await choose(message(b, 'Line 54'), 'Unsend');
  await expect(answering).toBeHidden();
  await a!.page.keyboard.type('Never mind');
  await a!.page.keyboard.press('Enter');
  await expect(message(b, 'Never mind')).toBeVisible();
  for (const { problems } of [a!, b!]) expect(problems).toEqual([]);
  await Promise.all([ann.remove(), ben.remove()]);
});

test('a mouse can zoom too', async ({ browser }) => {
  const run = Date.now();
  const [ann, ben] = await Promise.all([
    createPerson(`Ann ${run}`, { photos: 2 }),
    createPerson(`Ben ${run}`),
  ]);
  const { id: chat } = await ann.client.post('/conversations', { immichUserId: ben.immichId });
  await send(ann, chat, { assetIds: ann.photos });
  const { page, problems } = await signIn(browser, ben.email, 'password');
  await page.goto(`/c/${chat}`);
  await page.getByRole('button', { name: 'Open photo' }).first().click();
  const viewer = page.getByRole('dialog', { name: 'Photo' });
  const photo = viewer.locator('.current img');
  await expect(photo).toHaveJSProperty('complete', true);
  const scale = () => photo.evaluate((node) => new DOMMatrix(getComputedStyle(node).transform).a);
  const { width, height } = page.viewportSize()!;
  await page.mouse.move(width / 2, height / 2);
  await page.mouse.wheel(0, -500);
  await expect.poll(scale).toBeGreaterThan(2);
  // Dragging moves it and does not close the viewer.
  const x = () => photo.evaluate((node) => new DOMMatrix(getComputedStyle(node).transform).e);
  const before = await x();
  await page.mouse.down();
  await page.mouse.move(width / 2 + 60, height / 2, { steps: 4 });
  await page.mouse.up();
  await expect.poll(x).toBeGreaterThan(before + 40);
  await page.mouse.wheel(0, 5000);
  await expect.poll(scale).toBe(1);
  await page.mouse.dblclick(width / 2, height / 2);
  await expect.poll(scale).toBeCloseTo(2.5, 1);
  await page.keyboard.press('-');
  await page.keyboard.press('-');
  await page.keyboard.press('-');
  await expect.poll(scale).toBe(1);
  await viewer.getByRole('button', { name: 'Next' }).click();
  await expect(viewer.getByText('2 / 2')).toBeVisible();
  // Beside the photo.
  const [w, h] = await photo.evaluate((node: HTMLImageElement) => [
    node.naturalWidth,
    node.naturalHeight,
  ]);
  const wide = w! / h! > width / height;
  await page.waitForTimeout(400);
  await page.mouse.click(wide ? width / 3 : 80, wide ? 80 : height / 3);
  await expect(viewer).toBeHidden();
  expect(problems).toEqual([]);
  await Promise.all([ann.remove(), ben.remove()]);
});
