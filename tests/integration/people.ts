import { randomUUID } from 'node:crypto';
import { gateway, password, raw, sdk, uploadCopy } from './helpers.ts';

export const connectUrl = process.env.ORIGIN!;

/** A browser-like client of Connect's API: holds a cookie and sends Origin. */
export class Client {
  cookie = '';
  constructor(
    private readonly url = connectUrl,
    private readonly origin = url,
  ) {}
  /** Everything Connect has sent to this client, to search for leaked secrets. */
  received = '';

  async request(path: string, init: RequestInit & { json?: unknown } = {}): Promise<Response> {
    const { json, ...rest } = init;
    const headers = new Headers({ cookie: this.cookie, origin: this.origin });
    if (json !== undefined) headers.set('content-type', 'application/json');
    new Headers(rest.headers).forEach((value, name) => headers.set(name, value));
    const response = await fetch(this.url + path, {
      redirect: 'manual',
      ...rest,
      headers,
      body: json === undefined ? rest.body : JSON.stringify(json),
    });
    const [cookie] = response.headers.getSetCookie();
    if (cookie) this.cookie = cookie.split(';')[0]!;
    this.received += [...response.headers].flat().join('\n');
    if (/json|html|text\/plain/.test(response.headers.get('content-type') ?? ''))
      this.received += await response.clone().text();
    return response;
  }

  async json(path: string, init?: Parameters<Client['request']>[1]) {
    const response = await this.request(`/api/v1${path}`, init);
    if (!response.ok) throw new Error(`${path}: ${response.status} ${await response.text()}`);
    return response.json();
  }

  async status(path: string, init?: Parameters<Client['request']>[1]) {
    const response = await this.request(`/api/v1${path}`, init);
    await response.body?.cancel();
    return response.status;
  }

  post = (path: string, json: unknown = {}) => this.json(path, { method: 'POST', json });
  /** For requests that answer without content, or are expected to fail. */
  code = (method: string, path: string, json?: unknown) => this.status(path, { method, json });
}

/** A throwaway Immich account, logged in to Connect. Keeps the demo accounts' chats clean. */
export async function createPerson(
  name: string,
  options: { photos?: number; client?: Client } = {},
) {
  const admin = await gateway.loginWithPassword('admin@example.test', password);
  const email = `${name.toLowerCase().replaceAll(' ', '-')}-${randomUUID()}@example.test`;
  const user = await sdk.createUserAdmin(
    { userAdminCreateDto: { name, email, password, shouldChangePassword: false } },
    raw(admin.token),
  );
  /** A second Immich session, standing in for what this person does in Immich itself. */
  const immich = await gateway.loginWithPassword(email, password);
  const photos: string[] = [];
  if (options.photos) {
    const alice = await gateway.loginWithPassword('alice@example.test', password);
    for (let i = 0; i < options.photos; i++) photos.push(await uploadCopy(alice, immich));
    await gateway.logout(alice.token);
  }
  const client = options.client ?? new Client();
  await client.post('/auth/login', { email, password });
  return {
    name,
    client,
    immich,
    photos,
    email,
    immichId: user.id,
    setQuota: (bytes: number) =>
      sdk.updateUserAdmin(
        { id: user.id, userAdminUpdateDto: { quotaSizeInBytes: bytes } },
        raw(admin.token),
      ),
    remove: async (force = true) => {
      // Immich refuses to purge a user who is already soft-deleted.
      if (force) await sdk.restoreUserAdmin({ id: user.id }, raw(admin.token)).catch(() => {});
      await sdk.deleteUserAdmin({ id: user.id, userAdminDeleteDto: { force } }, raw(admin.token));
    },
  };
}
export type TestPerson = Awaited<ReturnType<typeof createPerson>>;

export async function send(
  person: TestPerson,
  conversationId: string,
  message: {
    body?: string;
    assetIds?: string[];
    clientId?: string;
    allowSave?: boolean;
    replyTo?: string;
    replyPhoto?: string;
  },
) {
  return person.client.post(`/conversations/${conversationId}/messages`, {
    clientId: randomUUID(),
    ...message,
  });
}

export const media = (person: TestPerson, photoId: string, variant = 'preview') =>
  person.client.status(`/media/${photoId}/${variant}`);
