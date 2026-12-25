import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { createPerson, send, type TestPerson } from '../integration/people.ts';
import { openChat, signIn } from './helpers.ts';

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
  await page.getByRole('link', { name: new RegExp(ben.name) }).click();
  await expect(newest(page)).toBeInViewport();
  await expectFits(page, 'chat');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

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
  await expectFits(page, 'photo');
  expect(problems).toEqual([]);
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

test('swiping moves between photos and closes them', async ({ browser }) => {
  const { page, problems } = await signIn(browser, ben.email, 'password');
  await openChat(page, ann.name);
  await page.getByRole('button', { name: 'Open photo' }).first().click();
  const photo = page.getByRole('dialog').locator('img');
  const source = () => photo.getAttribute('src');
  const swipe = (x: number, y: number, fingers = 1) =>
    photo.evaluate(
      (node, { x, y, fingers }) => {
        const fire = (type: string, clientX: number, clientY: number) => {
          const touches = Array.from({ length: fingers }, () => ({ clientX, clientY }));
          const event = new Event(type, { bubbles: true, cancelable: true });
          Object.assign(event, {
            touches: type === 'touchend' ? [] : touches,
            changedTouches: touches,
          });
          node.dispatchEvent(event);
        };
        fire('touchstart', 200, 300);
        fire('touchmove', 200 + x / 2, 300 + y / 2);
        fire('touchend', 200 + x, 300 + y);
      },
      { x, y, fingers },
    );

  const first = await source();
  await swipe(-120, 10);
  await expect.poll(source).not.toBe(first);
  const second = await source();
  await swipe(-30, 0); // Too short.
  await swipe(-120, 0, 2); // Two fingers zoom.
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

test('without a connection it says so, and keeps nothing private', async ({
  browser,
  browserName,
}) => {
  const { page } = await signIn(browser, ben.email, 'password');
  await waitForWorker(page);
  await page.getByRole('link', { name: new RegExp(ann.name) }).click();
  await expect(newest(page)).toBeVisible();
  await page.getByRole('button', { name: 'Open photo' }).first().click();
  await expect(page.getByRole('dialog').locator('img')).toBeVisible();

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
  await setVisible('visible', 1);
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
  const bell = page.getByRole('button', { name: 'Notifications on this device' });
  await expect(hint).toBeVisible();
  await expectFits(page, 'list with a hint');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await hint.getByRole('button', { name: 'Turn on' }).tap();
  await expect(bell).toHaveAttribute('aria-pressed', 'true');
  await expect(hint).toBeHidden();
  expect(calls).toEqual(['PUT 204']);

  // Stays on, and registers again in case the browser changed something.
  await page.reload();
  await expect(bell).toHaveAttribute('aria-pressed', 'true');
  expect(calls).toEqual(['PUT 204', 'PUT 204']);

  await bell.tap();
  await expect(bell).toHaveAttribute('aria-pressed', 'false');
  expect(calls.at(-1)).toBe('DELETE 204');
  await page.reload();
  await expect(bell).toHaveAttribute('aria-pressed', 'false');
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
  const deliver = (title: string) =>
    devtools.send('ServiceWorker.deliverPushMessage', {
      origin: new URL(page.url()).origin,
      registrationId,
      data: JSON.stringify({ title, conversationId: chatId, unread: 2 }),
    });
  const shown = () =>
    page.evaluate(async () =>
      (await (await navigator.serviceWorker.ready).getNotifications()).map(({ title }) => title),
    );
  await deliver('New message from Ann');
  await expect.poll(shown).toEqual(['New message from Ann']);
  // One per chat, not a pile.
  await deliver('New message from Ann again');
  await expect.poll(shown).toEqual(['New message from Ann again']);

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
  await expect.poll(shown).toHaveLength(1);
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
  const mute = page.getByRole('button', { name: 'Mute this chat' });
  await expect(mute).toHaveAttribute('aria-pressed', 'false');
  await mute.tap();
  await expect(mute).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('link', { name: 'Back to chats' }).click();
  await expect(link.getByRole('img', { name: 'Muted' })).toBeVisible();
  await expectFits(page, 'list');
  await page.reload();
  await link.click();
  await expect(mute).toHaveAttribute('aria-pressed', 'true');
  await mute.tap();
  await expect(mute).toHaveAttribute('aria-pressed', 'false');
  expect(problems).toEqual([]);
  await Promise.all([me.remove(), other.remove()]);
});
