import {
  expect,
  type Browser,
  type BrowserContextOptions,
  type Locator,
  type Page,
} from '@playwright/test';

const password = process.env.TEST_PASSWORD!;

export async function signIn(
  browser: Browser,
  name: string,
  how: 'sso' | 'password',
  options: BrowserContextOptions = {},
) {
  const page = await (await browser.newContext(options)).newPage();
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const { url } = message.location();
    // Tests running at the same time create and delete people, so a listed one can be gone already.
    if (/\/people\/[^/]+\/avatar$/.test(url) && message.text().includes('404')) return;
    // Only Chrome on Android knows this setting. Safari ignores it and says so.
    if (message.text().includes('interactive-widget')) return;
    problems.push(`${message.text()} ${url}`);
  });
  await page.goto('/');
  await expect(page).toHaveURL(/\/login$/);
  if (how === 'sso') {
    await page.getByRole('link', { name: /sign in|log ?in|authentik|oauth/i }).click();
    await page
      .locator('input[name=login]')
      .fill(name.includes('@') ? name : `${name}@example.test`);
    await page.locator('input[name=password]').fill(password);
    await page.locator('button[type=submit]').click();
  } else {
    await page.getByLabel('Email').fill(name.includes('@') ? name : `${name}@example.test`);
    await page.getByLabel('Password').fill(password);
    await page.getByRole('button', { name: 'Log in' }).click();
  }
  await expect(page.getByRole('heading', { name: 'Chats' })).toBeVisible();
  return { page, problems };
}

export const openChat = async (page: Page, name: string) => {
  await page.getByRole('button', { name: 'New chat' }).click();
  await page.getByRole('dialog').getByRole('button', { name, exact: true }).click();
  await expect(page.getByRole('heading', { name })).toBeVisible();
};

/** Opens the options of a message and picks one. */
export const choose = async (message: Locator, option: string) => {
  await message.hover();
  await message.getByRole('button', { name: 'Message options' }).click();
  await message
    .page()
    .getByRole('dialog', { name: 'Message options' })
    .getByRole('button', { name: option })
    .click();
};

type Spot = [x: number, y: number];
/**
 * Moves fingers across an element: one list of spots per finger, all of the same length. `hold` keeps
 * them down at the start. Both engines get the same events; phone.test.ts also uses real touches,
 * which only Chromium can imitate.
 */
export const touch = (target: Locator, fingers: Spot[][], hold = 0) =>
  target.evaluate(
    async (node, { fingers, hold }) => {
      const fire = (type: string, step: number) =>
        fingers.forEach((spots, id) => {
          const [clientX, clientY] = spots[step]!;
          node.dispatchEvent(
            new PointerEvent(type, {
              pointerId: id + 10,
              pointerType: 'touch',
              isPrimary: id === 0,
              button: type === 'pointermove' ? -1 : 0,
              clientX,
              clientY,
              bubbles: true,
              cancelable: true,
            }),
          );
        });
      const last = fingers[0]!.length - 1;
      fire('pointerdown', 0);
      if (hold) await new Promise((resolve) => setTimeout(resolve, hold));
      for (let step = 1; step <= last; step++) fire('pointermove', step);
      fire('pointerup', last);
    },
    { fingers, hold },
  );
