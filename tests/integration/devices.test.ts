/** The list of logins, and ending one of them from another. */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Device } from '../../src/lib/contracts.ts';
import { password, raw, sdk } from './helpers.ts';
import { Client, createPerson, type TestPerson } from './people.ts';

let ann: TestPerson, ben: TestPerson;
beforeAll(async () => {
  [ann, ben] = await Promise.all([createPerson('Ann'), createPerson('Ben')]);
});
afterAll(() => Promise.all([ann, ben].map((person) => person?.remove())));

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';

async function login(person: TestPerson, userAgent = IPHONE) {
  const client = new Client();
  const response = await client.request('/api/v1/auth/login', {
    method: 'POST',
    json: { email: person.email, password },
    headers: { 'user-agent': userAgent },
  });
  expect(response.status).toBe(200);
  return client;
}
const devicesOf = async (client: Client): Promise<Device[]> =>
  (await client.json('/sessions')).devices;
const signOut = (client: Client, id: string) => client.code('DELETE', `/sessions/${id}`);

it('tells only me my email address', async () => {
  expect(await ann.client.json('/profile')).toEqual({ name: 'Ann', email: ann.email });
  expect(await ben.client.json('/profile')).toEqual({ name: 'Ben', email: ben.email });
  expect(JSON.stringify(await ben.client.json('/people'))).not.toContain(ann.email);
});

it('lists only my own logins, this one first', async () => {
  const phone = await login(ann);
  const devices = await devicesOf(phone);
  expect(devices).toHaveLength(2);
  expect(devices[0]).toEqual({
    id: expect.any(String),
    name: 'Safari on iPhone',
    current: true,
    signedInAt: expect.any(String),
    lastSeenAt: expect.any(String),
    notifications: false,
  });
  expect(devices[1]).toMatchObject({ name: 'Unknown device', current: false });
  expect(await devicesOf(ann.client)).toMatchObject([{ current: true }, { current: false }]);
  expect(await devicesOf(ben.client)).toHaveLength(1);
  // The ID of a login is not a key to it.
  const thief = new Client();
  thief.cookie = `${phone.cookie.split('=')[0]}=${devices[0]!.id}`;
  expect(await thief.status('/me')).toBe(401);
  expect(await new Client().status('/sessions')).toBe(401);
  await signOut(ann.client, devices[0]!.id);
});

it('signs out another device at once, in Immich and for notifications too', async () => {
  const phone = await login(ann);
  const keys = {
    p256dh: Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 1)]).toString('base64url'),
    auth: Buffer.alloc(16, 1).toString('base64url'),
  };
  const endpoint = `https://push.invalid/${randomUUID()}`;
  expect(await phone.code('PUT', '/push/subscription', { endpoint, keys })).toBe(204);
  const inImmich = async () => (await sdk.getSessions(raw(ann.immich.token))).length;
  const before = await inImmich();
  const found = (await devicesOf(ann.client)).find(({ current }) => !current)!;
  expect(found.notifications).toBe(true);

  expect(await signOut(ann.client, found.id)).toBe(204);
  expect(await phone.status('/me')).toBe(401);
  expect(await inImmich()).toBe(before - 1);
  expect(await devicesOf(ann.client)).toHaveLength(1);
  expect(await ann.client.status('/me')).toBe(200);
  expect(await signOut(ann.client, found.id)).toBe(404);
});

it('cannot sign out someone else', async () => {
  const [mine] = await devicesOf(ann.client);
  expect(await signOut(ben.client, mine!.id)).toBe(404);
  expect(await signOut(ben.client, randomUUID())).toBe(404);
  expect(await signOut(ben.client, 'nonsense')).toBe(400);
  expect(await ann.client.status('/me')).toBe(200);
});

it('ends the live connection of a device that was signed out', { timeout: 40_000 }, async () => {
  const phone = await login(ann);
  const stop = new AbortController();
  const events = await phone.request('/api/v1/events', { signal: stop.signal });
  const reader = events.body!.pipeThrough(new TextDecoderStream()).getReader();
  const [, other] = await devicesOf(ann.client);
  await signOut(ann.client, other!.id);
  let text = '';
  const limit = setTimeout(() => stop.abort(), 35_000);
  for (let part = await reader.read(); !part.done; part = await reader.read()) text += part.value;
  clearTimeout(limit);
  expect(text).toContain('event: signed-out');
});
