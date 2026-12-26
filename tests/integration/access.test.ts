/**
 * Who may call what. The list of routes comes from the API description, so a new route without an
 * entry here fails the tests.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { routes } from '../../src/lib/server/openapi.ts';
import { raw, sdk } from './helpers.ts';
import { Client, createPerson, send, type TestPerson } from './people.ts';

const name = (route: { method: string; path: string }) =>
  `${route.method.toUpperCase()} ${route.path}`;
const fill = (path: string, values: Record<string, string>) =>
  path.replace(/\{(\w+)\}/g, (_match, key: string) => values[key] ?? randomUUID());

describe('without a login', () => {
  it.each(routes.filter((route) => !route.public).map((route) => [name(route), route] as const))(
    '%s is refused',
    async (_name, route) => {
      const client = new Client();
      expect(await client.code(route.method.toUpperCase(), fill(route.path, {}))).toBe(401);
      client.cookie = 'connect_session=made-up';
      expect(await client.code(route.method.toUpperCase(), fill(route.path, {}))).toBe(401);
    },
  );

  it('leaves only these routes open', () => {
    expect(routes.filter((route) => route.public).map(name)).toEqual([
      'POST /auth/login',
      'GET /openapi.json',
    ]);
  });
});

describe('someone who is not in the chat', () => {
  let ann: TestPerson, ben: TestPerson, eve: TestPerson;
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    [ann, ben, eve] = await Promise.all([
      createPerson('Ann', { photos: 1 }),
      createPerson('Ben'),
      createPerson('Eve'),
    ]);
    ids.group = (
      await ann.client.post('/groups', { title: 'Private', immichUserIds: [ben.immichId] })
    ).id;
    const message = await send(ann, ids.group!, { assetIds: ann.photos, allowSave: true });
    ids.message = message.id;
    ids.photo = message.photos[0].id;
    ids.asset = ann.photos[0]!;
    ids.session = (await ann.client.json('/sessions')).devices[0].id;
    ids.benId = (await ben.client.json('/me')).id;
    ids.person = (
      await sdk.createPerson({ personCreateDto: { name: 'Grandma' } }, raw(ann.immich.token))
    ).id;
  });
  afterAll(() => Promise.all([ann, ben, eve].map((person) => person?.remove())));

  /** For each route that takes an ID: a real ID the outsider somehow knows, and a valid request. */
  const attempts: Record<string, () => [Record<string, string>, unknown?]> = {
    'PATCH /conversations/{id}': () => [{ id: ids.group! }, { title: 'Mine now' }],
    'POST /conversations/{id}/members': () => [
      { id: ids.group! },
      { immichUserIds: [eve.immichId] },
    ],
    'DELETE /conversations/{id}/members/{userId}': () => [{ id: ids.group!, userId: ids.benId! }],
    'PUT /conversations/{id}/mute': () => [{ id: ids.group! }, { muted: true }],
    'GET /conversations/{id}/messages': () => [{ id: ids.group! }],
    'POST /conversations/{id}/messages': () => [
      { id: ids.group! },
      { clientId: randomUUID(), body: 'hello' },
    ],
    'POST /conversations/{id}/read': () => [{ id: ids.group! }, { seq: 1 }],
    'GET /conversations/{id}/photos': () => [{ id: ids.group! }],
    'DELETE /sessions/{id}': () => [{ id: ids.session! }],
    'DELETE /messages/{id}': () => [{ id: ids.message! }],
    'PATCH /messages/{id}': () => [{ id: ids.message! }, { body: 'Changed' }],
    'GET /messages/{id}': () => [{ id: ids.message! }],
    'PUT /messages/{id}/reaction': () => [{ id: ids.message! }, { emoji: '👍' }],
    'GET /messages/{id}/photos': () => [{ id: ids.message! }],
    'GET /media/{id}/{variant}': () => [{ id: ids.photo!, variant: 'preview' }],
    'POST /media/{id}/save': () => [{ id: ids.photo! }, {}],
    'GET /library/{id}/thumbnail': () => [{ id: ids.asset! }],
    'GET /library/people/{id}/thumbnail': () => [{ id: ids.person! }],
  };
  /** Anyone may see the picture of a person they can discover. people.test covers the rest. */
  const allowed = new Set(['GET /people/{id}/avatar']);

  it.each(
    routes
      .filter((route) => route.path.includes('{'))
      .map((route) => [name(route), route] as const),
  )('gets "not found" for %s', async (routeName, route) => {
    if (allowed.has(routeName)) return;
    const attempt = attempts[routeName];
    if (!attempt) throw new Error(`Add an outsider attempt for ${routeName}`);
    const [values, json] = attempt();
    const method = route.method.toUpperCase();
    expect(await eve.client.code(method, fill(route.path, values), json)).toBe(404);
    // The same answer as for something that does not exist, so it gives nothing away.
    const { variant } = values;
    const missing = fill(route.path, variant ? { variant } : {});
    expect(await eve.client.code(method, missing, json)).toBe(404);
  });

  it('cannot open the sharp version either', async () => {
    expect(await eve.client.code('GET', `/media/${ids.photo}/full`)).toBe(404);
    expect(await ben.client.code('GET', `/media/${ids.photo}/full`)).toBe(200);
  });

  it('changed nothing', async () => {
    expect(await ann.client.status('/me')).toBe(200);
    const { conversations } = await ben.client.json('/conversations');
    expect(conversations).toMatchObject([{ id: ids.group, title: 'Private' }]);
    expect(conversations[0].members).toHaveLength(2);
    expect(conversations[0].lastMessage).toMatchObject({ reactions: [], body: '', edited: false });
    expect((await eve.client.json('/conversations')).conversations).toEqual([]);
    expect((await eve.client.json('/library')).photos).toEqual([]);
    expect(await ben.client.code('GET', `/media/${ids.photo}/preview`)).toBe(200);
  });
});
