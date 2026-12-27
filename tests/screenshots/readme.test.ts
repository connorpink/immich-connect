/** Takes the pictures for the README: an invented family with stock photos. */
import {
  test,
  expect,
  type Browser,
  type BrowserContextOptions,
  type Page,
} from '@playwright/test';
import pg from 'pg';
import { signIn } from '../e2e/helpers.ts';
import { gateway, raw, sdk } from '../integration/helpers.ts';
import { createPerson, send, type TestPerson } from '../integration/people.ts';
import { samplePhoto, type SamplePhoto } from './sample-photos.ts';

const people: TestPerson[] = [];
const ids = new Map<SamplePhoto, string>();
let maya: TestPerson, withTheo: string;

/** Adds photos to someone's library, the first one taken last. */
async function upload(person: TestPerson, names: SamplePhoto[], newest: string) {
  for (const [index, name] of names.entries()) {
    const taken = new Date(Date.parse(newest) - index * 5 * 3_600_000).toISOString();
    const { id } = await sdk.uploadAsset(
      {
        assetMediaCreateDto: {
          assetData: await samplePhoto(name),
          fileCreatedAt: taken,
          fileModifiedAt: taken,
        },
      },
      raw(person.immich.token),
    );
    ids.set(name, id);
  }
  const credential = { type: 'session', token: person.immich.token } as const;
  for (const name of names)
    await expect
      .poll(
        () =>
          gateway
            .openMedia(credential, ids.get(name)!, 'preview')
            .then((response) => response.body?.cancel().then(() => true))
            .catch(() => false),
        { timeout: 30_000 },
      )
      .toBe(true);
}

const album = (person: TestPerson, albumName: string, names: SamplePhoto[]) =>
  sdk.createAlbum(
    { createAlbumDto: { albumName, assetIds: names.map((name) => ids.get(name)!) } },
    raw(person.immich.token),
  );
const portrait = async (person: TestPerson, name: SamplePhoto) =>
  sdk.createProfileImage(
    { createProfileImageDto: { file: await samplePhoto(name) } },
    raw(person.immich.token),
  );
const chat = async (from: TestPerson, to: TestPerson) =>
  (await from.client.post('/conversations', { immichUserId: to.immichId })).id as string;

test.beforeAll(async () => {
  test.setTimeout(120_000);
  for (const name of ['Maya', 'Theo', 'Nora', 'Grandpa']) people.push(await createPerson(name));
  const [theo, nora, grandpa] = people.slice(1) as [TestPerson, TestPerson, TestPerson];
  maya = people[0]!;

  const camping = ['sunrise', 'night', 'tent', 'rocks', 'lake', 'mist', 'trail'] as const;
  const sea = ['sunset', 'sail', 'yacht', 'pebbles', 'palms', 'dusk'] as const;
  const kitchen = ['berries', 'sundae', 'kitchen'] as const;
  await upload(maya, [...camping], '2026-09-20T07:00:00Z');
  await upload(maya, [...sea], '2026-08-11T19:00:00Z');
  await upload(maya, [...kitchen], '2026-07-05T10:00:00Z');
  await upload(theo, ['pancakes', 'cone'], '2026-09-21T09:00:00Z');
  await upload(nora, ['kite', 'cat', 'grass'], '2026-09-19T09:00:00Z');
  await upload(grandpa, ['vine', 'harvest', 'market'], '2026-09-18T09:00:00Z');
  await album(maya, 'Camping weekend', [...camping]);
  await album(maya, 'Two weeks by the sea', [...sea]);
  await album(maya, 'Kitchen experiments', [...kitchen]);
  await portrait(maya, 'sail');
  await portrait(theo, 'cone');
  await portrait(nora, 'cat');
  await portrait(grandpa, 'market');

  const withNora = await chat(nora, maya);
  await send(nora, withNora, { body: 'Guess who took my chair', assetIds: [ids.get('cat')!] });
  const withGrandpa = await chat(grandpa, maya);
  await send(grandpa, withGrandpa, {
    body: 'First ones of the year!',
    assetIds: [ids.get('vine')!, ids.get('harvest')!],
  });
  const family = (
    await maya.client.post('/groups', {
      title: 'Family',
      immichUserIds: [theo, nora, grandpa].map((person) => person.immichId),
    })
  ).id;
  await send(nora, family, { body: 'Finally enough wind today', assetIds: [ids.get('kite')!] });

  withTheo = await chat(theo, maya);
  await send(theo, withTheo, { body: 'Breakfast is ready', assetIds: [ids.get('pancakes')!] });
  await send(theo, withTheo, { body: 'Did the camping photos turn out?' });
  const trip = await send(maya, withTheo, {
    body: 'Here is the whole weekend. I still think about that sky.',
    assetIds: camping.map((name) => ids.get(name)!),
  });
  await theo.client.json(`/messages/${trip.id}/reaction`, { method: 'PUT', json: { emoji: '❤️' } });
  const { seq } = await send(theo, withTheo, {
    body: 'This one goes on the wall',
    replyTo: trip.id,
    replyPhoto: trip.photos[1].id,
  });
  await maya.client.code('POST', `/conversations/${withTheo}/read`, { seq });

  // Spread over a morning, so that the pictures do not depend on when they were taken.
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  for (const [id, end] of [
    [withTheo, '2026-09-21T09:48:00Z'],
    [family, '2026-09-21T08:15:00Z'],
    [withGrandpa, '2026-09-20T17:30:00Z'],
    [withNora, '2026-09-19T12:00:00Z'],
  ])
    await db.query(
      `update messages set created_at = $2::timestamptz - interval '7 minutes' *
        ((select max(seq) from messages where conversation_id = $1) - seq)
       where conversation_id = $1`,
      [id, end],
    );
  await db.end();
});
test.afterAll(() => Promise.all(people.map((person) => person.remove())));

/** Waits until every picture in view is there. */
const loaded = (page: Page) =>
  expect
    .poll(() =>
      page.evaluate(() =>
        [...document.images].every((image) => {
          const { top, bottom } = image.getBoundingClientRect();
          return bottom < 0 || top > innerHeight || (image.complete && image.naturalWidth > 0);
        }),
      ),
    )
    .toBe(true);
async function shoot(page: Page, name: string) {
  await page.waitForLoadState('networkidle');
  await loaded(page);
  const path = `docs/screenshots/${name}.jpg`;
  await page.screenshot({ path, type: 'jpeg', quality: 88, animations: 'disabled' });
}
async function open(browser: Browser, options: BrowserContextOptions) {
  const { page } = await signIn(browser, maya.email, 'password', { timezoneId: 'UTC', ...options });
  await page.clock.setFixedTime('2026-09-21T10:00:00Z');
  await page.reload();
  return page;
}

for (const colorScheme of ['light', 'dark'] as const)
  test(`a chat on a computer, ${colorScheme}`, async ({ browser }) => {
    const viewport = { width: 1200, height: 820 };
    const page = await open(browser, { viewport, colorScheme, deviceScaleFactor: 1.5 });
    await page.goto(`/c/${withTheo}`);
    await expect(page.getByText('This one goes on the wall').last()).toBeVisible();
    await shoot(page, `chat-${colorScheme}`);
  });

test('a phone', async ({ browser }) => {
  const viewport = { width: 390, height: 800 };
  const page = await open(browser, { viewport, deviceScaleFactor: 2, hasTouch: true });
  await shoot(page, 'phone-chats');

  await page.goto(`/c/${withTheo}`);
  await expect(page.getByText('This one goes on the wall').last()).toBeVisible();
  await shoot(page, 'phone-chat');

  await page.getByRole('button', { name: 'Add photos' }).click();
  const picker = page.getByRole('dialog', { name: 'Choose photos' });
  await picker.getByRole('tab', { name: 'Albums' }).click();
  await expect(picker.getByRole('button', { name: /^Add all of/ })).toHaveCount(3);
  await shoot(page, 'phone-albums');
});
