import type { z } from 'zod';
import { goto } from '$app/navigation';
import { resolve } from '$app/paths';
import * as c from './contracts.ts';

/** A failed request. The message is meant to be shown to the user. */
export class RequestError extends Error {}

/** An earlier try of this message arrived with different content. */
export class AlreadySentError extends RequestError {
  constructor(readonly answer: z.infer<typeof c.AlreadySent>) {
    super(answer.error.message);
  }
}

/** Sends one request. Goes to the login page when the session has ended. */
async function request(path: string, init?: RequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(`/api/v1${path}`, init);
  } catch {
    throw new RequestError('Connect cannot be reached. Check your connection.');
  }
  if (response.ok) return response;
  if (response.status === 401 && path !== '/auth/login') await goto(resolve('/login'));
  const answer: unknown = await response.json().catch(() => null);
  const conflict = c.AlreadySent.safeParse(answer);
  if (conflict.success) throw new AlreadySentError(conflict.data);
  const body = c.ApiError.safeParse(answer);
  throw new RequestError(body.success ? body.data.error.message : 'Something went wrong');
}

/** Sends one request and checks the answer against its contract. */
async function read<S extends z.ZodType>(schema: S, path: string, init?: RequestInit) {
  return schema.parse(await (await request(path, init)).json()) as z.infer<S>;
}

const post = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

/** Narrows the photo list. See the query of GET /library. */
export interface LibraryFilter {
  albumId?: string;
  personId?: string;
  partnerId?: string;
  mine?: 'true';
  before?: string;
}

/** Builds a query string and leaves out empty values. */
function query(values: Record<string, string | number | null | undefined>): string {
  const set = Object.entries(values).filter(([, value]) => value !== undefined && value !== null);
  const text = new URLSearchParams(set.map(([name, value]) => [name, String(value)])).toString();
  return text && `?${text}`;
}

/** Every call the web app makes to the server, with checked answers. */
export const api = {
  login: (email: string, password: string) => read(c.Me, '/auth/login', post({ email, password })),
  logout: () => request('/auth/logout', { method: 'POST' }),
  profile: () => read(c.Profile, '/profile'),
  conversations: async () => (await read(c.ConversationList, '/conversations')).conversations,
  people: async () => (await read(c.PeopleList, '/people')).people,
  startConversation: async (immichUserId: string) =>
    ((await (await request('/conversations', post({ immichUserId }))).json()) as { id: string }).id,
  createGroup: async (title: string, immichUserIds: string[]) =>
    (await read(c.Created, '/groups', post({ title, immichUserIds }))).id,
  renameGroup: (id: string, title: string) =>
    request(`/conversations/${id}`, { ...post({ title }), method: 'PATCH' }),
  addMembers: (id: string, immichUserIds: string[]) =>
    request(`/conversations/${id}/members`, post({ immichUserIds })),
  removeMember: (id: string, userId: string) =>
    request(`/conversations/${id}/members/${userId}`, { method: 'DELETE' }),
  messages: (id: string, before?: number, limit?: number) =>
    read(c.MessagePage, `/conversations/${id}/messages${query({ before, limit })}`),
  search: (search: c.SearchRequest) => read(c.MessagePage, '/search', post(search)),
  sharedPhotos: (id: string, after?: string) =>
    read(c.SharedPhotoPage, `/conversations/${id}/photos${query({ after })}`),
  devices: async () => (await read(c.DeviceList, '/sessions')).devices,
  signOutDevice: (id: string) => request(`/sessions/${id}`, { method: 'DELETE' }),
  send: (id: string, message: c.SendMessageRequest) =>
    read(c.Message, `/conversations/${id}/messages`, post(message)),
  markRead: (id: string, seq: number) => request(`/conversations/${id}/read`, post({ seq })),
  mute: (id: string, muted: boolean) =>
    request(`/conversations/${id}/mute`, { ...post({ muted }), method: 'PUT' }),
  pushKey: async () => (await read(c.PushKey, '/push/key')).publicKey,
  subscribePush: (subscription: PushSubscriptionJSON) =>
    request('/push/subscription', { ...post(subscription), method: 'PUT' }),
  unsubscribePush: () => request('/push/subscription', { method: 'DELETE' }),
  message: (id: string) => read(c.Message, `/messages/${id}`),
  react: (id: string, emoji: c.ReactionEmoji | null) =>
    read(c.Message, `/messages/${id}/reaction`, { ...post({ emoji }), method: 'PUT' }),
  edit: (id: string, body: string) =>
    read(c.Message, `/messages/${id}`, { ...post({ body }), method: 'PATCH' }),
  unsend: (id: string) => request(`/messages/${id}`, { method: 'DELETE' }),
  messagePhotos: (id: string, after?: number) =>
    read(c.MessagePhotoPage, `/messages/${id}/photos${query({ after })}`),
  library: (options: LibraryFilter & { cursor?: string | null; limit?: number }) =>
    read(c.LibraryPage, `/library${query({ ...options })}`),
  libraryAlbums: async () => (await read(c.AlbumList, '/library/albums')).albums,
  libraryPeople: async () => (await read(c.FaceList, '/library/people')).people,
  libraryPartners: async () => (await read(c.PeopleList, '/library/partners')).people,
  createAlbum: async (name: string) =>
    (await read(c.Created, '/library/albums', post({ name }))).id,
  savePhoto: async (id: string, albumId?: string) =>
    (await read(c.SavePhotoResult, `/media/${id}/save`, post({ albumId }))).result,
  /** Why a video does not play. Players do not tell. Undefined when the server is not the reason. */
  videoProblem: (id: string) =>
    request(`/media/${id}/video`, { headers: { range: 'bytes=0-0' } }).then(
      async (response) => void (await response.body?.cancel()),
      errorText,
    ),
  outbox: () => read(c.Outbox, '/outbox'),
  setUpOutbox: () => read(c.Outbox, '/outbox', { method: 'POST' }),
  clearOutbox: (assetIds: string[]) => request('/outbox/clear', post({ assetIds })),
};

/** Text to show for anything that was thrown. */
export const errorText = (error: unknown) =>
  error instanceof RequestError ? error.message : 'Something went wrong';
