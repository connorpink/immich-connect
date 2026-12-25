import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Conversation } from '../../src/lib/contracts.ts';
import { Client, connectUrl, createPerson, media, send, type TestPerson } from './people.ts';

let ann: TestPerson, ben: TestPerson, eve: TestPerson;
let chat: string;

beforeAll(async () => {
  [ann, ben, eve] = await Promise.all([
    createPerson('Ann', { photos: 2 }),
    createPerson('Ben'),
    createPerson('Eve', { photos: 1 }),
  ]);
  chat = (await ann.client.post('/conversations', { immichUserId: ben.immichId })).id;
});
afterAll(() => Promise.all([ann, ben, eve].map((person) => person?.remove())));

describe('login', () => {
  it('refuses a wrong password without setting a cookie', async () => {
    const client = new Client();
    const response = await client.request('/api/v1/auth/login', {
      method: 'POST',
      json: { email: ann.email, password: 'wrong' },
    });
    expect(response.status).toBe(401);
    expect(client.cookie).toBe('');
  });

  it('sets a cookie that scripts and other sites cannot use', async () => {
    const response = await fetch(`${connectUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: connectUrl },
      body: JSON.stringify({ email: ann.email, password: process.env.TEST_PASSWORD }),
    });
    expect(response.headers.getSetCookie()[0]).toMatch(/HttpOnly/i);
    expect(response.headers.getSetCookie()[0]).toMatch(/SameSite=Lax/i);
  });

  it('shows who is logged in', async () => {
    expect((await ann.client.json('/me')).name).toBe('Ann');
  });

  it('does not accept an OIDC callback that this browser did not start', async () => {
    const response = await new Client().request('/auth/oidc/callback?code=stolen&state=guess');
    expect(response.headers.get('location')).toBe('/login?error=sso');
  });

  it.each([
    ['GET', '/me'],
    ['GET', '/people'],
    ['GET', '/conversations'],
    ['GET', '/library'],
    ['GET', '/events'],
    ['GET', '/library/albums'],
    ['GET', '/library/people'],
    ['GET', `/library/people/${randomUUID()}/thumbnail`],
    ['GET', '/outbox'],
    ['POST', '/outbox'],
    ['POST', '/outbox/clear'],
    ['GET', `/messages/${randomUUID()}/photos`],
    ['POST', '/conversations'],
    ['POST', '/auth/logout'],
    ['GET', `/media/${randomUUID()}/preview`],
    ['GET', `/library/${randomUUID()}/thumbnail`],
    ['GET', `/people/${randomUUID()}/avatar`],
    ['GET', `/conversations/${randomUUID()}/messages`],
    ['POST', `/conversations/${randomUUID()}/messages`],
    ['POST', `/conversations/${randomUUID()}/read`],
    ['DELETE', `/messages/${randomUUID()}`],
  ])('requires a login for %s %s', async (method, path) => {
    expect(await new Client().status(path, { method })).toBe(401);
  });

  it('sends visitors without a login to the login page', async () => {
    const response = await new Client().request('/');
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('/login');
  });

  it('blocks requests from other sites', async () => {
    const attempt = (headers: Record<string, string>) =>
      ann.client.status(`/conversations/${chat}/read`, {
        method: 'POST',
        json: { seq: 0 },
        headers,
      });
    expect(await attempt({ origin: 'https://evil.example' })).toBe(403);
    expect(await attempt({ origin: 'null' })).toBe(403);
    expect(await attempt({})).toBe(204);
  });
});

describe('people', () => {
  it('lists others without email addresses', async () => {
    const { people } = await ann.client.json('/people');
    const ids = people.map((person: { id: string }) => person.id);
    expect(ids).toContain(ben.immichId);
    expect(ids).not.toContain(ann.immichId);
    expect(JSON.stringify(people)).not.toContain('@');
  });

  it('cannot start a chat with an unknown person', async () => {
    const init = { method: 'POST', json: { immichUserId: randomUUID() } };
    expect(await ann.client.status('/conversations', init)).toBe(404);
  });
});

describe('messages', () => {
  it('opens the same chat from both sides, also at the same moment', async () => {
    const ids = await Promise.all([
      ann.client.post('/conversations', { immichUserId: ben.immichId }),
      ben.client.post('/conversations', { immichUserId: ann.immichId }),
      ann.client.post('/conversations', { immichUserId: eve.immichId }),
      eve.client.post('/conversations', { immichUserId: ann.immichId }),
    ]).then((all) => all.map(({ id }) => id));
    expect(ids[0]).toBe(chat);
    expect(ids[1]).toBe(chat);
    expect(ids[2]).toBe(ids[3]);
  });

  it('delivers a message, counts it as unread, then as read', async () => {
    const sent = await send(ann, chat, { body: 'Hello <b>Ben</b> 👋' });
    const unread = async () => {
      const { conversations } = await ben.client.json('/conversations');
      return conversations.find((c: Conversation) => c.id === chat).unreadCount;
    };
    expect(await unread()).toBe(1);
    const { messages } = await ben.client.json(`/conversations/${chat}/messages`);
    expect(messages.at(-1).body).toBe('Hello <b>Ben</b> 👋');
    await ben.client.request(`/api/v1/conversations/${chat}/read`, {
      method: 'POST',
      json: { seq: sent.seq },
    });
    expect(await unread()).toBe(0);
  });

  it('creates one message when the same send is repeated', async () => {
    const clientId = randomUUID();
    const results = await Promise.all(
      [1, 2, 3].map(() => send(ann, chat, { clientId, body: 'once' })),
    );
    expect(new Set(results.map((message) => message.id)).size).toBe(1);
  });

  it.each([
    ['nothing in it', { body: '   ' }],
    ['too much text', { body: 'x'.repeat(4001) }],
    ['too many photos', { assetIds: Array.from({ length: 501 }, () => randomUUID()) }],
    ['a malformed photo id', { assetIds: ['../../users'] }],
  ])('refuses a message with %s', async (_what, content) => {
    const init = { method: 'POST', json: { clientId: randomUUID(), ...content } };
    expect(await ann.client.status(`/conversations/${chat}/messages`, init)).toBe(400);
  });

  it('ignores a claimed sender', async () => {
    const message = await ben.client.post(`/conversations/${chat}/messages`, {
      clientId: randomUUID(),
      body: 'really from Ben',
      senderId: (await ann.client.json('/me')).id,
    });
    expect(message.senderId).toBe((await ben.client.json('/me')).id);
  });

  it('pages through a long history', async () => {
    const chatWithEve = (await ben.client.post('/conversations', { immichUserId: eve.immichId }))
      .id;
    for (let i = 0; i < 55; i++) await send(ben, chatWithEve, { body: `${i}` });
    const newest = await eve.client.json(`/conversations/${chatWithEve}/messages`);
    expect(newest.messages).toHaveLength(50);
    expect(newest.hasMore).toBe(true);
    const older = await eve.client.json(
      `/conversations/${chatWithEve}/messages?before=${newest.messages[0].seq}`,
    );
    expect(older.messages.map((m: { body: string }) => m.body)).toEqual(['0', '1', '2', '3', '4']);
    expect(older.hasMore).toBe(false);
  });

  it('pushes live updates to members only', async () => {
    const watch = async (person: TestPerson) => {
      const stop = new AbortController();
      const response = await person.client.request('/api/v1/events', { signal: stop.signal });
      const seen = { text: '' };
      const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
      void (async () => {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) return;
          seen.text += value;
        }
      })().catch(() => {});
      return { seen, stop };
    };
    const [asBen, asEve] = await Promise.all([watch(ben), watch(eve)]);
    await send(ann, chat, { body: 'secret text' });
    await expect.poll(() => asBen.seen.text).toContain(chat);
    expect(asBen.seen.text).not.toContain('secret text');
    expect(asEve.seen.text).not.toContain(chat);
    asBen.stop.abort();
    asEve.stop.abort();
  });
});

describe('an outsider', () => {
  it('cannot read, write or mark a chat', async () => {
    const path = `/conversations/${chat}`;
    const json = { clientId: randomUUID(), body: 'let me in' };
    expect(await eve.client.status(`${path}/messages`)).toBe(404);
    expect(await eve.client.status(`${path}/messages`, { method: 'POST', json })).toBe(404);
    expect(await eve.client.status(`${path}/read`, { method: 'POST', json: { seq: 1 } })).toBe(404);
    const { conversations } = await eve.client.json('/conversations');
    expect(conversations.map((c: Conversation) => c.id)).not.toContain(chat);
  });

  it('cannot see or unsend a message or its photo', async () => {
    const message = await send(ann, chat, { assetIds: [ann.photos[0]!] });
    const photo = message.photos[0].id;
    expect(await media(ben, photo)).toBe(200);
    expect(await media(eve, photo)).toBe(404);
    expect(await ben.client.status(`/messages/${message.id}/photos`)).toBe(200);
    expect(await eve.client.status(`/messages/${message.id}/photos`)).toBe(404);
    // Knowing the real Immich ID does not help either.
    expect(await media(eve, ann.photos[0]!)).toBe(404);
    expect(await eve.client.status(`/library/${ann.photos[0]}/thumbnail`)).toBe(404);
    for (const person of [eve, ben])
      expect(await person.client.status(`/messages/${message.id}`, { method: 'DELETE' })).toBe(404);
    expect(await media(ben, photo)).toBe(200);
  });

  it('cannot share a photo that belongs to someone else', async () => {
    const json = { clientId: randomUUID(), assetIds: [ann.photos[0]] };
    const path = `/conversations/${chat}/messages`;
    expect(await ben.client.status(path, { method: 'POST', json })).toBe(400);
  });
});
