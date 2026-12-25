import { expect, type Browser, type Page } from '@playwright/test';

const password = process.env.TEST_PASSWORD!;

export async function signIn(browser: Browser, name: string, how: 'sso' | 'password') {
  const page = await (await browser.newContext()).newPage();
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
