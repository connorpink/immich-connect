import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { createPerson, send, type TestPerson } from '../integration/people.ts';
import { choose, openChat, signIn, touch } from './helpers.ts';

let ann: TestPerson;
let ben: TestPerson;
let chatId: string;

test.beforeAll(async () => {
  const run = Date.now();
  [ann, ben] = await Promise.all([
    createPerson(`Ann ${run}`, { photos: 3 }),
    createPerson(`Ben ${run}`),
  ]);
  chatId = (await ann.client.post('/conversations', { immichUserId: ben.immichId })).id;
  for (let i = 1; i <= 25; i++) await send(ann, chatId, { body: `Line ${i}` });
  await send(ann, chatId, { body: 'Three photos', assetIds: ann.photos });
});
test.afterAll(() => Promise.all([ann?.remove(), ben?.remove()]));

const composer = (page: Page) => page.getByRole('textbox', { name: 'Message' });
const newest = (page: Page) => page.getByRole('article').getByText('Three photos');

/** Nothing sticks out sideways, and everything can be hit with a finger. */
async function expectFits(page: Page, where: string) {
  const { overflow, small } = await page.evaluate(() => ({
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    small: [...document.querySelectorAll('button, a')]
      .filter((node) => node.checkVisibility())
      .map((node) => ({ box: node.getBoundingClientRect(), text: node.outerHTML.slice(0, 90) }))
      .filter(({ box }) => box.width < 24 || box.height < 24)
      .map(({ text }) => text),
  }));
  expect(overflow, where).toBe(0);
  expect(small, where).toEqual([]);
}

/** The service worker is in charge from the first load after it was installed. */
async function waitForWorker(page: Page) {
  await page.evaluate(async () => void (await navigator.serviceWorker.ready));
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
}

test('every screen fits', async ({ browser }) => {
  const { page, problems } = await signIn(browser, ann.email, 'password');
  await expect(page.getByRole('link', { name: new RegExp(ben.name) })).toBeVisible();
  await expectFits(page, 'list');
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByRole('dialog', { name: 'Settings' })).toContainText(ann.email);
  await expectFits(page, 'settings');
  expect((await new AxeBuilder({ page }).analyze()).violations, 'settings').toEqual([]);
  await page.getByRole('button', { name: 'Signed-in devices' }).click();
  await expect(page.getByText('This device ·')).toBeVisible();
  await expectFits(page, 'devices');
  expect((await new AxeBuilder({ page }).analyze()).violations, 'devices').toEqual([]);
  for (const name of ['Signed-in devices', 'Settings'])
    await page.getByRole('dialog', { name }).getByRole('button', { name: 'Close' }).click();
  await page.getByRole('link', { name: new RegExp(ben.name) }).click();
  await expect(newest(page)).toBeInViewport();
  await expectFits(page, 'chat');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  for (const [option, dialog] of [
    ['Search', `Search ${ben.name}`],
    ['Photos and videos', 'Photos and videos'],
  ] as const) {
    await page.getByRole('button', { name: 'Chat options' }).click();
    await expectFits(page, 'chat options');
    await page.getByRole('button', { name: option, exact: true }).click();
    await expect(page.getByRole('dialog', { name: dialog })).toBeVisible();
    if (option === 'Search') {
      await page.getByRole('searchbox').fill('three');
      await expect(page.getByRole('dialog').locator('mark')).toHaveText('Three');
    } else await expect(page.getByRole('dialog').locator('img')).toHaveCount(3);
    await expectFits(page, option);
    expect((await new AxeBuilder({ page }).analyze()).violations, option).toEqual([]);
    await page.getByRole('button', { name: 'Close' }).click();
  }

  await page.getByRole('button', { name: 'Add photos' }).click();
  for (const name of ['Photos', 'People', 'Albums', 'From Immich']) {
    const tab = page.getByRole('tab', { name });
    // Visible without scrolling the row of tabs.
    await expect(tab).toBeInViewport({ ratio: 1 });
    await tab.click();
    await expectFits(page, name);
  }
  await page.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Open photo' }).first().click();
  await expect(page.getByRole('dialog').locator('.current img')).toBeVisible();
  await expectFits(page, 'photo');
  expect((await new AxeBuilder({ page }).analyze()).violations, 'photo').toEqual([]);
  await page.getByRole('dialog').getByRole('button', { name: 'Reply' }).click();
  await expect(page.getByRole('group', { name: 'Replying to' })).toBeVisible();
  await expectFits(page, 'answering a photo');
  expect((await new AxeBuilder({ page }).analyze()).violations, 'answering').toEqual([]);
  await choose(page.getByRole('article').last(), 'Edit');
  await expect(page.getByRole('group', { name: 'Editing' })).toBeVisible();
  await expectFits(page, 'editing');
  expect((await new AxeBuilder({ page }).analyze()).violations, 'editing').toEqual([]);
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Chat options' }).click();
  await page.getByRole('button', { name: 'Photos and videos' }).click();
  await page.getByRole('button', { name: 'Select' }).click();
  await page.getByRole('button', { name: 'Photo 2' }).click();
  await expectFits(page, 'selecting');
  expect((await new AxeBuilder({ page }).analyze()).violations, 'selecting').toEqual([]);
  expect(problems).toEqual([]);
});

test('new messages are marked, and the button to the latest fits', async ({ browser }) => {
  const [me, other] = await Promise.all([createPerson('Eve'), createPerson('Finn')]);
  const id = (await me.client.post('/conversations', { immichUserId: other.immichId })).id;
  for (let i = 1; i <= 25; i++) await send(other, id, { body: `New ${i}` });
  const { page, problems } = await signIn(browser, me.email, 'password');
  await page.goto(`/c/${id}`);
  await expect(page.getByText('New messages', { exact: true })).toBeInViewport();
  const latest = page.getByRole('button', { name: 'Go to the latest message, 25 new' });
  await expect(latest).toBeInViewport({ ratio: 1 });
  await expectFits(page, 'new messages');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await latest.tap();
  await expect(page.getByRole('article').getByText('New 25', { exact: true })).toBeInViewport();
  await expect(latest).toBeHidden();

  // On iOS a list goes on gliding after a swipe, whatever its position is set to, until it cannot
  // scroll. No browser here does that, so this imitates it.
  await page.locator('.messages').evaluate((node) => {
    let position = 300;
    const glide = () => {
      if (getComputedStyle(node).overflowY === 'hidden') return;
      node.scrollTop = position -= 0.5;
      if (position > 0) requestAnimationFrame(glide);
    };
    glide();
  });
  const button = page.getByRole('button', { name: 'Go to the latest message' });
  await button.tap();
  await expect(button).toBeHidden();
  await page.waitForTimeout(300);
  await expect(page.getByRole('article').getByText('New 25', { exact: true })).toBeInViewport();
  await expect(page.locator('.messages')).toHaveCSS('overflow-y', 'auto');
  expect(problems).toEqual([]);
  await Promise.all([me, other].map((person) => person.remove()));
});

test('long names and messages do not stretch the page', async ({ browser }) => {
  const words = 'A message like people really write them, going on for a while. '.repeat(5);
  const link = `https://example.com/${'x'.repeat(300)}`;
  const run = Date.now();
  const [me, other, third] = await Promise.all([
    createPerson('Dan'),
    createPerson(`Bartholomew Featherstonehaugh Cholmondeley ${run}${Math.random()}`),
    createPerson(`Unbroken${'n'.repeat(60)}`),
  ]);
  const start = async (path: string, json: unknown) => (await me.client.post(path, json)).id;
  const chat = await start('/conversations', { immichUserId: other.immichId });
  const group = await start('/groups', {
    title: 'A very long name for a group of three people',
    immichUserIds: [other.immichId, third.immichId],
  });
  await send(me, chat, { body: link });
  await send(other, chat, { body: words });
  await send(me, group, { body: link });

  const { page } = await signIn(browser, me.email, 'password');
  await expect(page.getByRole('link', { name: /A message like people/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'New chat' })).toBeInViewport({ ratio: 1 });
  await expectFits(page, 'list');
  await page.getByRole('button', { name: 'New chat' }).click();
  await expect(page.getByRole('dialog').getByRole('button', { name: other.name })).toBeVisible();
  await expectFits(page, 'new chat');
  for (const id of [chat, group]) {
    await page.goto(`/c/${id}`);
    await expect(page.getByRole('article').first()).toBeVisible();
    await expectFits(page, 'chat');
  }
  await page.getByRole('button', { name: '3 people' }).click();
  await expect(page.getByRole('dialog').getByText(third.name)).toBeVisible();
  await expectFits(page, 'group');
  await Promise.all([me, other, third].map((person) => person.remove()));
});

test("the phone's Back leaves the app, not back into the chat", async ({ browser }) => {
  const { page } = await signIn(browser, ben.email, 'password');
  const before = await page.evaluate(() => history.length);
  for (let i = 0; i < 3; i++) {
    await page.getByRole('link', { name: new RegExp(ann.name) }).click();
    await expect(newest(page)).toBeVisible();
    await page.getByRole('link', { name: 'Back to chats' }).click();
    await expect(page.getByRole('heading', { name: 'Chats' })).toBeVisible();
  }
  // Without going back properly, every visit would add two entries.
  expect(await page.evaluate(() => history.length)).toBe(before + 1);

  // Opened directly, for example from a link: there is no list to go back to.
  await page.goto(`/c/${chatId}`);
  await page.getByRole('link', { name: 'Back to chats' }).click();
  await expect(page.getByRole('heading', { name: 'Chats' })).toBeVisible();
});

test('typing works with an on-screen keyboard', async ({ browser }) => {
  const { page } = await signIn(browser, ben.email, 'password');
  await openChat(page, ann.name);
  await composer(page).tap();
  await page.keyboard.type('First');
  await page.keyboard.press('Enter');
  await page.keyboard.type('second');
  await expect(composer(page)).toHaveValue('First\nsecond');
  await page.getByRole('button', { name: 'Send', exact: true }).tap();
  await expect(page.getByRole('article').filter({ hasText: 'First second' })).toBeVisible();
  // The keyboard stays open for the next message.
  await expect(composer(page)).toBeFocused();
  await expect(composer(page)).toHaveValue('');
});

test('the keyboard covers neither the newest message nor the top', async ({ browser }) => {
  const { page } = await signIn(browser, ann.email, 'password');
  await page.getByRole('link', { name: new RegExp(ben.name) }).click();
  const last = page.getByRole('article').last();
  await expect(last).toBeInViewport();
  const { width, height } = page.viewportSize()!;
  const bottomOf = async (locator: ReturnType<typeof composer>) => {
    const box = (await locator.boundingBox())!;
    return box.y + box.height;
  };

  // Android makes the page smaller.
  await page.setViewportSize({ width, height: height - 300 });
  await expect(last).toBeInViewport();
  await page.setViewportSize({ width, height });
  await expect.poll(() => bottomOf(composer(page))).toBeGreaterThan(height - 100);
  await expect(last).toBeInViewport({ ratio: 1 });

  // iOS changes only what it reports as visible.
  await page.evaluate((visible) => {
    Object.defineProperty(visualViewport!, 'height', { value: visible, configurable: true });
    visualViewport!.dispatchEvent(new Event('resize'));
  }, height - 300);
  await expect.poll(() => bottomOf(composer(page))).toBeLessThanOrEqual(height - 300);
  await expect.poll(() => bottomOf(last)).toBeLessThanOrEqual(height - 300);
  await expect(page.getByRole('heading', { name: ben.name })).toBeInViewport();

  await page.evaluate(() => {
    Reflect.deleteProperty(visualViewport!, 'height');
    visualViewport!.dispatchEvent(new Event('resize'));
  });
  await expect.poll(() => bottomOf(composer(page))).toBeGreaterThan(height - 100);
});

test('the app moves above a keyboard that the phone reports late or not at all', async ({
  browser,
}) => {
  const { page } = await signIn(browser, ann.email, 'password');
  await page.getByRole('link', { name: new RegExp(ben.name) }).click();
  await expect(page.getByRole('article').last()).toBeInViewport();
  const { height } = page.viewportSize()!;
  const bottom = async () => {
    const box = (await composer(page).boundingBox())!;
    return box.y + box.height;
  };
  /** Changes what the phone reports, without an event unless one is named. */
  const report = (values: Record<string, number>, event?: string) =>
    page.evaluate(
      ([values, event]) => {
        for (const key of ['height', 'scale', 'offsetTop'])
          Reflect.deleteProperty(visualViewport!, key);
        for (const [key, value] of Object.entries(values))
          Object.defineProperty(visualViewport!, key, { value, configurable: true });
        if (event) visualViewport!.dispatchEvent(new Event(event));
      },
      [values, event] as const,
    );
  const expectAbove = () => expect.poll(bottom).toBeLessThanOrEqual(height - 300);
  const expectDown = () => expect.poll(bottom).toBeGreaterThan(height - 100);

  // The size changes after the message box got the focus, and no event says so.
  await composer(page).tap();
  await report({ height: height - 300 });
  await expectAbove();
  await composer(page).blur();
  await report({});
  await expectDown();

  // Later still: typing sets it right.
  await composer(page).tap();
  await page.waitForTimeout(1500);
  await report({ height: height - 300 });
  await page.keyboard.type('a');
  await expectAbove();
  await report({}, 'resize');
  await expectDown();

  // The phone zoomed in on the message box.
  await report({ height: (height - 300) / 1.1, scale: 1.1 }, 'resize');
  await expectAbove();
  // Only zoomed in, without a keyboard.
  await report({ height: height / 1.1, scale: 1.1 }, 'resize');
  await expectDown();

  // The phone slides the page up after the keyboard opened.
  await report({ height: height - 300 }, 'resize');
  await expectAbove();
  await page.evaluate(() => {
    const original = window.scrollTo;
    window.scrollTo = ((...to: [number, number]) => {
      document.body.dataset.scrolledTo = String(to);
      window.scrollTo = original;
    }) as typeof window.scrollTo;
  });
  await report({ height: height - 300, offsetTop: 200 }, 'scroll');
  await expect(page.locator('body')).toHaveAttribute('data-scrolled-to', '0,0');
});

test('swiping moves between photos and closes them', async ({ browser }) => {
  const { page, problems } = await signIn(browser, ben.email, 'password');
  await openChat(page, ann.name);
  await page.getByRole('button', { name: 'Open photo' }).first().click();
  const photo = page.getByRole('dialog').locator('.current img');
  const source = () => photo.getAttribute('src');
  const swipe = (x: number, y: number) =>
    touch(photo, [
      [
        [200, 300],
        [200 + x / 2, 300 + y / 2],
        [200 + x, 300 + y],
      ],
    ]);

  await expect(page.getByText('1 / 3')).toBeVisible();
  const first = await source();
  await swipe(-120, 10);
  await expect.poll(source).not.toBe(first);
  const second = await source();
  await swipe(-30, 0); // Too short.
  await swipe(20, -150); // Up does nothing.
  expect(await source()).toBe(second);
  await swipe(120, 0);
  await expect.poll(source).toBe(first);
  await swipe(120, 0); // Already the first.
  expect(await source()).toBe(first);
  await swipe(10, 150);
  await expect(page.getByRole('dialog')).toBeHidden();
  expect(problems).toEqual([]);
});

/** How much the open photo is enlarged, and where it was moved. */
const viewOf = (page: Page) =>
  page
    .getByRole('dialog')
    .locator('.current img')
    .evaluate((node) => {
      const { a, e, f } = new DOMMatrix(getComputedStyle(node).transform);
      return { scale: a, x: e, y: f };
    });

test('zooming into a photo enlarges only the photo', async ({ browser }) => {
  const { page, problems } = await signIn(browser, ben.email, 'password');
  // The test photos are small. Pretending otherwise makes the viewer ask for the full version.
  await page.route(/\/messages(\?.*)?$/, async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    const response = await route.fetch();
    const body = await response.json();
    for (const message of body.messages)
      for (const photo of message.photos) Object.assign(photo, { width: 4000, height: 3000 });
    await route.fulfill({ response, json: body });
  });
  await page.getByRole('link', { name: new RegExp(ann.name) }).click();
  await expect(newest(page)).toBeVisible();
  await page.getByRole('button', { name: 'Open photo' }).first().click();
  const photo = page.getByRole('dialog').locator('.current img');
  await expect(photo).toHaveJSProperty('complete', true);
  const scale = async () => (await viewOf(page)).scale;
  const { width, height } = page.viewportSize()!;
  const [x, y] = [width / 2, height / 2];
  const first = await photo.getAttribute('src');
  const full = page.waitForResponse(/\/full$/);

  // Two fingers spread to three times their distance.
  await touch(photo, [
    [
      [x - 30, y],
      [x - 60, y],
      [x - 90, y],
    ],
    [
      [x + 30, y],
      [x + 60, y],
      [x + 90, y],
    ],
  ]);
  await expect.poll(scale).toBeCloseTo(3, 1);
  expect((await full).status()).toBe(200);
  await expect(photo).toHaveAttribute('src', first!.replace('preview', 'full'));
  // The page itself and its buttons keep their size.
  expect(await page.evaluate(() => visualViewport!.scale)).toBeCloseTo(1, 2);

  // One finger now moves the photo instead of turning the page or closing it.
  const before = await viewOf(page);
  await touch(photo, [
    [
      [x, y],
      [x - 50, y],
      [x - 100, y],
    ],
  ]);
  await expect.poll(async () => (await viewOf(page)).x).toBeLessThan(before.x - 80);
  await touch(photo, [
    [
      [x, y],
      [x, y + 100],
      [x, y + 200],
    ],
  ]);
  await expect(page.getByText('1 / 3')).toBeAttached();

  // Squeezing goes back to the whole photo.
  await touch(photo, [
    [
      [x - 150, y],
      [x - 60, y],
      [x - 10, y],
    ],
    [
      [x + 150, y],
      [x + 60, y],
      [x + 10, y],
    ],
  ]);
  await expect.poll(() => viewOf(page)).toEqual({ scale: 1, x: 0, y: 0 });

  // A double tap zooms in on that spot, another one out. A single tap hides the buttons.
  const tap = () => touch(photo, [[[x + 50, y]]]);
  await tap();
  await tap();
  await expect.poll(scale).toBeCloseTo(2.5, 1);
  expect((await viewOf(page)).x).toBeLessThan(-50);
  await tap();
  await tap();
  await expect.poll(scale).toBe(1);
  const controls = page.getByRole('dialog').locator('.controls');
  await expect(controls).toHaveCSS('opacity', '1');
  await tap();
  await expect(controls).toHaveCSS('opacity', '0');
  await tap();
  await expect(controls).toHaveCSS('opacity', '1');

  // The next photo starts unzoomed.
  await tap();
  await tap();
  await expect.poll(scale).toBeGreaterThan(2);
  await page.keyboard.press('ArrowRight');
  await expect(page.getByText('2 / 3')).toBeVisible();
  expect(await scale()).toBe(1);
  expect(problems).toEqual([]);
});

test('a zoom loads the full photo once, and only after the fingers are gone', async ({
  browser,
}) => {
  const { page, problems } = await signIn(browser, ben.email, 'password');
  await page.route(/\/messages(\?.*)?$/, async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    const response = await route.fetch();
    const body = await response.json();
    for (const message of body.messages)
      for (const photo of message.photos) Object.assign(photo, { width: 4000, height: 3000 });
    await route.fulfill({ response, json: body });
  });
  // Unpacking a large photo holds up the screen. Doing that for every movement froze the app.
  await page.evaluate(() => {
    const { decode } = HTMLImageElement.prototype;
    Object.assign(window, { decodes: 0 });
    HTMLImageElement.prototype.decode = function () {
      (window as unknown as { decodes: number }).decodes++;
      return decode.call(this);
    };
  });
  let arrive = () => {};
  const arrived = new Promise<void>((resolve) => (arrive = resolve));
  await page.route(/\/full$/, async (route) => {
    await arrived;
    await route.continue();
  });
  await page.getByRole('link', { name: new RegExp(ann.name) }).click();
  await expect(newest(page)).toBeVisible();
  await page.getByRole('button', { name: 'Open photo' }).first().click();
  const photo = page.getByRole('dialog').locator('.current img');
  await expect(photo).toHaveJSProperty('complete', true);
  const { width, height } = page.viewportSize()!;
  const [x, y] = [width / 2, height / 2];
  const decodes = () => page.evaluate(() => (window as unknown as { decodes: number }).decodes);
  const finger = (type: string, pointerId: number, clientX: number) =>
    photo.dispatchEvent(type, {
      ...{ pointerId, clientX, clientY: y, pointerType: 'touch', bubbles: true },
      button: type === 'pointermove' ? -1 : 0,
    });

  await finger('pointerdown', 1, x - 30);
  await finger('pointerdown', 2, x + 30);
  for (let by = 40; by <= 100; by += 10) {
    await finger('pointermove', 1, x - by);
    await finger('pointermove', 2, x + by);
  }
  await expect.poll(async () => (await viewOf(page)).scale).toBeGreaterThan(3);
  // Held still, but not let go yet.
  await page.waitForTimeout(700);
  expect(await decodes()).toBe(0);
  await finger('pointerup', 1, x - 100);
  await finger('pointerup', 2, x + 100);
  await expect.poll(decodes).toBe(1);

  // Moving the photo while the full one is still on its way does not ask again.
  await touch(photo, [
    [
      [x, y],
      [x - 40, y],
      [x - 80, y],
    ],
  ]);
  await page.waitForTimeout(700);
  expect(await decodes()).toBe(1);
  arrive();
  await expect(photo).toHaveAttribute('src', /\/full$/);
  expect(await decodes()).toBe(1);
  expect(problems).toEqual([]);
});

/** Real touches, which only Chromium can imitate: one list of spots per step. */
async function realFingers(page: Page) {
  const devtools = await page.context().newCDPSession(page);
  return async (...steps: [number, number][][]) => {
    for (const [i, points] of steps.entries())
      await devtools.send('Input.dispatchTouchEvent', {
        type: i ? 'touchMove' : 'touchStart',
        touchPoints: points.map(([x, y], id) => ({ x, y, id })),
      });
    await devtools.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
}
/** Many small steps, as a finger makes them. */
const line = (from: [number, number], to: [number, number]) =>
  Array.from({ length: 11 }, (_, i): [number, number] => [
    from[0] + ((to[0] - from[0]) * i) / 10,
    from[1] + ((to[1] - from[1]) * i) / 10,
  ]);

/** Whether the app keeps the browser from acting on fingers that move across this element. */
const isHeld = (target: Locator, count: number) =>
  target.evaluate((node, touches) => {
    const event = new Event('touchmove', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'touches', { value: Array(touches).fill({}) });
    return !node.dispatchEvent(event);
  }, count);

test('the page stays put like an app, and long lists still scroll', async ({
  browser,
  browserName,
}) => {
  const [me, other] = await Promise.all([createPerson('Lea'), createPerson(`Tom ${Date.now()}`)]);
  const { id } = await me.client.post('/conversations', { immichUserId: other.immichId });
  await send(other, id, { body: 'Only line' });
  const { page, problems } = await signIn(browser, me.email, 'password');
  const list = page.getByRole('navigation', { name: 'Chats' });
  const title = page.getByRole('heading', { name: 'Chats' });
  const bottom = page.getByRole('button', { name: 'Settings' });
  await expect(list.getByRole('link')).toHaveCount(1);
  const pageState = () =>
    page.evaluate(() => ({
      scale: Math.round(visualViewport!.scale * 100) / 100,
      top: Math.round(scrollY + visualViewport!.offsetTop),
      spare: document.documentElement.scrollHeight - document.documentElement.clientHeight,
    }));
  const still = { scale: 1, top: 0, spare: 0 };
  const { width, height } = page.viewportSize()!;
  const spread = () => {
    const left = line([width / 2 - 20, height / 2], [width / 2 - 150, height / 2]);
    const right = line([width / 2 + 20, height / 2], [width / 2 + 150, height / 2]);
    return left.map((point, i) => [point, right[i]!]);
  };
  const real = browserName === 'chromium' ? await realFingers(page) : null;

  await real?.(...spread());
  await real?.(...line([width / 2, 40], [width / 2, 500]).map((point) => [point]));
  expect(await pageState()).toEqual(still);
  // A list that fits has nothing to scroll, so no drag moves anything.
  for (const part of [title, list, list.getByRole('link'), bottom])
    expect(await isHeld(part, 1)).toBe(true);
  expect(await isHeld(list, 2)).toBe(true);
  // Safari's own event for zooming, in case it zooms anyway.
  expect(
    await list.evaluate((node) =>
      node.dispatchEvent(new Event('gesturestart', { bubbles: true, cancelable: true })),
    ),
  ).toBe(false);
  await expect(page.locator('html')).toHaveCSS('touch-action', 'pan-x pan-y');

  // The same inside a chat and in a dialog on top of the page.
  await list.getByRole('link').tap();
  await expect(page.getByRole('article')).toBeVisible();
  expect(await isHeld(page.getByRole('article'), 1)).toBe(true);
  expect(await isHeld(page.getByRole('article'), 2)).toBe(true);
  await real?.(...spread());
  expect(await pageState()).toEqual(still);
  // Dragging inside the text being written moves the cursor, so that is left alone.
  await composer(page).tap();
  expect(await isHeld(composer(page), 1)).toBe(false);
  expect(await isHeld(composer(page), 2)).toBe(true);
  await page.getByRole('link', { name: 'Back to chats' }).tap();
  await page.getByRole('button', { name: 'New chat' }).tap();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(await isHeld(page.getByRole('dialog').getByRole('heading').first(), 1)).toBe(true);
  await real?.(...spread());
  expect(await pageState()).toEqual(still);
  await page.getByRole('button', { name: 'Close' }).tap();

  // More chats than fit: the list scrolls, and the rest of the page stays where it is.
  for (let i = 0; i < 18; i++)
    await me.client.post('/groups', { title: `Group ${i}`, immichUserIds: [other.immichId] });
  await expect(list.getByRole('link')).toHaveCount(19);
  const scrolled = () => list.evaluate((node) => node.scrollTop);
  expect(await isHeld(list.getByRole('link').first(), 1)).toBe(false);
  expect(await isHeld(list, 2)).toBe(true);
  expect(await isHeld(title, 1)).toBe(true);
  if (real) {
    await real(...line([width / 2, 550], [width / 2, 250]).map((point) => [point]));
    await expect.poll(scrolled).toBeGreaterThan(150);
  } else await list.evaluate((node) => (node.scrollTop = node.scrollHeight));
  await expect(title).toBeInViewport({ ratio: 1 });
  await expect(bottom).toBeInViewport({ ratio: 1 });
  expect(await pageState()).toEqual(still);
  expect(problems).toEqual([]);
  await Promise.all([me.remove(), other.remove()]);
});

test('real fingers zoom, swipe and answer too', async ({ browser, browserName }) => {
  test.skip(browserName !== 'chromium', 'only Chromium can imitate real touches');
  const { page, problems } = await signIn(browser, ben.email, 'password');
  await page.getByRole('link', { name: new RegExp(ann.name) }).click();
  await expect(newest(page)).toBeInViewport();
  const fingers = await realFingers(page);

  const box = (await newest(page).boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await fingers(...line([x, y], [x + 120, y + 4]).map((point) => [point]));
  const answering = page.getByRole('group', { name: 'Replying to' });
  await expect(answering).toContainText('Three photos');
  // Chrome ignores a tap that follows a swipe faster than any person could.
  await page.waitForTimeout(400);
  await answering.getByRole('button', { name: 'Cancel reply' }).tap();
  await expect(answering).toBeHidden();

  // Moving up and down still scrolls the chat.
  const position = () =>
    page.locator('.messages').evaluate((node) => node.scrollHeight - node.scrollTop);
  const before = await position();
  await fingers(...line([x, 300], [x, 600]).map((point) => [point]));
  await expect.poll(position).toBeGreaterThan(before + 100);
  await expect(answering).toBeHidden();
  await newest(page).scrollIntoViewIfNeeded();

  await page.getByRole('button', { name: 'Open photo' }).first().tap();
  await expect(page.getByRole('dialog').locator('.current img')).toBeVisible();
  const left = line([180, 400], [80, 400]);
  const right = line([220, 400], [320, 400]);
  await fingers(...left.map((point, i) => [point, right[i]!]));
  await expect.poll(async () => (await viewOf(page)).scale).toBeGreaterThan(3);
  expect(await page.evaluate(() => visualViewport!.scale)).toBeCloseTo(1, 2);
  await page.keyboard.press('0');
  await expect.poll(async () => (await viewOf(page)).scale).toBe(1);
  await fingers(...line([300, 400], [80, 400]).map((point) => [point]));
  await expect(page.getByText('2 / 3')).toBeVisible();
  await fingers(...line([200, 300], [200, 600]).map((point) => [point]));
  await expect(page.getByRole('dialog')).toBeHidden();
  expect(problems).toEqual([]);
});

test('holding a message opens its options, pulling it answers', async ({ browser }) => {
  const [me, other] = await Promise.all([
    createPerson('Mia', { photos: 1 }),
    createPerson(`Zoe ${Date.now()}${Math.random()}`),
  ]);
  const { id } = await me.client.post('/conversations', { immichUserId: other.immichId });
  await send(other, id, { body: 'Dinner at eight?' });
  await send(me, id, { body: 'My picture', assetIds: me.photos });
  const { page, problems } = await signIn(browser, me.email, 'password');
  await page.goto(`/c/${id}`);
  // The reply to it, further down, contains the same text.
  const question = page.getByRole('article').filter({ hasText: 'Dinner at eight?' }).first();
  const options = page.getByRole('dialog', { name: 'Message options' });
  const spot = async (target: Locator) => {
    const box = (await target.boundingBox())!;
    return [box.x + 20, box.y + box.height / 2] as [number, number];
  };

  // On the photo, holding must not open the photo as well.
  const picture = page.getByRole('button', { name: 'Open photo' });
  await touch(picture, [[await spot(picture)]], 600);
  await picture.dispatchEvent('click', { detail: 1 });
  await expect(options).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect(options.getByRole('button')).toHaveText([
    ...['❤️', '👍', '👎', '😂', '😮', '😢', '🔥'],
    '', // More emojis
    'Reply',
    'Add to album',
    'Copy text',
    'Edit',
    'Unsend',
  ]);
  await expect(options.getByRole('button', { name: 'Unsend' })).toBeInViewport({ ratio: 1 });
  await expectFits(page, 'message options');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.keyboard.press('Escape');

  const [x, y] = await spot(question);
  await touch(question, [[[x, y]]]);
  await expect(options).toBeHidden();
  await touch(question, [[[x, y]]], 600);
  await options.getByRole('button', { name: 'Love' }).tap();
  const heart = question.getByRole('button', { name: '❤️ You' });
  await expect(heart).toBeVisible();
  await expect(options).toBeHidden();

  // Too short, to the left, and up: nothing. Far enough to the right: a reply.
  const answering = page.getByRole('group', { name: 'Replying to' });
  for (const [dx, dy] of [
    [30, 0],
    [-120, 0],
    [20, -120],
  ] as const)
    await touch(question, [
      [
        [x, y],
        [x + dx / 2, y + dy / 2],
        [x + dx, y + dy],
      ],
    ]);
  await expect(answering).toBeHidden();
  await touch(question, [
    [
      [x, y],
      [x + 40, y],
      [x + 90, y + 5],
    ],
  ]);
  await expect(answering).toContainText('Dinner at eight?');
  await expect(composer(page)).toBeFocused();
  await expectFits(page, 'replying');
  await composer(page).fill('Yes!');
  await page.getByRole('button', { name: 'Send', exact: true }).tap();
  await expect(answering).toBeHidden();
  const answer = page.getByRole('article').filter({ hasText: 'Yes!' });
  await expect(answer).toContainText('Dinner at eight?');
  await expectFits(page, 'reply');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  // Once more takes the reaction back.
  await choose(question, 'Love');
  await expect(heart).toBeHidden();

  // Any other emoji: found by a word, or typed with the phone's own keyboard.
  const picker = page.getByRole('dialog', { name: 'Choose a reaction' });
  const search = picker.getByRole('searchbox', { name: 'Search emojis' });
  await choose(question, 'More emojis');
  await expect(picker.getByRole('button', { name: 'grinning face', exact: true })).toBeVisible();
  await expectFits(page, 'emojis');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await search.fill('nothing like this');
  await expect(picker.getByRole('status')).toContainText('Nothing found');
  await search.fill('piz');
  await picker.getByRole('button', { name: 'pizza' }).tap();
  await expect(picker).toBeHidden();
  await expect(question.getByRole('button', { name: '🍕 You' })).toBeVisible();
  await choose(question, 'More emojis');
  await search.fill('👍🏽');
  await picker.getByRole('button', { name: '👍🏽' }).tap();
  await expect(question.getByRole('button', { name: '👍🏽 You' })).toBeVisible();
  await expect(question.getByRole('button', { name: '🍕' })).toBeHidden();
  await choose(question, 'Your reaction 👍🏽');
  await expect(question.getByRole('button', { name: '👍🏽' })).toBeHidden();
  expect(problems).toEqual([]);
  await Promise.all([me.remove(), other.remove()]);
});

test('without a connection it says so, and keeps nothing private', async ({
  browser,
  browserName,
}) => {
  const { page } = await signIn(browser, ben.email, 'password');
  await waitForWorker(page);
  await page.getByRole('link', { name: new RegExp(ann.name) }).click();
  await expect(newest(page)).toBeVisible();
  await page.getByRole('button', { name: 'Open photo' }).first().click();
  await expect(page.getByRole('dialog').locator('.current img')).toBeVisible();

  const stored = await page.evaluate(async () => {
    const paths: string[] = [];
    for (const name of await caches.keys())
      for (const { url } of await (await caches.open(name)).keys())
        paths.push(new URL(url).pathname);
    return paths;
  });
  expect(stored).toContain('/offline.html');
  const appCode =
    /^\/(_app\/immutable\/|offline\.html$|manifest\.webmanifest$|icons\/petals\/[a-z0-9-]+\.(svg|png)$)/;
  expect(stored.filter((path) => !appCode.test(path))).toEqual([]);

  // Playwright cannot take its Safari engine offline in a way service workers notice.
  if (browserName === 'webkit') return;
  await page.context().setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'No connection' })).toBeVisible();
  await expect(page.locator('img')).not.toHaveJSProperty('naturalWidth', 0);
  await expect(newest(page)).toBeHidden();
  await page.context().setOffline(false);
  await page.getByRole('link', { name: 'Try again' }).click();
  await expect(newest(page)).toBeVisible();
});

test('can be installed', async ({ browser, browserName }) => {
  const { page } = await signIn(browser, ann.email, 'password');
  await waitForWorker(page);
  const manifest = await (await page.request.get('/manifest.webmanifest')).json();
  const icons = [
    ...manifest.icons.filter(({ type }: { type: string }) => type === 'image/png'),
    { src: '/icons/petals/apple-touch-icon.png', sizes: '180x180' },
  ];
  expect(icons).toHaveLength(4);
  for (const { src, sizes } of icons) {
    const actual = await page.evaluate(async (src) => {
      const image = await createImageBitmap(await (await fetch(src)).blob());
      return `${image.width}x${image.height}`;
    }, src);
    expect(actual, src).toBe(sizes);
  }
  // Proxies such as Cloudflare must not hold on to files that change with an update.
  const rule = async (path: string) =>
    (await page.request.get(path)).headers()['cache-control'] ?? '';
  for (const path of [
    '/service-worker.js',
    '/manifest.webmanifest',
    '/icons/petals/icon.svg',
    '/login',
  ])
    expect(await rule(path), path).toContain('no-cache');
  const code = await page.locator('link[href*="/immutable/"]').first().getAttribute('href');
  expect(await rule(code!)).toContain('immutable');
  expect(await rule('/api/v1/conversations')).toBe('no-store');

  if (browserName !== 'chromium') return;
  const devtools = await page.context().newCDPSession(page);
  const { errors } = await devtools.send('Page.getAppManifest');
  expect(errors).toEqual([]);
  const { installabilityErrors } = await devtools.send('Page.getInstallabilityErrors');
  // Playwright's browser contexts count as private windows, which cannot install anything.
  expect(installabilityErrors.filter(({ errorId }) => errorId !== 'in-incognito')).toEqual([]);
});

test('offers to install itself, until dismissed', async ({ browser, browserName }) => {
  const { page } = await signIn(browser, ann.email, 'password');
  const hint = page.getByRole('region', { name: 'Install Connect' });
  await expect(hint).toBeHidden();
  if (browserName === 'webkit') {
    // Only Safari on a real iPhone has this.
    await page.addInitScript(() => Object.assign(navigator, { standalone: false }));
    await page.reload();
    await expect(hint).toContainText('Add to Home Screen');
  } else {
    const offer = () =>
      page.evaluate(() => {
        const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
          prompt: () => Promise.resolve(document.body.setAttribute('data-prompted', '')),
        });
        window.dispatchEvent(event);
      });
    await offer();
    await hint.getByRole('button', { name: 'Install' }).click();
    await expect(page.locator('body')).toHaveAttribute('data-prompted', '');
    await expect(hint).toBeHidden();
    await offer();
  }
  await hint.getByRole('button', { name: 'Do not show again' }).click();
  await expect(hint).toBeHidden();
  await page.reload();
  await expect(page.getByRole('link', { name: new RegExp(ben.name) })).toBeVisible();
  await expect(hint).toBeHidden();
});

test('catches up after sleeping and after an outage', async ({ browser }) => {
  const { page } = await signIn(browser, ben.email, 'password');
  await openChat(page, ann.name);
  const message = (text: string) => page.getByRole('article').filter({ hasText: text });
  const setVisible = (state: string, minutesLater: number) =>
    page.evaluate(
      ({ state, minutesLater }) => {
        const now = Date.now;
        Date.now = () => now() + minutesLater * 60_000;
        Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
      },
      { state, minutesLater },
    );

  const reopened = page.waitForRequest(/\/api\/v1\/events$/);
  await setVisible('hidden', 0);
  await setVisible('visible', 1);
  await reopened;
  const awake = `Awake ${Date.now()}`;
  await send(ann, chatId, { body: awake });
  await expect(message(awake)).toBeVisible();

  // A proxy answers with an error page while Connect restarts. Browsers do not retry after that.
  await page.route(/\/api\/v1\/events$/, (route) => route.fulfill({ status: 502 }));
  await setVisible('hidden', 0);
  // Coming back fetches what is new. That must be over, or it could already bring the next message.
  const caughtUp = page.waitForResponse(/\/conversations\/[^/]+\/messages/);
  await setVisible('visible', 1);
  await (await caughtUp).finished();
  await expect(page.getByText('Reconnecting…').filter({ visible: true })).toBeVisible();
  const missed = `Missed ${Date.now()}`;
  await send(ann, chatId, { body: missed });
  await expect(message(missed)).toBeHidden();
  await page.unroute(/\/api\/v1\/events$/);
  await expect(message(missed)).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText('Reconnecting…').filter({ visible: true })).toBeHidden();
});

/** Headless browsers have no push service, so this replaces only the registration with one. */
async function fakeRegistration(page: Page) {
  await page.context().grantPermissions(['notifications']);
  await page.addInitScript(() => {
    let current: unknown = null;
    PushManager.prototype.getSubscription = async () => current as PushSubscription | null;
    PushManager.prototype.subscribe = async (options) => {
      const key = String(options!.applicationServerKey).replaceAll('-', '+').replaceAll('_', '/');
      const bytes = Uint8Array.from(atob(key), (letter) => letter.charCodeAt(0));
      const endpoint = `https://push.invalid/${crypto.randomUUID()}`;
      current = {
        endpoint,
        options: { applicationServerKey: bytes.buffer },
        toJSON: () => ({ endpoint, keys: { p256dh: 'A'.repeat(87), auth: 'A'.repeat(22) } }),
        unsubscribe: async () => ((current = null), true),
      };
      return current as PushSubscription;
    };
  });
}

test('notifications are turned on and off for this device', async ({ browser, browserName }) => {
  test.skip(browserName !== 'chromium', 'only Chromium can allow notifications in a test');
  const { page, problems } = await signIn(browser, ben.email, 'password');
  await fakeRegistration(page);
  const calls: string[] = [];
  page.on('response', (response) => {
    if (response.url().endsWith('/push/subscription'))
      calls.push(`${response.request().method()} ${response.status()}`);
  });
  await page.reload();
  const hint = page.getByRole('region', { name: 'Notifications' });
  const toggle = page.getByRole('switch', { name: 'Notifications on this device' });
  const openSettings = () => page.getByRole('button', { name: 'Settings' }).tap();
  await expect(hint).toBeVisible();
  await expectFits(page, 'list with a hint');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await hint.getByRole('button', { name: 'Turn on' }).tap();
  await expect(hint).toBeHidden();
  await openSettings();
  await expect(toggle).toBeChecked();
  expect(calls).toEqual(['PUT 204']);

  // Stays on, and registers again in case the browser changed something.
  await page.reload();
  await openSettings();
  await expect(toggle).toBeChecked();
  expect(calls).toEqual(['PUT 204', 'PUT 204']);

  await toggle.tap();
  await expect(toggle).not.toBeChecked();
  expect(calls.at(-1)).toBe('DELETE 204');
  await page.reload();
  await openSettings();
  await expect(toggle).not.toBeChecked();
  expect(calls).toHaveLength(3);
  expect(problems).toEqual([]);
});

test('a notification opens its chat, and goes away once read', async ({ browser, browserName }) => {
  test.skip(browserName !== 'chromium', 'only Chromium can deliver a push message in a test');
  const { page, problems } = await signIn(browser, ben.email, 'password');
  await page.context().grantPermissions(['notifications']);
  await waitForWorker(page);
  const devtools = await page.context().newCDPSession(page);
  const registered = new Promise<string>((resolve) =>
    devtools.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => {
      if (registrations[0]) resolve(registrations[0].registrationId);
    }),
  );
  await devtools.send('ServiceWorker.enable');
  const registrationId = await registered;
  const shown = () =>
    page.evaluate(async () =>
      (await (await navigator.serviceWorker.ready).getNotifications()).map(({ title }) => title),
    );
  /** Again if needed: on a busy computer, Chrome sometimes drops a message from its own tools. */
  const deliver = (title: string) =>
    expect(async () => {
      await devtools.send('ServiceWorker.deliverPushMessage', {
        origin: new URL(page.url()).origin,
        registrationId,
        data: JSON.stringify({ title, conversationId: chatId, unread: 2 }),
      });
      // One per chat, not a pile.
      await expect.poll(shown, { timeout: 1500 }).toEqual([title]);
    }).toPass({ timeout: 15_000 });
  await deliver('New message from Ann');
  await deliver('New message from Ann again');

  const [worker] = page.context().serviceWorkers();
  await worker!.evaluate(async () => {
    const scope = globalThis as unknown as {
      registration: ServiceWorkerRegistration;
      dispatchEvent(event: Event): boolean;
      NotificationEvent: new (type: string, init: object) => Event;
    };
    const [notification] = await scope.registration.getNotifications();
    scope.dispatchEvent(new scope.NotificationEvent('notificationclick', { notification }));
  });
  await expect(page).toHaveURL(new RegExp(`/c/${chatId}$`));
  await expect(newest(page)).toBeVisible();
  await expect.poll(shown).toEqual([]);

  await deliver('New message from Ann');
  await send(ann, chatId, { body: 'Read at once' });
  await expect(page.getByRole('article').getByText('Read at once')).toBeVisible();
  await expect.poll(shown).toEqual([]);
  expect(problems).toEqual([]);
});

test('a chat can be muted', async ({ browser }) => {
  const [me, other] = await Promise.all([
    createPerson('Mia'),
    createPerson(`Noisy ${Date.now()}${Math.random()}`),
  ]);
  await me.client.post('/conversations', { immichUserId: other.immichId });
  const { page, problems } = await signIn(browser, me.email, 'password');
  const link = page.getByRole('link', { name: new RegExp(other.name) });
  await link.click();
  const muted = page.getByRole('main').getByRole('img', { name: 'Muted' });
  const pick = async (option: string) => {
    await page.getByRole('button', { name: 'Chat options' }).tap();
    const menu = page.getByRole('dialog', { name: 'Chat options' });
    await menu.getByRole('button', { name: option }).tap();
  };
  await pick('Mute');
  await expect(muted).toBeVisible();
  await expectFits(page, 'muted chat');
  await page.getByRole('link', { name: 'Back to chats' }).click();
  await expect(link.getByRole('img', { name: 'Muted' })).toBeVisible();
  await expectFits(page, 'list');
  await page.reload();
  await link.click();
  await expect(muted).toBeVisible();
  await pick('Unmute');
  await expect(muted).toBeHidden();
  expect(problems).toEqual([]);
  await Promise.all([me.remove(), other.remove()]);
});
