/** Notifications: who gets them, what they reveal, and where they may be sent. */
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { immichUrl, raw, sdk } from './helpers.ts';
import { createDatabase, startConnect } from './instance.ts';
import { createPerson, send, type TestPerson } from './people.ts';
import { readVapid, startPushService } from './push-service.ts';

/** Each test creates several accounts, which takes long while scripts/mutate.ts keeps Immich busy. */
const options = { timeout: 90_000 };

let push: Awaited<ReturnType<typeof startPushService>>;
let database: Awaited<ReturnType<typeof createDatabase>>;
let connect: Awaited<ReturnType<typeof startConnect>>;
const people: TestPerson[] = [];
const encryptionKey = randomBytes(32).toString('base64');

const start = (key = encryptionKey, databaseUrl = database.url) =>
  startConnect({
    immichUrl,
    databaseUrl,
    env: { ...push.env, CONNECT_ENCRYPTION_KEY: key },
  });
/** Someone with notifications turned on. */
async function person(name: string) {
  const created = await createPerson(name, { client: connect.client() });
  people.push(created);
  const device = push.device();
  await subscribe(created, device.subscription);
  return { ...created, device };
}
const subscribe = async (who: TestPerson, subscription: unknown) =>
  expect(await who.client.code('PUT', '/push/subscription', subscription)).toBe(204);
const group = async (owner: TestPerson, title: string, ...others: TestPerson[]) =>
  (await owner.client.post('/groups', { title, immichUserIds: others.map((o) => o.immichId) })).id;
const direct = async (from: TestPerson, to: TestPerson) =>
  (await from.client.post('/conversations', { immichUserId: to.immichId })).id;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/**
 * Tests that expect no notification first wait for another one, sent at the same time or later.
 * Waiting for a fixed time instead would miss a wrong notification on a busy computer.
 */
const arrives = (device: { requests: () => unknown[] }, count = 1) =>
  vi.waitFor(() => expect(device.requests()).toHaveLength(count), { timeout: 20_000 });

beforeAll(async () => {
  [push, database] = await Promise.all([startPushService(), createDatabase()]);
  connect = await start();
});
afterAll(async () => {
  await connect?.stop();
  await Promise.all([...people.map((p) => p.remove()), database?.drop()]);
  push?.close();
});

it.concurrent('says who wrote, and nothing else', options, async () => {
  const [ann, ben] = await Promise.all([person('Ann'), person('Ben')]);
  const chat = await direct(ann, ben);
  const family = await group(ann, 'Family', ben);
  const unnamed = await group(ann, '', ben);
  await send(ann, chat, { body: 'The secret plan' });
  await arrives(ben.device);
  expect(ben.device.messages()).toEqual([
    { title: 'New message from Ann', conversationId: chat, unread: 1 },
  ]);
  await send(ann, family, { body: 'The secret plan' });
  await arrives(ben.device, 2);
  await send(ann, unnamed, { body: 'The secret plan' });
  await arrives(ben.device, 3);
  expect(ben.device.messages().slice(1)).toEqual([
    { title: 'New message in Family', conversationId: family, unread: 2 },
    { title: 'New message in a group', conversationId: unnamed, unread: 3 },
  ]);
  expect(ann.device.requests()).toEqual([]);

  const [request] = ben.device.requests();
  // The push service sees nothing of it.
  const visible = JSON.stringify(request!.headers) + request!.body.toString('latin1');
  expect(visible).not.toMatch(/Ann|secret|plan/);
  expect(visible).not.toContain(chat);
  const { publicKey } = await ben.client.json('/push/key');
  const vapid = readVapid(request!.headers.authorization!, publicKey);
  expect(vapid.valid).toBe(true);
  expect(vapid.claims.aud).toBe(`https://${push.host}`);
  expect(connect.logs()).not.toContain(ben.device.path);
  expect(connect.logs()).not.toContain(ben.device.subscription.keys.auth);
});

it.concurrent(
  'reaches only members who have not read it and did not mute the chat',
  options,
  async () => {
    const [ann, ben, muted, reading, removed, out, off, eve] = await Promise.all(
      ['Ann', 'Ben', 'Muted', 'Reading', 'Removed', 'Out', 'Off', 'Eve'].map(person),
    );
    const id = await group(ann!, 'Team', ben!, muted!, reading!, removed!, out!, off!);
    expect(await muted!.client.code('PUT', `/conversations/${id}/mute`, { muted: true })).toBe(204);
    const { seq } = await send(ann!, id, { body: 'hello' });
    const removedId = (await removed!.client.json('/me')).id;
    expect(
      await Promise.all([
        reading!.client.code('POST', `/conversations/${id}/read`, { seq }),
        ann!.client.code('DELETE', `/conversations/${id}/members/${removedId}`),
        out!.client.code('POST', '/auth/logout'),
        off!.client.code('DELETE', '/push/subscription'),
      ]),
    ).toEqual([204, 204, 204, 204]);
    await arrives(ben!.device);
    await wait(1500);
    for (const other of [ann, muted, reading, removed, out, off, eve])
      expect(other!.device.requests(), other!.name).toEqual([]);

    const mutedFor = async (who: TestPerson) =>
      (await who.client.json('/conversations')).conversations[0].muted;
    expect(await mutedFor(muted!)).toBe(true);
    // A choice of one person, that others do not see.
    expect(await mutedFor(ben!)).toBe(false);
    // Muted chats do not count for the number on the icon.
    await send(ann!, await direct(ann!, muted!), { body: 'psst' });
    await arrives(muted!.device);
    expect(muted!.device.messages()[0].unread).toBe(1);
    await muted!.client.code('PUT', `/conversations/${id}/mute`, { muted: false });
    await send(ann!, id, { body: 'hello again' });
    await arrives(muted!.device, 2);
  },
);

it.concurrent('sends nothing about a message that was unsent right away', options, async () => {
  const [ann, ben] = await Promise.all([person('Ann'), person('Ben')]);
  const chat = await direct(ann, ben);
  const { id } = await send(ann, chat, { body: 'oops' });
  await ann.client.code('DELETE', `/messages/${id}`);
  await send(ann, chat, { body: 'what I meant' });
  await arrives(ben.device);
  await wait(1500);
  expect(ben.device.requests()).toHaveLength(1);
});

it.concurrent('refuses addresses that are not a push service', options, async () => {
  const ben = await person('Ben');
  const { keys } = ben.device.subscription;
  for (const endpoint of [
    'https://localhost/',
    `http://${push.host}/`,
    `https://${push.host}.example.com/`,
    `https://${push.host}@example.com/`,
    'https://192.168.1.1/',
    'https://db:5432/',
    'https://[::1]/',
    'nonsense',
  ])
    expect(await ben.client.code('PUT', '/push/subscription', { endpoint, keys }), endpoint).toBe(
      400,
    );
  expect(
    await ben.client.code('PUT', '/push/subscription', {
      endpoint: ben.device.subscription.endpoint,
      keys: { ...keys, auth: 'x' },
    }),
  ).toBe(400);
});

it.concurrent('does not follow a push service elsewhere', options, async () => {
  const [ann, ben] = await Promise.all([person('Ann'), person('Ben')]);
  const inside = push.device();
  ben.device.answer((response) => response.writeHead(307, { location: inside.path }).end());
  await send(ann, await direct(ann, ben), { body: 'hello' });
  await arrives(ben.device);
  await wait(1500);
  expect(inside.requests()).toEqual([]);
});

it.concurrent(
  'forgets a device that is gone, but not after a passing problem',
  options,
  async () => {
    const [ann, gone, busy] = await Promise.all([person('Ann'), person('Gone'), person('Busy')]);
    gone.device.answer((response) => response.writeHead(410).end());
    busy.device.answer((response) => response.writeHead(503).end());
    const id = await group(ann, 'Both', gone, busy);
    await send(ann, id, { body: 'one' });
    await Promise.all([arrives(gone.device), arrives(busy.device)]);
    await wait(1500);
    await send(ann, id, { body: 'two' });
    await arrives(busy.device, 2);
    await wait(1500);
    expect(gone.device.requests()).toHaveLength(1);
  },
);

it.concurrent('gives a shared device to whoever logged in last', options, async () => {
  const [ann, before, after] = await Promise.all([
    person('Ann'),
    person('Before'),
    person('After'),
  ]);
  await subscribe(after, before.device.subscription);
  const both = await group(ann, 'Both', before, after);
  await send(ann, both, { body: 'hello' });
  await arrives(before.device);
  await wait(1500);
  // Once, for the second person, and no longer at the address that person had before.
  expect(before.device.requests()).toHaveLength(1);
  expect(after.device.requests()).toEqual([]);
  await send(ann, await direct(ann, before), { body: 'only for the first' });
  await send(ann, both, { body: 'for the second too' });
  await arrives(before.device, 2);
  await wait(1500);
  expect(before.device.messages().map(({ title }) => title)).toEqual(
    Array(2).fill('New message in Both'),
  );
});

it.concurrent('stops when the session ends in Immich', options, async () => {
  const [ann, ben, control] = await Promise.all([person('Ann'), person('Ben'), person('Control')]);
  const chat = await group(ann, 'Both', ben, control);
  const token = raw(ben.immich.token);
  for (const { id, current } of await sdk.getSessions(token))
    if (!current) await sdk.deleteSession({ id }, token);
  // Connect asks Immich again after 30 seconds.
  await wait(31_000);
  await send(ann, chat, { body: 'hello' });
  await arrives(control.device);
  await wait(1500);
  expect(ben.device.requests()).toEqual([]);
});

it.concurrent(
  'keeps its key across restarts, unless the encryption key changes',
  options,
  async () => {
    // Its own database, because a new encryption key ends all registrations in it.
    const own = await createDatabase();
    const run = async (key: string) => {
      const server = await start(key, own.url);
      try {
        const someone = await createPerson('Someone', { client: server.client() });
        people.push(someone);
        const { subscription } = push.device();
        await subscribe(someone, subscription);
        return (await someone.client.json('/push/key')).publicKey;
      } finally {
        await server.stop();
      }
    };
    try {
      const first = await run(encryptionKey);
      expect(first).toMatch(/^[\w-]{87}$/);
      expect(await run(encryptionKey)).toBe(first);
      const changed = await run(randomBytes(32).toString('base64'));
      expect(changed).toMatch(/^[\w-]{87}$/);
      expect(changed).not.toBe(first);
    } finally {
      await own.drop();
    }
  },
);
