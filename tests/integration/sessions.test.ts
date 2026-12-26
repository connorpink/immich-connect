/** Logins that no longer work: ended in Immich, run out, or made with another encryption key. */
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { immichUrl, password, raw, sdk } from './helpers.ts';
import { createDatabase, startConnect } from './instance.ts';
import { createPerson, media, send, type TestPerson } from './people.ts';

let database: Awaited<ReturnType<typeof createDatabase>>;
let connect: Awaited<ReturnType<typeof startConnect>>;
let ann: TestPerson, ben: TestPerson;
let chat: string;

beforeAll(async () => {
  database = await createDatabase();
  connect = await startConnect({ immichUrl, databaseUrl: database.url });
  [ann, ben] = await Promise.all([
    createPerson('Ann', { photos: 2, client: connect.client() }),
    createPerson('Ben', { client: connect.client() }),
  ]);
  chat = (await ann.client.post('/conversations', { immichUserId: ben.immichId })).id;
});
afterAll(async () => {
  await connect?.stop();
  await Promise.all([ann?.remove(), ben?.remove(), database?.drop()]);
});

const immichSessions = async () =>
  (await sdk.getSessions(raw(ann.immich.token))).map(({ id }) => id);
/** Another login of Ann, and the ID of its session in Immich. */
async function secondLogin() {
  const before = new Set(await immichSessions());
  const client = connect.client();
  await client.post('/auth/login', { email: ann.email, password });
  await client.json('/me');
  return { client, immichSession: (await immichSessions()).find((id) => !before.has(id))! };
}

it('notices a locked photo although the latest login of its owner ended in Immich', async () => {
  const { immichSession } = await secondLogin();
  const message = await send(ann, chat, { assetIds: [ann.photos[0]!] });
  await sdk.deleteSession({ id: immichSession }, raw(ann.immich.token));
  await sdk.updateAssets(
    { assetBulkUpdateDto: { ids: [ann.photos[0]!], visibility: sdk.AssetVisibility.Locked } },
    raw(ann.immich.token),
  );
  expect(await media(ben, message.photos[0].id)).toBe(410);
});

it('ends the Immich session of a login that ran out', async () => {
  const { client, immichSession } = await secondLogin();
  const db = new pg.Client({ connectionString: database.url });
  await db.connect();
  const id = (await client.json('/sessions')).devices[0].id;
  await db.query(`update sessions set expires_at = now() - interval '1 minute' where id = $1`, [
    id,
  ]);
  await db.end();
  expect(await client.status('/me')).toBe(401);
  await connect.client().post('/auth/login', { email: ben.email, password });
  await expect.poll(immichSessions, { timeout: 10_000 }).not.toContain(immichSession);
  // Others stay.
  expect(await ann.client.status('/me')).toBe(200);
});

it('treats everyone as logged out after the encryption key was changed', async () => {
  const message = await send(ann, chat, { assetIds: [ann.photos[1]!] });
  const old = ann.client.cookie;
  await connect.stop();
  connect = await startConnect({
    immichUrl,
    databaseUrl: database.url,
    env: { CONNECT_ENCRYPTION_KEY: randomBytes(32).toString('base64') },
  });
  const browser = connect.client();
  browser.cookie = old;
  expect(await browser.status('/me')).toBe(401);
  browser.cookie = old;
  const page = await browser.request('/login');
  expect(page.status).toBe(200);
  // Removes the cookie that no longer works.
  expect(page.headers.getSetCookie()[0]).toMatch(/^connect_session=;/);
  browser.cookie = old;
  await browser.post('/auth/login', { email: ann.email, password });
  expect(await browser.status('/me')).toBe(200);

  // Photos sent before are lost, which is no server error. Messages can still be unsent.
  expect(await browser.status(`/media/${message.photos[0].id}/preview`)).toBe(410);
  expect(await browser.code('DELETE', `/messages/${message.id}`)).toBe(204);
  const { devices } = await browser.json('/sessions');
  for (const device of devices.filter(({ current }: { current: boolean }) => !current))
    expect(await browser.code('DELETE', `/sessions/${device.id}`)).toBe(204);
});
