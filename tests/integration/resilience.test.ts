/** What happens when Immich misbehaves. Uses its own Connect, database and Immich proxy. */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { password, raw, sdk } from './helpers.ts';
import { answer, createDatabase, down, only, startConnect, startProxy, text } from './instance.ts';
import { createPerson, media, send, type TestPerson } from './people.ts';

let proxy: Awaited<ReturnType<typeof startProxy>>;
let database: Awaited<ReturnType<typeof createDatabase>>;
let connect: Awaited<ReturnType<typeof startConnect>>;
let ann: TestPerson, ben: TestPerson;
let chat: string;
const linksOf = (person: TestPerson) => sdk.getAllSharedLinks({}, raw(person.immich.token));
const libraryOf = async (person: TestPerson) =>
  (await sdk.searchAssets({ metadataSearchDto: {} }, raw(person.immich.token))).assets.items;

beforeAll(async () => {
  [proxy, database] = await Promise.all([startProxy(), createDatabase()]);
  connect = await startConnect({ immichUrl: proxy.url, databaseUrl: database.url });
  [ann, ben] = await Promise.all([
    createPerson('Ann', { photos: 3, client: connect.client() }),
    createPerson('Ben', { client: connect.client() }),
  ]);
  chat = (await ann.client.post('/conversations', { immichUserId: ben.immichId })).id;
});
afterEach(() => (proxy.fault = null));
afterAll(async () => {
  await connect?.stop();
  proxy?.close();
  await Promise.all([ann?.remove(), ben?.remove(), database?.drop()]);
});

it('keeps text chats working while Immich is down', async () => {
  const photo = (await send(ann, chat, { assetIds: [ann.photos[0]!] })).photos[0].id;
  proxy.fault = down;
  await ann.client.post(`/conversations/${chat}/messages`, text('still here'));
  const { messages } = await ben.client.json(`/conversations/${chat}/messages`);
  expect(messages.at(-1).body).toBe('still here');
  expect(await media(ben, photo)).toBe(503);
  expect(await connect.client().code('POST', '/auth/login', { email: ann.email, password })).toBe(
    503,
  );
  const ready = await fetch(`${connect.url}/healthz/ready`);
  expect((await ready.json()).database).toBe(true);
  // Restarting Connect would not help, so the basic check stays green.
  expect((await fetch(`${connect.url}/healthz`)).status).toBe(200);

  proxy.fault = null;
  expect(await media(ben, photo)).toBe(200);
});

it('does not send photos without a link, or half a message', async () => {
  proxy.fault = only('POST', /shared-links/, answer(500));
  const body = { ...text('with photo'), assetIds: [ann.photos[0]] };
  expect(await ann.client.code('POST', `/conversations/${chat}/messages`, body)).toBe(503);
  const { messages } = await ben.client.json(`/conversations/${chat}/messages`);
  expect(messages.at(-1).body).not.toBe('with photo');
  proxy.fault = null;
  expect((await ann.client.post(`/conversations/${chat}/messages`, body)).photoCount).toBe(1);
});

it('leaves one link when the same photo message is sent several times at once', async () => {
  const before = (await linksOf(ann)).length;
  const body = { ...text('once'), assetIds: [ann.photos[1]] };
  const sent = await Promise.all(
    [1, 2, 3, 4].map(() => ann.client.post(`/conversations/${chat}/messages`, body)),
  );
  expect(new Set(sent.map((message) => message.id)).size).toBe(1);
  expect(await linksOf(ann)).toHaveLength(before + 1);
});

it('hides an unsent photo at once and deletes its link at the next login', async () => {
  const known = new Set((await linksOf(ann)).map(({ id }) => id));
  const message = await send(ann, chat, { assetIds: [ann.photos[2]!] });
  const link = (await linksOf(ann)).find(({ id }) => !known.has(id))!;
  proxy.fault = only('DELETE', /shared-links/, answer(500));
  expect(await ann.client.code('DELETE', `/messages/${message.id}`)).toBe(204);
  expect(await media(ben, message.photos[0].id)).toBe(410);
  const exists = async () => (await linksOf(ann)).some(({ id }) => id === link.id);
  expect(await exists()).toBe(true);
  proxy.fault = null;
  await connect.client().post('/auth/login', { email: ann.email, password });
  // Login does not wait for this, so a busy computer can take a moment.
  await expect.poll(exists, { timeout: 10_000 }).toBe(false);
});

it('signs out a lost device even when Immich does not', { timeout: 40_000 }, async () => {
  const lost = connect.client();
  await lost.post('/auth/login', { email: ann.email, password });
  const stop = AbortSignal.timeout(35_000);
  const events = await lost.request('/api/v1/events', { signal: stop });
  const reader = events.body!.pipeThrough(new TextDecoderStream()).getReader();
  const device = (await lost.json('/sessions')).devices[0];
  proxy.fault = only('POST', /auth\/logout/, answer(500));
  expect(await ann.client.code('DELETE', `/sessions/${device.id}`)).toBe(204);
  expect(await lost.status('/me')).toBe(401);
  // Its Immich session still works, so only Connect itself can end the live connection.
  let received = '';
  for (let part = await reader.read(); !part.done; part = await reader.read())
    received += part.value;
  expect(received).toContain('event: signed-out');
});

it('saves nothing when a copy breaks off halfway', async () => {
  const message = await send(ann, chat, { assetIds: [ann.photos[0]!], allowSave: true });
  const path = `/media/${message.photos[0].id}/save`;
  proxy.fault = only('GET', /\/original/, (_request, response) => {
    response.writeHead(200, { 'content-type': 'image/jpeg', 'content-length': '500000' });
    response.write(Buffer.alloc(1000, 1), () => setTimeout(() => response.destroy(), 50));
    return true;
  });
  expect(await ben.client.code('POST', path, {})).toBe(503);
  await new Promise((resolve) => setTimeout(resolve, 500));
  expect(await libraryOf(ben)).toEqual([]);
  proxy.fault = null;
  expect(await ben.client.post(path)).toEqual({ result: 'saved' });
});

it('still lists waiting photos when Immich cannot tell when they were added', async () => {
  const { albumId } = await ann.client.post('/outbox');
  await sdk.addAssetsToAlbum(
    { id: albumId, bulkIdsDto: { ids: ann.photos } },
    raw(ann.immich.token),
  );
  proxy.fault = only('POST', /sync\/stream/, answer(404));
  expect((await ann.client.json('/outbox')).photos).toHaveLength(3);
});

it('reports a clear error when an answer has an unexpected shape', async () => {
  proxy.fault = only('POST', /search\/metadata/, answer(200, { assets: { items: [{ id: 1 }] } }));
  expect(await ann.client.code('GET', '/library')).toBe(503);
  expect(connect.logs()).toMatch(/list photos: unexpected response from Immich \(assets\.items/);
});

it('never relays anything but pictures and videos', async () => {
  const photo = (await send(ann, chat, { assetIds: [ann.photos[0]!] })).photos[0].id;
  proxy.fault = only('GET', /thumbnail/, (_request, response) => {
    response.writeHead(200, { 'content-type': 'text/html' }).end('<script>alert(1)</script>');
    return true;
  });
  expect(await media(ben, photo)).toBe(503);
});

it('keeps secrets and private content out of the log', async () => {
  await send(ann, chat, { body: 'a very private sentence', assetIds: [ann.photos[0]!] });
  await ann.client.post('/search', { query: 'a very private sentence' });
  const logs = connect.logs();
  expect(logs).toContain('"message":"request"');
  for (const secret of [
    'a very private sentence',
    password,
    ann.email,
    ann.client.cookie.split('=')[1]!,
    ...(await linksOf(ann)).map((link) => link.key),
  ])
    expect(logs).not.toContain(secret);
});

describe('with other settings', () => {
  const start = async (env: Record<string, string>) => {
    const own = await createDatabase();
    const instance = await startConnect({ immichUrl: proxy.url, databaseUrl: own.url, env });
    return {
      ...instance,
      stop: async () => {
        await instance.stop();
        await own.drop();
      },
    };
  };

  it('refuses an Immich version it was not made for', async () => {
    proxy.fault = only('GET', /server\/version/, answer(200, { major: 9, minor: 0, patch: 0 }));
    const instance = await start({});
    const ready = await fetch(`${instance.url}/healthz/ready`);
    expect(await ready.json()).toEqual({ database: true, immich: false });
    await instance.stop();
  });

  it('limits login attempts', async () => {
    const instance = await start({ LOGIN_ATTEMPTS_PER_MINUTE: '3' });
    const attempt = () =>
      instance.client().code('POST', '/auth/login', { email: ann.email, password: 'wrong' });
    expect([await attempt(), await attempt(), await attempt()]).toEqual([401, 401, 401]);
    expect(await attempt()).toBe(429);
    await instance.stop();
  });

  it('counts a whole IPv6 network as one visitor', async () => {
    const instance = await start({
      ADDRESS_HEADER: 'X-Real-IP',
      LOGIN_ATTEMPTS_PER_MINUTE: '2',
    });
    const attempt = async (address: string) => {
      const response = await fetch(`${instance.url}/api/v1/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-real-ip': address },
        body: JSON.stringify({ email: ann.email, password: 'wrong' }),
      });
      return response.status;
    };
    expect(await attempt('2001:db8:1:2::1')).toBe(401);
    expect(await attempt('2001:db8:1:2::2')).toBe(401);
    expect(await attempt('2001:db8:1:2:ffff::3')).toBe(429);
    expect(await attempt('2001:db8:1:3::1')).toBe(401);
    await instance.stop();
  });

  it('still logs people in, with one shared limit, when the proxy sends no address', async () => {
    const instance = await start({
      ADDRESS_HEADER: 'X-Real-IP',
      LOGIN_ATTEMPTS_PER_MINUTE: '2',
    });
    const attempt = () =>
      instance.client().code('POST', '/auth/login', { email: ann.email, password });
    expect([await attempt(), await attempt(), await attempt()]).toEqual([200, 200, 429]);
    expect(instance.logs()).toContain('check that the proxy sends ADDRESS_HEADER');
    await instance.stop();
  });

  it('accepts its address in other spellings', async () => {
    const instance = await start({ ORIGIN: 'https://Connect.example.test:443' });
    const response = await fetch(`${instance.url}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://connect.example.test' },
      body: JSON.stringify({ email: ann.email, password }),
    });
    expect(response.status).toBe(200);
    await instance.stop();
  });

  it('can turn password login off', async () => {
    const instance = await start({ PASSWORD_LOGIN: 'false' });
    const login = { email: ann.email, password };
    expect(await instance.client().code('POST', '/auth/login', login)).toBe(403);
    await instance.stop();
  });

  it('uses the strictest cookies with HTTPS', async () => {
    const instance = await start({ ORIGIN: 'https://connect.example.test' });
    const client = instance.client();
    const response = await client.request('/api/v1/auth/login', {
      method: 'POST',
      json: { email: ann.email, password },
    });
    const [cookie] = response.headers.getSetCookie();
    expect(cookie).toMatch(/^__Host-connect_session=/);
    expect(cookie).toMatch(/; Secure/);
    expect((await client.json('/me')).name).toBe('Ann');
    await instance.stop();
  });
});
