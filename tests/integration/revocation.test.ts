/** Slow on purpose: these wait for Connect's real recheck interval. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { raw, sdk } from './helpers.ts';
import { createPerson, media, send, type TestPerson } from './people.ts';

let ann: TestPerson, ben: TestPerson, dan: TestPerson;
const recheck = { timeout: 58_000, interval: 1000 };

beforeAll(async () => {
  [ann, ben, dan] = await Promise.all([
    createPerson('Ann', { photos: 1 }),
    createPerson('Ben'),
    createPerson('Dan'),
  ]);
});
afterAll(() => Promise.all([ann, ben, dan].map((person) => person?.remove())));

describe.concurrent('access ends', { timeout: 70_000 }, () => {
  it('within a minute of ending the session in Immich', async () => {
    expect(await dan.client.status('/me')).toBe(200);
    const devices = await sdk.getSessions(raw(dan.immich.token));
    for (const device of devices.filter(({ current }) => !current))
      await sdk.deleteSession({ id: device.id }, raw(dan.immich.token));
    await expect.poll(() => dan.client.status('/me'), recheck).toBe(401);
  });

  it('for the photos of a deleted user, also for people who saw them before', async () => {
    const chat = (await ann.client.post('/conversations', { immichUserId: ben.immichId })).id;
    const message = await send(ann, chat, { assetIds: ann.photos });
    expect(await media(ben, message.photos[0].id)).toBe(200);
    await ann.remove(false); // Immich keeps soft-deleted users for a while.
    await expect.poll(() => media(ben, message.photos[0].id), recheck).toBe(410);
    expect((await ben.client.json(`/conversations/${chat}/messages`)).messages).toHaveLength(1);
  });

  it('at once on logout, in Immich too', async () => {
    const person = await createPerson('Fay');
    const sessions = () => sdk.getSessions(raw(person.immich.token));
    expect(await sessions()).toHaveLength(2);
    const { cookie } = person.client;
    expect(await person.client.status('/auth/logout', { method: 'POST' })).toBe(204);
    person.client.cookie = cookie;
    expect(await person.client.status('/me')).toBe(401);
    expect(await sessions()).toHaveLength(1);
    await person.remove();
  });
});
